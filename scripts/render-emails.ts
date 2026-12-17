/**
 * Écrit chaque email voyageur porté sur le nouveau rendu, dans chaque monde, en HTML + texte,
 * sans rien envoyer : revue visuelle, mail-tester, relecture de la version texte.
 * Usage : npx tsx scripts/render-emails.ts [dossier]   (défaut : .email-samples/, ignoré par git)
 * Pour un envoi réel dans une boîte : scripts/send-all-emails.ts.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TEMPLATE_NAMES } from "@/lib/tenant-context";
import { renderGuestEmail } from "@/lib/email/build";
import type { DossierEmailData } from "@/lib/email/types";

const out = process.argv[2] ?? ".email-samples";
mkdirSync(out, { recursive: true });

const day = (offset: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + offset));
};

const config = {
  primaryColor: "#2A5C40",
  secondaryColor: "#F3EFE9",
  address: "12 rue des Tilleuls, 22100 Dinan",
  phone: "02 96 00 00 00",
  email: "contact@maison-tilleuls.fr",
  checkInTime: "16:00",
  checkOutTime: "11:00",
  accessLines: ["Gare de Dinan : 10 min", "Saint-Malo : 30 min"],
  reviewUrl: "https://g.page/r/exemple",
  confirmationMessage: "Bonjour {prenom}, l'arrivée se fait à partir de 16 h.\nLe code du portail vous sera envoyé la veille.",
};

const twoRooms: DossierEmailData = {
  guestName: "Claire Martin",
  guestFirstName: "Claire",
  guestEmail: "claire@example.com",
  checkIn: day(40),
  checkOut: day(43),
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
      extras: [{ label: "Petit-déjeuner", quantity: 2, unitPrice: 12, total: 72 }],
      roomInfo: { etage: "2e étage", wifi: "Glycine-2027", wifi_mdp: "tilleul22" },
      roomMessage: "Glycine est au {etage}, sans ascenseur.\nWi-Fi : {wifi} / {wifi_mdp}",
    },
    { roomName: "Suite Tilleul", totalPrice: "420.00", guestCount: 3, roomBeds: 2 },
  ],
  totalPrice: "765.00",
};
const oneRoom: DossierEmailData = { ...twoRooms, checkIn: day(3), checkOut: day(5), nights: 2, rooms: [twoRooms.rooms[0]], totalPrice: "345.00" };

const samples: [string, DossierEmailData][] = [
  ["confirmation-2-chambres", twoRooms],
  ["confirmation-1-chambre", oneRoom],
];

for (const template of TEMPLATE_NAMES) {
  for (const [name, data] of samples) {
    const withTemplate = { ...data, config: { ...config, template } };
    const { subject, html, text } = renderGuestEmail("confirmation", { ...withTemplate, confirmationMessage: config.confirmationMessage });
    writeFileSync(join(out, `${name}-${template}.html`), html);
    writeFileSync(join(out, `${name}-${template}.txt`), `Objet : ${subject}\n\n${text}`);
  }
}
console.log(`${TEMPLATE_NAMES.length * samples.length} exemples écrits dans ${out}/`);
