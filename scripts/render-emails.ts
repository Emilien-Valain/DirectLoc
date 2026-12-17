/**
 * Écrit chaque email voyageur dans chaque monde, et chaque email hôte (style admin), en HTML + texte,
 * sans rien envoyer : revue visuelle, mail-tester, relecture de la version texte.
 * Usage : npx tsx scripts/render-emails.ts [dossier]   (défaut : .email-samples/, ignoré par git)
 * Pour un envoi réel dans une boîte : scripts/send-all-emails.ts.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TEMPLATE_NAMES, type TenantConfig } from "@/lib/tenant-context";
import { renderGuestEmail, type RenderedEmail } from "@/lib/email/build";
import type { DossierEmailData } from "@/lib/email/types";
import { renderHostEmail, type HostKind } from "@/lib/email/host";
import { hostSamples } from "@/lib/email/host-samples";

const out = process.argv[2] ?? ".email-samples";
mkdirSync(out, { recursive: true });

const day = (offset: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + offset));
};

const config: TenantConfig = {
  primaryColor: "#2A5C40",
  secondaryColor: "#F3EFE9",
  address: "12 rue des Tilleuls, 22100 Dinan",
  phone: "02 96 00 00 00",
  email: "contact@maison-tilleuls.fr",
  checkInTime: "16:00",
  checkOutTime: "11:00",
  accessLines: ["Gare de Dinan : 10 min", "Saint-Malo : 30 min"],
  reviewUrl: "https://g.page/r/exemple",
  reminderMessage: "Le code du portail est 4821.\nParking dans la cour.",
  postStayMessage: "Merci {prenom} ! Au plaisir de vous revoir à {etablissement}.",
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

const host = { ...twoRooms, rooms: undefined, totalPrice: undefined, nights: undefined };
const kept = { name: "Chambre Glycine", total: "345.00" };
const gone = { name: "Suite Tilleul", total: "420.00" };

/** Un exemple par type d'email (et la confirmation d'une chambre), données ci-dessus. */
const samples = (config: TenantConfig): [string, () => RenderedEmail][] => {
  const d = { ...twoRooms, config };
  const h = { ...host, config };
  return [
    ["confirmation-2-chambres", () => renderGuestEmail("confirmation", { ...d, paidOnline: true, confirmationMessage: config.confirmationMessage })],
    ["confirmation-1-chambre", () => renderGuestEmail("confirmation", { ...oneRoom, config, paidOnline: false, confirmationMessage: config.confirmationMessage })],
    ["modification", () => renderGuestEmail("modification", d)],
    ["lien-paiement", () => renderGuestEmail("payment_link", { ...d, url: "https://maison-tilleuls.fr/payer/exemple" })],
    ["annulation", () => renderGuestEmail("cancellation", { ...h, checkIn: d.checkIn, checkOut: d.checkOut, roomNames: [kept.name, gone.name], reason: "admin" })],
    ["annulation-paiement-expire", () => renderGuestEmail("cancellation", { ...h, checkIn: d.checkIn, checkOut: d.checkOut, roomNames: [kept.name], reason: "payment_expired" })],
    ["annulation-partielle", () => renderGuestEmail("partial_cancellation", { ...h, checkIn: d.checkIn, checkOut: d.checkOut, cancelledRooms: [gone], keptRooms: [kept], newTotal: "345.00" })],
    ["remboursement", () => renderGuestEmail("refund", { ...h, checkIn: d.checkIn, checkOut: d.checkOut, amount: 420 })],
    ["rappel", () => renderGuestEmail("reminder", { ...d, checkIn: day(2), checkOut: day(5), daysUntil: 2 })],
    ["merci", () => renderGuestEmail("thank_you", { ...d, checkIn: day(-3), checkOut: day(0), invoiceNumber: "F-2027-0042" })],
    ["facture", () => renderGuestEmail("invoice", { ...h, number: "F-2027-0042" })],
    ["avoir", () => renderGuestEmail("credit_note", { ...h, number: "A-2027-0003", invoiceNumber: "F-2027-0042" })],
  ];
};

let count = 0;
for (const template of TEMPLATE_NAMES) {
  for (const [name, render] of samples({ ...config, template })) {
    const { subject, html, text } = render();
    writeFileSync(join(out, `${name}-${template}.html`), html);
    writeFileSync(join(out, `${name}-${template}.txt`), `Objet : ${subject}\n\n${text}`);
    count++;
  }
}
const hosts = hostSamples();
for (const kind of Object.keys(hosts) as HostKind[]) {
  const { subject, html, text } = renderHostEmail(kind, hosts[kind] as never);
  writeFileSync(join(out, `hote-${kind}.html`), html);
  writeFileSync(join(out, `hote-${kind}.txt`), `Objet : ${subject}\n\n${text}`);
  count++;
}
console.log(`${count} exemples écrits dans ${out}/`);
