import { test, expect } from "@playwright/test";
import { bound, contrast, mix } from "@/lib/email/colors";
import { guestReplyTo, renderGuestEmail, type GuestEmailInputs, type RenderedKind } from "@/lib/email/build";
import { arrivalDay, stayRange } from "@/lib/email/format";
import { guestSubject } from "@/lib/email-kinds";
import { EMAIL_WORLDS, worldFor } from "@/lib/email/worlds";
import { applyHostRule, type HostColorRule } from "@/lib/email/world";
import { SITE_TEMPLATES } from "@/lib/site-templates";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

// ─── Les 10 types d'email voyageur (issue emails-voyageur/02) ────────────────

const host = { guestName: twoRooms.guestName, guestFirstName: "Claire", guestEmail: twoRooms.guestEmail, hotelName: twoRooms.hotelName, config, tenantId: twoRooms.tenantId, siteDomain: "maison-tilleuls.fr" };
const stay = { checkIn: twoRooms.checkIn, checkOut: twoRooms.checkOut };

const ALL: { [K in RenderedKind]: GuestEmailInputs[K] } = {
  confirmation: { ...twoRooms, paidOnline: true },
  modification: twoRooms,
  payment_link: { ...twoRooms, url: "https://maison-tilleuls.fr/payer/tok_123" },
  cancellation: { ...host, ...stay, roomNames: ["Chambre Glycine", "Suite Tilleul"], reason: "admin" },
  partial_cancellation: { ...host, ...stay, cancelledRooms: [{ name: "Suite Tilleul", total: "420.00" }], keptRooms: [{ name: "Chambre Glycine", total: "345.00" }], newTotal: "345.00" },
  refund: { ...host, ...stay, amount: 25 },
  reminder: { ...twoRooms, daysUntil: 2, config: { ...config, reminderMessage: "Code : {code_acces}\nÀ bientôt {prenom}" } },
  thank_you: { ...twoRooms, invoiceNumber: "F-2027-0042", config: { ...config, reviewUrl: "https://g.page/r/avis", postStayMessage: "Merci {prenom} !" } },
  invoice: { ...host, number: "F-2027-0042" },
  credit_note: { ...host, number: "A-2027-0003", invoiceNumber: "F-2027-0042" },
};
const render = <K extends RenderedKind>(kind: K, d: Partial<GuestEmailInputs[K]> = {}) => renderGuestEmail(kind, { ...ALL[kind], ...d } as GuestEmailInputs[K], { now: NOW });
const buttons = (html: string) => (html.match(/<a [^>]*style="display:block;/g) ?? []).length;

test.describe("Les 10 emails voyageur", () => {
  test("chaque type × chaque template : objet de guestSubject, délivrable, au plus un bouton, Reply-To incité", () => {
    const subjects: Record<RenderedKind, string> = {
      confirmation: guestSubject.confirmation(host.hotelName),
      modification: guestSubject.modification(host.hotelName),
      payment_link: guestSubject.payment_link(host.hotelName),
      cancellation: guestSubject.cancellation(host.hotelName),
      partial_cancellation: guestSubject.partial_cancellation(host.hotelName),
      refund: guestSubject.refund("25,00", host.hotelName),
      reminder: guestSubject.reminder("dans 2 jours", host.hotelName),
      thank_you: guestSubject.thank_you(host.hotelName),
      invoice: guestSubject.invoice("F-2027-0042", host.hotelName),
      credit_note: guestSubject.credit_note("A-2027-0003", host.hotelName),
    };
    for (const kind of Object.keys(ALL) as RenderedKind[]) {
      for (const template of TEMPLATE_NAMES) {
        const { subject, html, text } = render(kind, { config: { ...ALL[kind].config, template } } as never);
        expect(subject, kind).toBe(subjects[kind]);
        expectDeliverable(html, text);
        expect(buttons(html), kind).toBeLessThanOrEqual(1);
        expect(text, kind).toContain("Une question ? Répondez simplement à cet email");
      }
    }
  });

  test("« Total payé » seulement si payé en ligne ; modification : « Total du séjour »", () => {
    expect(render("confirmation", { paidOnline: true }).text).toContain("Total payé : 765,00 €");
    expect(render("confirmation", { paidOnline: false }).text).toContain("Total du séjour : 765,00 €");
    expect(render("modification").text).toContain("Total du séjour : 765,00 €");
  });

  test("lien de paiement : un bouton, lien de secours dont le texte EST l'URL, montant à régler", () => {
    const { html, text } = render("payment_link");
    expect(buttons(html)).toBe(1);
    expect(text).toContain("Payer ma réservation (https://maison-tilleuls.fr/payer/tok_123)");
    expect(text).toContain("Copiez ce lien dans votre navigateur : https://maison-tilleuls.fr/payer/tok_123");
    expect(text).toContain("Montant à régler : 765,00 €");
    // URL piégée : échappée, jamais une balise.
    expect(render("payment_link", { url: 'https://x.fr/"><script>alert(1)</script>' }).html).not.toContain("<script>");
  });

  test("annulation : par l'établissement vs paiement non finalisé (texte et motif) ; chambres sans « : » orphelin", () => {
    const admin = render("cancellation").text;
    expect(admin).toContain("La Maison des Tilleuls a annulé votre réservation du 14 au 17 mai 2027.");
    expect(admin).toContain("Motif : Annulée par l'établissement");
    expect(admin).toMatch(/^Chambre Glycine$/m);
    const expired = render("cancellation", { reason: "payment_expired", roomNames: ["Chambre Glycine"] }).text;
    expect(expired).toContain("Le paiement n'a pas été finalisé dans le délai imparti");
    expect(expired).toContain("Motif : Paiement non finalisé");
    expect(expired).not.toContain("a annulé");
  });

  test("annulation partielle : chambres annulées / maintenues avec prix, nouveau total, singulier et pluriel", () => {
    const one = render("partial_cancellation").text;
    expect(one).toContain("Chambre annulée\n\nSuite Tilleul : 420,00 €");
    expect(one).toContain("Chambre maintenue\n\nChambre Glycine : 345,00 €");
    expect(one).toContain("Nouveau total : 345,00 €");
    expect(one).toContain("Si vous aviez déjà payé cette chambre");
    const many = render("partial_cancellation", {
      cancelledRooms: [{ name: "A", total: "1.00" }, { name: "B", total: "2.00" }],
      keptRooms: [{ name: "C", total: "3.00" }, { name: "D", total: "4.00" }],
    }).text;
    expect(many).toContain("Chambres annulées");
    expect(many).toContain("Chambres maintenues");
    expect(many).toContain("ces chambres");
  });

  test("remboursement : montant dans l'objet et le texte, délai bancaire", () => {
    const { text } = render("refund", { amount: 1234.5 });
    expect(text).toContain("vous rembourse 1234,50 €");
    expect(text).toContain("5 à 10 jours ouvrés");
  });

  test("rappel : séjour sans prix, message de rappel avec variables, « Pour venir » (adresse, accès, téléphone)", () => {
    const { text } = render("reminder");
    expect(text).toContain("Votre séjour à La Maison des Tilleuls commence dans 2 jours.");
    expect(text).toContain("Chambre Glycine : 2 pers.");
    expect(text).not.toMatch(/€/);
    expect(text).toContain("Code : {code_acces}\nÀ bientôt Claire");
    expect(text).toContain("Adresse : 12 rue des Tilleuls, 22100 Dinan");
    expect(text).toContain("Téléphone : 02 96 00 00 00");
    expect(render("reminder", { daysUntil: 1 }).subject).toBe(guestSubject.reminder("demain", host.hotelName));
    // Sans adresse, accès ni téléphone : pas de bloc « Pour venir ».
    expect(render("reminder", { config: { primaryColor: "#2A5C40" } }).text).not.toContain("Pour venir");
  });

  test("remerciement : facture citée si jointe, message après séjour, bouton d'avis seulement avec un lien", () => {
    const full = render("thank_you");
    expect(full.text).toContain("Facture : n° F-2027-0042, en pièce jointe (PDF)");
    expect(full.text).toContain("Merci Claire !");
    expect(full.text).toContain("Laisser un avis (https://g.page/r/avis)");
    const bare = render("thank_you", { invoiceNumber: undefined, config: { primaryColor: "#2A5C40" } });
    expect(bare.text).not.toContain("Facture");
    expect(bare.text).not.toContain("Laisser un avis");
    expect(buttons(bare.html)).toBe(0);
  });

  test("facture et avoir : numéros cités, numéro piégé échappé", () => {
    expect(render("invoice").text).toContain("la facture n° F-2027-0042");
    expect(render("credit_note").text).toContain("l'avoir n° A-2027-0003, qui corrige la facture n° F-2027-0042");
    expect(render("invoice", { number: "<b>x</b>" }).html).not.toContain("<b>x</b>");
  });

  test("Reply-To : email de contact, sinon le compte de l'hôte, sinon rien", () => {
    expect(guestReplyTo({ config: { email: " contact@h.fr " }, hostAccountEmail: "compte@h.fr" })).toBe("contact@h.fr");
    expect(guestReplyTo({ config: {}, hostAccountEmail: "compte@h.fr" })).toBe("compte@h.fr");
    expect(guestReplyTo({ config: { email: "  " }, hostAccountEmail: null })).toBeUndefined();
  });
});

// ─── Les 8 mondes (issue emails-voyageur/03) ─────────────────────────────────

/** Les couleurs résolues d'un monde (palette exposée sur le monde). */
const palette = (template: TenantConfig["template"], c: TenantConfig = {}) =>
  EMAIL_WORLDS[template!].resolve({ ...c, template }) as unknown as Record<string, string>;

test.describe("Les 8 mondes email", () => {
  test("couleur de l'hôte par défaut → hex de la SPEC (tableau « Couleur de l'hôte par monde »)", () => {
    const spec: Record<string, Record<string, string>> = {
      classic: { enamel: "#1F3B7A", wall: "#D5D0C2" },
      boutique: { stripe: "#AA3234", linen: "#DCD9D0" },
      affiche: { band: "#1F3B57", sky: "#F2B33D" },
      standard: { brand: "#27593D" },
      carnet: { accent: "#2F6B47" },
      guide: { accent: "#2F6B47" },
      defilant: {},
      postale: { accent: "#2D6945" },
    };
    for (const t of TEMPLATE_NAMES) {
      const rules = EMAIL_WORLDS[t].hostColors;
      expect(Object.keys(rules).sort(), t).toEqual(Object.keys(spec[t]).sort());
      for (const [k, rule] of Object.entries(rules)) expect(applyHostRule(rule, {}, t), `${t}.${k}`).toBe(spec[t][k]);
    }
    expect(palette("boutique").deep).toBe("#880818"); // titres et prix du Linge : −0,1 L
  });

  test("couleur de l'hôte très claire et très saturée : les textes posés dessus restent lisibles (≥ 4,5:1)", () => {
    // [template, fond, texte] : couleurs lues dans la palette résolue (nom de clé) ou fixes (#…).
    const pairs: [TenantConfig["template"], string, string][] = [
      ["classic", "enamel", "white"],
      ["boutique", "stripe", "#FFFFFF"],
      ["boutique", "page", "deep"],
      ["affiche", "band", "paper"],
      ["affiche", "sky", "band"],
      ["standard", "brand", "#FFFFFF"],
      ["carnet", "accent", "#FFFFFF"],
      ["carnet", "page", "accent"],
      ["guide", "accent", "#FFFFFF"],
      ["postale", "page", "accent"],
    ];
    for (const color of ["#FFFF00", "#00FFFF", "#FFC0CB", "#FFFFFF"]) {
      for (const [t, bg, fg] of pairs) {
        const p = palette(t, { primaryColor: color, secondaryColor: color });
        const c = (x: string) => (x.startsWith("#") ? x : p[x]);
        expect(contrast(c(bg), c(fg)), `${t} ${bg}/${fg} avec ${color}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("Défilant : la couleur de l'hôte est ignorée (comme sur le site)", () => {
    const html = (primaryColor: string) => confirm({ config: { ...config, template: "defilant", primaryColor, secondaryColor: primaryColor } }).html;
    expect(html("#FF0000")).toBe(html("#0000FF"));
  });

  test("chaque monde a son propre rendu (aucun ne retombe sur la Plaque)", () => {
    const htmls = TEMPLATE_NAMES.map((template) => confirm({ config: { ...config, template } }).html);
    expect(new Set(htmls).size).toBe(TEMPLATE_NAMES.length);
  });

  test("Carte postale : « Bons baisers » accordé à la ville ; sans ville, le nom de l'établissement", () => {
    const text = (address?: string) =>
      confirm({ config: { ...config, template: "postale", address } }).text.replace(/\s+/g, " ");
    expect(text("3 rue du Port, 72000 Le Mans")).toContain("Bons baisers du Mans");
    expect(text("Lieu-dit la Gare, 85590 Les Epesses")).toContain("Bons baisers des Epesses");
    expect(text("8 bd Foch, 49000 Angers")).toContain("Bons baisers d’ Angers");
    const none = text(undefined);
    expect(none).toContain("Bons baisers de La Maison des Tilleuls");
    // Le nom n'est pas répété sous le lieu quand il EST le lieu.
    expect(none).not.toContain("La Maison des Tilleuls La Maison des Tilleuls");
  });

  test("Carte postale et Carnet : cachet et sur-titre sans « : » orphelin (remerciement, annulation, confirmation)", () => {
    for (const template of ["postale", "carnet"] as const) {
      const c = { ...config, template };
      for (const kind of Object.keys(ALL) as RenderedKind[]) {
        const { html, text } = render(kind, { config: c } as never);
        expectDeliverable(html, text);
      }
    }
  });

  test("logo : à la place des initiales dans Linge et Classique seulement ; jamais une URL non https", () => {
    const logoUrl = "https://maison-tilleuls.fr/logo.png";
    for (const template of TEMPLATE_NAMES) {
      const { html, text } = confirm({ config: { ...config, template, logoUrl } });
      const imgs = html.match(/<img\b[^>]*>/g) ?? [];
      expectDeliverable(html, text);
      if (template === "boutique" || template === "standard") {
        expect(imgs, template).toHaveLength(1);
        expect(imgs[0]).toContain('alt="La Maison des Tilleuls"');
        expect(html).not.toContain(">MT<");
      } else expect(imgs, template).toHaveLength(0);
    }
    for (const bad of ["/uploads/logo.png", "http://x.fr/l.png", 'https://x.fr/"><script>']) {
      const { html } = confirm({ config: { ...config, template: "standard", logoUrl: bad } });
      expect(html, bad).not.toContain("<img");
      expect(html).toContain(">MT<");
    }
  });
});

// ─── Bornes de couleur : une seule vérité entre site et emails (issue emails-voyageur/04) ──

/** Ce que la CSS du site fait de la couleur de l'hôte, ramené à une règle email (sans `siteVar`). */
type SiteRule = Omit<HostColorRule, "siteVar">;

/**
 * Lit `--var: oklch(from var(--color-primary) min(l, X) min(c, Y) h)` et
 * `--var: color-mix(in srgb, oklch(…) R%, #hex)` dans une feuille de template.
 */
function siteRule(css: string, siteVar: string): SiteRule | string {
  const decl = css.match(new RegExp(`${siteVar}:\\s*([^;]+);`));
  if (!decl) return `${siteVar} introuvable`;
  const v = decl[1].trim();
  const ok = v.match(/oklch\(from var\(--color-(primary|secondary)\)\s+(l|min\(l, ([\d.]+)\)|max\(l, ([\d.]+)\))\s+(c|min\(c, ([\d.]+)\))\s+h\)/);
  if (!ok) return `${siteVar} : forme non reconnue (${v})`;
  const bounds: SiteRule["bounds"] = {};
  if (ok[3]) bounds.lMax = Number(ok[3]);
  if (ok[4]) bounds.lMin = Number(ok[4]);
  if (ok[6]) bounds.cMax = Number(ok[6]);
  const rule: SiteRule = { from: ok[1] === "primary" ? "primaryColor" : "secondaryColor", bounds };
  const mixed = v.match(/^color-mix\(in srgb, oklch\(.+\)\s+(\d+)%, (#[0-9a-fA-F]{6})\)$/);
  if (v.startsWith("color-mix")) {
    if (!mixed) return `${siteVar} : mélange non reconnu (${v})`;
    rule.mixToward = { color: mixed[2].toUpperCase(), ratio: Number(mixed[1]) / 100 };
  }
  return rule;
}

test.describe("Bornes de couleur : site et emails", () => {
  test("chaque règle de couleur d'un monde email = la variable CSS du template du site qu'elle reproduit", () => {
    for (const t of TEMPLATE_NAMES) {
      const file = `components/public/templates/${SITE_TEMPLATES[t].tpl}.css`;
      const css = readFileSync(join(process.cwd(), file), "utf8");
      const rules = Object.entries(EMAIL_WORLDS[t].hostColors);
      if (rules.length === 0) {
        // Monde qui ignore la couleur de l'hôte : le site aussi.
        expect(css, `${t} : ${file} utilise la couleur de l'hôte, le monde email l'ignore`).not.toMatch(/var\(--color-(primary|secondary)\)/);
        continue;
      }
      for (const [key, { siteVar, ...email }] of rules) {
        const site = siteRule(css, siteVar);
        const norm = (r: SiteRule) => ({ ...r, mixToward: r.mixToward && { ...r.mixToward, color: r.mixToward.color.toUpperCase() } });
        expect(typeof site === "string" ? site : norm(site), `monde ${t}, couleur ${key} : ${file} ${siteVar}`).toEqual(norm(email));
      }
    }
  });
});
