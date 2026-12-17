import { test, expect } from "@playwright/test";
import { bound, contrast, mix } from "@/lib/email/colors";
import { renderGuestEmail } from "@/lib/email/build";
import { arrivalDay, stayRange } from "@/lib/email/format";
import { guestSubject } from "@/lib/email-kinds";
import { EMAIL_WORLDS, worldFor } from "@/lib/email/worlds";
import { TEMPLATE_NAMES, type TenantConfig } from "@/lib/tenant-context";
import type { DossierEmailData } from "@/lib/email/types";

// Emails voyageur aux couleurs du site (.scratch/emails-voyageur) : rendu pur, sans envoi ni base.

const NOW = new Date("2027-05-10T09:00:00Z"); // lundi
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const config: TenantConfig = {
  primaryColor: "#2A5C40",
  secondaryColor: "#F3EFE9",
  address: "12 rue des Tilleuls, 22100 Dinan",
  phone: "02 96 00 00 00",
  email: "contact@maison-tilleuls.fr",
  checkInTime: "16:00",
  checkOutTime: "11:00",
  accessLines: ["Gare de Dinan : 10 min", "Navette sur demande"],
};

const twoRooms: DossierEmailData = {
  guestName: "Claire Martin",
  guestFirstName: "Claire",
  guestEmail: "claire@example.com",
  checkIn: day("2027-05-14"),
  checkOut: day("2027-05-17"),
  nights: 3,
  hotelName: "La Maison des Tilleuls",
  config,
  tenantId: "00000000-0000-0000-0000-000000000000",
  siteDomain: "maison-tilleuls.fr",
  rooms: [
    {
      roomName: "Chambre Glycine",
      totalPrice: "345.00",
      guestCount: 2,
      roomBeds: 1,
      extras: [
        { label: "Petit-déjeuner", quantity: 2, unitPrice: 12, total: 72 },
        { label: "Lit bébé", quantity: 1, unitPrice: 0, total: 0 },
      ],
      roomInfo: { wifi: "Glycine-2027", etage: "2e étage" },
      roomMessage: "Wi-Fi : {wifi}\nVous êtes au {etage}, {lits} lit.",
    },
    { roomName: "Suite Tilleul", totalPrice: "420.00", guestCount: 3, roomBeds: 2, roomInfo: { wifi: "Tilleul-2027" }, roomMessage: "Wi-Fi : {wifi}" },
  ],
  totalPrice: "765.00",
};

const confirm = (d: Partial<DossierEmailData> & { confirmationMessage?: string } = {}, now = NOW) =>
  renderGuestEmail("confirmation", { ...twoRooms, ...d }, { now });

/** Ce qu'aucun email voyageur ne doit contenir (délivrabilité : BRIEF.md). */
function expectDeliverable(html: string, text: string) {
  expect(html).not.toMatch(/<link\b|@import|@font-face|<script|<iframe|<svg|<form|url\(/i);
  expect(Buffer.byteLength(html)).toBeLessThan(100 * 1024);
  expect((html.match(/<img\b/gi) ?? []).length).toBeLessThanOrEqual(1);
  // Pas de « : » orphelin dans la version texte (cellule vide à côté d'un libellé).
  for (const line of text.split("\n")) {
    expect(line, `ligne « ${line} »`).not.toMatch(/^\s*:|:\s*$/);
  }
}

test.describe("Couleurs des mondes email", () => {
  test("bornage OKLCH : mêmes hex que le générateur de Claude Design (SPEC)", () => {
    expect(bound("#1F3B7A", { lMax: 0.42 })).toBe("#1F3B7A"); // déjà sous la borne : inchangée
    expect(mix(bound("#D8D3C6", { lMin: 0.85, cMax: 0.04 }), "#D3CDBF", 0.45)).toBe("#D5D0C2");
  });

  test("une couleur très claire est assombrie : le texte blanc posé dessus reste lisible", () => {
    const enamel = bound("#FFF3A0", { lMax: 0.42 });
    expect(contrast(enamel, "#FBFAF6")).toBeGreaterThanOrEqual(4.5);
  });

  test("couleur absente ou invalide → défaut du monde", () => {
    const html = (c: TenantConfig) => confirm({ config: { ...config, ...c } }).html;
    expect(html({ primaryColor: undefined })).toContain("#1F3B7A");
    expect(html({ primaryColor: "rouge" })).toContain("#1F3B7A");
  });

  test("registre : chaque template du site a un monde email ; clé inconnue → Plaque", () => {
    for (const t of TEMPLATE_NAMES) expect(EMAIL_WORLDS[t]).toBeTruthy();
    expect(worldFor({ template: "inexistant" as never }).key).toBe("classic");
  });
});

test.describe("Confirmation de réservation", () => {
  test("objet inchangé, délivrable, récap en « libellé : valeur » dans la version texte", () => {
    const { subject, html, text } = confirm();
    expect(subject).toBe(guestSubject.confirmation("La Maison des Tilleuls"));
    expectDeliverable(html, text);
    expect(text).toContain("Arrivée : vendredi 14 mai 2027\nà partir de 16:00");
    expect(text).toContain("Départ : lundi 17 mai 2027\navant 11:00");
    expect(text).toContain("Durée : 3 nuits");
    expect(text).toContain("Chambre Glycine · 2 pers. : 345,00 €");
    expect(text).toContain("dont Petit-déjeuner · 2 × 12,00 € : 72,00 €");
    expect(text).toContain("dont Lit bébé : Offert");
    expect(text).toContain("Suite Tilleul · 3 pers. : 420,00 €");
    expect(text).toContain("Total payé : 765,00 €");
    expect(text).toContain("Gare de Dinan : 10 min");
    expect(text).toContain("Accès : Navette sur demande");
    expect(text).toContain("maison-tilleuls.fr (https://maison-tilleuls.fr)");
    // Préheader en tête : séjour, chambres, total.
    expect(text.split("\n")[0]).toBe("Séjour du 14 au 17 mai 2027 · 2 chambres · 765,00 €");
  });

  test("tous les templates rendent un email délivrable (monde de l'hôte choisi par la config)", () => {
    for (const template of TEMPLATE_NAMES) {
      const { html, text } = confirm({ config: { ...config, template } });
      expectDeliverable(html, text);
    }
  });

  test("messages de l'hôte : variables remplies, chaque chambre voit ses infos, retours à la ligne conservés", () => {
    const { html, text } = confirm({ confirmationMessage: "Bonjour {prenom} !\nÀ {etablissement}, {lits} lits vous attendent. {inconnue}" });
    expect(text).toContain("Bonjour Claire !\nÀ La Maison des Tilleuls, 3 lits vous attendent. {inconnue}");
    expect(text).toContain("Chambre Glycine : Wi-Fi : Glycine-2027\nVous êtes au 2e étage, 1 lit.");
    expect(text).toContain("Suite Tilleul : Wi-Fi : Tilleul-2027");
    expect(html).toContain("Bonjour Claire !<br>");
    expect(text).toContain("— La Maison des Tilleuls");
  });

  test("message de l'hôte avec du HTML : échappé, jamais interprété", () => {
    const { html } = confirm({ confirmationMessage: "<script>alert(1)</script><b>gras</b>" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;&lt;b&gt;gras&lt;/b&gt;");
  });

  test("aucun bloc sans donnée : ni messages, ni accès, ni heures, ni ville, ni site", () => {
    const bare: TenantConfig = { primaryColor: "#2A5C40" };
    const { html, text } = confirm({
      config: bare,
      siteDomain: null,
      rooms: twoRooms.rooms.map((r) => ({ ...r, roomMessage: null })),
    });
    expectDeliverable(html, text);
    expect(text).not.toContain("Un mot de la maison");
    expect(text).not.toContain("Pour venir");
    expect(text).not.toContain("à partir de");
    expect(text).not.toContain("Dinan");
    expect(text).not.toMatch(/\(https:\/\/(?!directloc\.app)/);
    expect(text).toContain("Une question ? Répondez simplement à cet email");
  });

  test("une chambre : pas de numéro, total = la chambre", () => {
    const { text } = confirm({ rooms: [twoRooms.rooms[0]], totalPrice: "345.00" });
    expect(text).toContain("Chambre Glycine · 2 pers. : 345,00 €");
    expect(text).toContain("Total payé : 345,00 €");
    expect(text).toContain("· 1 chambre ·");
  });

  test("nom de l'hôtel avec du HTML : échappé partout (en-tête, objet du <title>, pied)", () => {
    const { html } = confirm({ hotelName: "Chez <Léa> & Co" });
    expect(html).not.toContain("<Léa>");
    expect(html).toContain("Chez &lt;Léa&gt; &amp; Co");
  });
});

test.describe("Dates du titre et du séjour", () => {
  test("arrivée dans 7 jours ou moins : le jour seul ; plus loin : jour et date", () => {
    expect(arrivalDay(day("2027-05-14"), NOW)).toBe("vendredi");
    expect(arrivalDay(day("2027-05-17"), NOW)).toBe("lundi"); // J+7
    expect(arrivalDay(day("2027-05-18"), NOW)).toBe("mardi 18 mai"); // J+8
    expect(arrivalDay(day("2027-12-31"), NOW)).toBe("vendredi 31 décembre");
    expect(confirm({}, NOW).text).toContain("À vendredi, Claire.");
    expect(confirm({}, new Date("2027-01-02T12:00:00Z")).text).toContain("À vendredi 14 mai, Claire.");
  });

  test("prénom avec du HTML : échappé dans le titre", () => {
    const { html } = confirm({ guestFirstName: "<img src=x onerror=alert(1)>" });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;.");
  });

  test("prénom absent (saisie admin) : le nom complet", () => {
    expect(confirm({ guestFirstName: "" }).text).toContain("À vendredi, Claire Martin.");
  });

  test("plage du séjour : même mois, mois différents, années différentes", () => {
    expect(stayRange(day("2027-05-14"), day("2027-05-17"))).toBe("du 14 au 17 mai 2027");
    expect(stayRange(day("2027-04-30"), day("2027-05-02"))).toBe("du 30 avril au 2 mai 2027");
    expect(stayRange(day("2026-12-31"), day("2027-01-01"))).toBe("du 31 décembre 2026 au 1 janvier 2027");
  });
});
