import { test, expect } from "@playwright/test";
import { guessUnitWord, units, vocabulary } from "@/lib/vocabulary";
import { stayCopy } from "@/lib/stay-copy";
import { renderGuestEmail } from "@/lib/email/build";
import { emailVariables, fillTemplate } from "@/lib/email-template";
import type { TenantConfig } from "@/lib/tenant-context";
import type { DossierEmailData } from "@/lib/email/types";

// Vocabulaire de l'hébergement (.scratch/vocabulaire-hebergement) : lieu + unité choisis par l'hôte.

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

test.describe("Vocabulaire — choix et devinette", () => {
  test("rien de choisi : « la maison » + unité devinée d'après les noms", () => {
    expect(vocabulary({}, ["Chambre Glycine"]).place.the).toBe("la maison");
    expect(guessUnitWord(["Studio 1", "Appt 2"])).toBe("logements");
    expect(guessUnitWord(["Gîte du Lac", "Grand gîte"])).toBe("gites");
    expect(guessUnitWord(["Studio 1", "Suite Lavande"])).toBe("chambres");
    expect(guessUnitWord([])).toBe("chambres");
  });

  test("le choix de l'hôte l'emporte sur la devinette", () => {
    const v = vocabulary({ placeWord: "residence", unitWord: "studios-appartements" }, ["Chambre Glycine"]);
    expect(v.place).toEqual({ the: "la résidence", of: "de la résidence" });
    expect(v.unit).toEqual({ one: "logement", many: "studios et appartements", fem: false });
    expect(units(v.unit, 1)).toBe("1 logement");
    expect(units(v.unit, 4)).toBe("4 studios et appartements");
  });

  test("élision et contraction de l'article : l'hôtel, du domaine", () => {
    expect(vocabulary({ placeWord: "hotel" }).place.of).toBe("de l'hôtel");
    expect(vocabulary({ placeWord: "domaine" }).place.of).toBe("du domaine");
  });

  test("valeur inconnue ou injectée en config → repli sur les défauts, jamais affichée", () => {
    const v = vocabulary({ placeWord: "<script>alert(1)</script>", unitWord: "__proto__" }, []);
    expect(v.place.the).toBe("la maison");
    expect(v.unit.many).toBe("chambres");
    expect(vocabulary(null).place.the).toBe("la maison");
  });

  test("stayCopy : titre de liste selon l'unité choisie, plus de cas particulier sur le domaine", () => {
    const rooms = [{ name: "Chambre A", capacity: 2 }, { name: "Chambre B", capacity: 4 }];
    const host = (config: TenantConfig, domain: string | null = null) => ({ name: "Le Mas", domain, config });
    expect(stayCopy(host({}), rooms).heading).toBe("Nos chambres");
    expect(stayCopy(host({ unitWord: "gites" }), rooms).heading).toBe("Nos gîtes");
    expect(stayCopy(host({ unitWord: "appartements" }), [rooms[0]]).heading).toBe("Notre appartement");
    expect(stayCopy(host({ unitWord: "logements" }), rooms).capacity).toBe(" Jusqu’à 4 personnes par logement.");
    // appart-alma.fr sans réglage : le vocabulaire ne dépend plus du domaine.
    expect(stayCopy(host({}, "appart-alma.fr"), rooms).kind).toBe("Chambres");
  });
});

const dossier: DossierEmailData = {
  guestName: "Claire Martin",
  guestFirstName: "Claire",
  guestEmail: "claire@example.com",
  checkIn: day("2027-05-14"),
  checkOut: day("2027-05-17"),
  nights: 3,
  hotelName: "Appart Alma",
  config: { placeWord: "residence", unitWord: "studios-appartements" },
  tenantId: "00000000-0000-0000-0000-000000000000",
  rooms: [
    { roomName: "Studio 1", totalPrice: "200.00" },
    { roomName: "Appartement 2", totalPrice: "300.00" },
  ],
  totalPrice: "500.00",
};

test.describe("Vocabulaire — emails voyageur", () => {
  test("confirmation : mot de l'hôte titré avec le lieu, aperçu avec l'unité", () => {
    const { html, text } = renderGuestEmail("confirmation", { ...dossier, confirmationMessage: "À bientôt !" });
    expect(text).toContain("Un mot de la résidence");
    expect(text).not.toMatch(/maison|chambre/i);
    expect(html).toContain("2 studios et appartements");
  });

  test("hôtel : élision dans le titre du message", () => {
    const { text } = renderGuestEmail("confirmation", { ...dossier, config: { placeWord: "hotel" }, confirmationMessage: "Bienvenue" });
    expect(text).toContain("Un mot de l'hôtel");
  });

  test("annulation partielle au masculin : accords justes au singulier et au pluriel", () => {
    const base = { ...dossier, checkIn: dossier.checkIn, checkOut: dossier.checkOut, newTotal: "300.00" };
    const one = renderGuestEmail("partial_cancellation", {
      ...base, cancelledRooms: [{ name: "Studio 1", total: "200.00" }], keptRooms: [{ name: "Appartement 2", total: "300.00" }],
    }).text;
    expect(one).toContain("Logement annulé");
    expect(one).toContain("Logement maintenu");
    expect(one).toContain("a annulé un logement de votre réservation");
    expect(one).toContain("Si vous aviez déjà payé ce logement");
    const many = renderGuestEmail("partial_cancellation", {
      ...base,
      cancelledRooms: [{ name: "Studio 1", total: "1.00" }, { name: "Studio 3", total: "2.00" }],
      keptRooms: [{ name: "Appartement 2", total: "3.00" }, { name: "Appartement 4", total: "4.00" }],
    }).text;
    expect(many).toContain("Studios et appartements annulés");
    expect(many).toContain("Studios et appartements maintenus");
    expect(many).toContain("ces studios et appartements");
    expect(many).not.toMatch(/chambre/i);
  });

  test("après séjour : libellé de la liste selon l'unité", () => {
    const { text } = renderGuestEmail("thank_you", { ...dossier, config: { unitWord: "gites" }, rooms: [dossier.rooms[0]] });
    expect(text).toMatch(/Gîte\s*:?\s*Studio 1/);
  });

  test("{logement} et {chambre} donnent tous deux le nom du logement réservé", () => {
    const vars = emailVariables({
      guestName: "Claire Martin", roomName: "Studio 1", checkIn: dossier.checkIn, checkOut: dossier.checkOut, nights: 3, hotelName: "Appart Alma",
    });
    expect(fillTemplate("{logement} / {chambre} / {Logement}", vars)).toBe("Studio 1 / Studio 1 / Studio 1");
  });
});
