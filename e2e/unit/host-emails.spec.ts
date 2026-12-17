import { test, expect } from "@playwright/test";
import { renderHostEmail, ADMIN, type HostEmailInputs, type HostKind } from "@/lib/email/host";
import { hostSamples } from "@/lib/email/host-samples";

// Emails envoyés à l'hôte et à l'opérateur au style de l'admin (.scratch/emails-hote) : rendu pur, sans envoi.

const samples = hostSamples();
const KINDS = Object.keys(samples) as HostKind[];

function render<K extends HostKind>(kind: K, patch: Partial<HostEmailInputs[K]> = {}) {
  return renderHostEmail(kind, { ...samples[kind], ...patch } as HostEmailInputs[K]);
}

/** Mêmes règles de délivrabilité que les emails voyageur (BRIEF.md). */
function expectDeliverable(html: string, text: string) {
  expect(html).not.toMatch(/<link\b|@import|@font-face|<script|<iframe|<svg|<form|<img\b|url\(/i);
  expect(Buffer.byteLength(html)).toBeLessThan(100 * 1024);
  for (const line of text.split("\n")) {
    expect(line, `ligne « ${line} »`).not.toMatch(/^\s*:|:\s*$/);
  }
}

test.describe("Emails hôte au style de l'admin", () => {
  test("chaque type : délivrable, marque DirectLoc, couleurs de l'admin seulement", () => {
    for (const kind of KINDS) {
      const { html, text, subject } = render(kind);
      expect(subject, kind).not.toBe("");
      expectDeliverable(html, text);
      expect(text, kind).toContain("DirectLoc");
      expect(html, kind).toContain(ADMIN.linen);
      // Jamais l'ancien habillage aux couleurs du site de l'hôte, ni une police web.
      expect(html, kind).not.toMatch(/Cormorant|Garamond/);
    }
  });

  test("objets inchangés", () => {
    expect(render("new_booking").subject).toBe("Nouvelle réservation — Claire Martin (Chambre Lavande, Suite Tilleul)");
    expect(render("paid_after_cancellation").subject).toBe("Paiement reçu, une chambre annulée — remboursement partiel à faire via Stripe (Claire Martin)");
    expect(render("paid_after_cancellation", { cancelledRooms: [] }).subject).toBe("Paiement reçu sur une réservation annulée — remboursez via Stripe (Claire Martin)");
    expect(render("network_notice").subject).toBe("Réservation obtenue grâce à Le Moulin du Pont (réseau DirectLoc)");
    expect(render("network_notice", { role: "sender" }).subject).toBe("Réseau DirectLoc : le voyageur orienté vers Le Moulin du Pont y a réservé");
    expect(render("network_notice", { role: "partner" }).subject).toBe("Groupe partagé avec Le Moulin du Pont : les deux réservations sont confirmées");
    expect(render("network_report").subject).toBe("Réseau DirectLoc : votre bilan de avril 2027");
    expect(render("refund_failed").subject).toBe("Remboursement de 120,00 € échoué (Claire Martin)");
    expect(render("email_bounced").subject).toBe("Email non délivré à Claire Martin");
    expect(render("ical_conflict").subject).toBe("Double réservation — Chambre Lavande (Airbnb)");
    expect(render("ical_sync_broken").subject).toBe("Synchro iCal en panne — 2 calendriers (La Maison des Tilleuls)");
    expect(render("dispute").subject).toBe("Litige : 714,00 € contestés par Claire Martin — réponse avant le 01/06");
    expect(render("password_reset").subject).toBe("Réinitialisation de mot de passe — La Maison des Tilleuls");
    expect(render("password_reset", { hotelName: undefined }).subject).toBe("Réinitialisation de mot de passe — DirectLoc");
    expect(render("callback_request").subject).toBe("Rappel demandé — Jean Dupont");
  });

  test("bouton vers l'admin : seulement avec une origine absolue et un identifiant", () => {
    expect(render("new_booking").text).toContain("Ouvrir le Dossier (https://maison-tilleuls.fr/admin/dossiers/dossier-exemple)");
    expect(render("ical_conflict").text).toContain("Ouvrir la réservation directe (https://maison-tilleuls.fr/admin/reservations/reservation-exemple)");
    expect(render("ical_sync_broken").text).toContain("(https://maison-tilleuls.fr/admin/parametres?tab=calendriers)");
    expect(render("dispute").text).toContain("Ouvrir le Dossier (https://maison-tilleuls.fr/admin/dossiers/dossier-exemple)");
    // Sans origine (BETTER_AUTH_URL absente) : aucun lien relatif, le pied renvoie à directloc.app.
    const noAdmin = render("dispute", { admin: "" });
    expect(noAdmin.html).not.toContain('href="/admin');
    expect(noAdmin.text).not.toContain("Ouvrir le Dossier");
    expect(noAdmin.text).toContain("directloc.app (https://directloc.app)");
    // L'envoyeur du réseau n'a pas ce Dossier : pas de bouton.
    expect(render("network_notice", { role: "sender" }).text).not.toContain("Ouvrir le Dossier");
    // Alerte opérateur (aucun tenant) : pas de bouton ni de nom d'établissement.
    const operator = render("email_bounced", { tenantId: null, hotelName: "DirectLoc" });
    expect(operator.text).not.toContain("Ouvrir le Dossier");
    expect(operator.text).not.toContain("Renvoyer");
  });

  test("ton : les alertes ont un titre rouge, les informations un titre encre", () => {
    const h1 = (html: string) => html.match(/<h1 [^>]*color:(#[0-9A-F]{6})/i)?.[1];
    for (const kind of ["paid_after_cancellation", "refund_failed", "email_bounced", "ical_conflict", "ical_sync_broken", "dispute"] as const) {
      expect(h1(render(kind).html), kind).toBe(ADMIN.danger);
    }
    for (const kind of ["new_booking", "network_notice", "network_report", "password_reset", "callback_request"] as const) {
      expect(h1(render(kind).html), kind).toBe(ADMIN.ink);
    }
  });

  test("le nom de l'établissement apparaît sous la marque (un hôte peut en gérer plusieurs)", () => {
    expect(render("new_booking").text).toMatch(/DirectLoc\n\nLa Maison des Tilleuls\n/);
    expect(render("callback_request").text).not.toContain("La Maison des Tilleuls");
  });

  test("texte saisi (voyageur, hôte, serveur distant) : échappé, jamais interprété", () => {
    const xss = "<script>alert(1)</script>";
    const cases = [
      render("new_booking", { guestName: xss }),
      render("paid_after_cancellation", { guestName: xss, cancelledRooms: [{ name: xss, total: "1.00" }] }),
      render("network_notice", { otherName: xss, partner: { name: xss, phone: xss } }),
      render("refund_failed", { reason: xss }),
      render("email_bounced", { subject: xss, reason: xss, guestPhone: xss }),
      render("ical_conflict", { summary: xss, roomName: xss }),
      render("ical_sync_broken", { sources: [{ sourceName: xss, roomName: xss, category: "timeout", brokenSince: null }] }),
      render("dispute", { reason: xss }),
      render("password_reset", { userName: xss, resetUrl: `https://x.fr/"><script>alert(1)</script>` }),
      render("callback_request", { name: xss, place: xss, ref: xss }),
    ];
    for (const { html } of cases) {
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
    }
  });

  test("montants au format français, une ligne par chambre et par option", () => {
    const { text } = render("new_booking");
    expect(text).toContain("Chambre Lavande (2 pers.) : 294,00 €");
    expect(text).toContain("Petit-déjeuner (2 × 12,00 €) : 24,00 €");
    expect(text).toContain("Montant : 714,00 €");
    expect(text).toContain("Dates : 14 mai 2027 → 17 mai 2027 (3 nuits)");
    // Une seule chambre : la ligne « Chambre », pas de prix par chambre.
    const one = render("new_booking", { rooms: [{ roomName: "Chambre Lavande", totalPrice: "294.00" }], totalPrice: "294.00" });
    expect(one.text).toContain("Chambre : Chambre Lavande");
    expect(one.text).not.toContain("Chambre Lavande :");
  });

  test("synchro iCal : une ligne par calendrier, cause en français, date de panne si connue", () => {
    const { text } = render("ical_sync_broken");
    expect(text).toContain("Chambre Lavande · Airbnb : La plateforme refuse le lien");
    expect(text).toContain("en panne depuis le 2 mai");
    expect(text).toContain("Suite Tilleul · Booking.com : La plateforme ne répond pas (délai dépassé).");
    const one = render("ical_sync_broken", { sources: [samples.ical_sync_broken.sources[0]] });
    expect(one.subject).toBe("Synchro iCal en panne — Airbnb (Chambre Lavande)");
    expect(one.text).toContain("Un calendrier externe ne peut plus être lu");
  });

  test("bilan du réseau : singulier et pluriel", () => {
    const one = render("network_report", { sent: 1, received: 0, bookings: 1 }).text;
    expect(one).toContain("1 voyageur orienté vers un voisin");
    expect(one).toContain("0 voyageur reçu d’un voisin");
    expect(render("network_report").text).toContain("3 voyageurs orientés vers un voisin");
  });
});
