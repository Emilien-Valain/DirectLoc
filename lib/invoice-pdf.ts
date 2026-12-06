import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { countryName } from "@/lib/countries";
import { FRANCHISE_MENTION, formatVatRate } from "@/lib/invoicing";
import { formatCents, type InvoiceKind, type InvoiceSnapshot } from "@/lib/invoice-snapshot";

/** Pénalités de retard : taux légal minimal d'une facture B2B (3 fois le taux d'intérêt légal). */
export const LATE_PENALTY_MENTION =
  "Pénalités de retard : trois fois le taux d'intérêt légal, exigibles dès le lendemain de la date d'échéance.";

/**
 * PDF d'une facture ou d'un avoir, rendu depuis l'instantané seul (ADR-0014) : aucun accès à la
 * base, le même instantané donne toujours les mêmes octets (dates du document = date d'émission).
 * Mise en page reprise du PDF de confirmation (lib/reservation-pdf.ts) : Helvetica, filets, accent doré.
 */
export async function renderInvoicePdf(invoice: {
  kind: InvoiceKind;
  number: string;
  issuedAt: Date;
  demo: boolean;
  snapshot: InvoiceSnapshot;
}): Promise<{ bytes: Uint8Array; filename: string }> {
  const s = invoice.snapshot;
  const issuedAt = new Date(invoice.issuedAt);
  const credit = invoice.kind === "credit_note";
  const assujetti = s.seller.vatRegime === "assujetti";

  const pdfDoc = await PDFDocument.create();
  // Métadonnées figées : sans elles, deux rendus du même instantané différeraient.
  pdfDoc.setCreationDate(issuedAt);
  pdfDoc.setModificationDate(issuedAt);
  pdfDoc.setProducer("DirectLoc");
  pdfDoc.setCreator("DirectLoc");
  pdfDoc.setTitle(`${credit ? "Avoir" : "Facture"} ${invoice.number}`);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const dark = rgb(0.1, 0.1, 0.1);
  const medium = rgb(0.35, 0.35, 0.35);
  const light = rgb(0.6, 0.6, 0.6);
  const accent = rgb(0.76, 0.55, 0.2);
  const lineColor = rgb(0.85, 0.83, 0.8);
  const green = rgb(0.1, 0.55, 0.2);

  const margin = 50;
  const right = 595 - margin;
  const pageWidth = right - margin;
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdfDoc.addPage([595, 842]);
    pages.push(page);
    y = 792;
  };
  newPage();
  const ensure = (space: number) => {
    if (y - space < 80) newPage();
  };

  // Helvetica standard = WinAnsi : un caractère hors jeu (emoji, idéogramme) ferait échouer tout le PDF.
  const printable = (text: string) =>
    [...text]
      .filter((c) => {
        try {
          helvetica.encodeText(c);
          return true;
        } catch {
          return false;
        }
      })
      .join("");

  /** Découpe en lignes tenant dans `width` (retours à la ligne conservés, mots trop longs coupés). */
  const wrap = (raw: string, font: PDFFont, size: number, width: number, max = 6): string[] => {
    const out: string[] = [];
    for (const para of printable(raw.replace(/\r/g, "")).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width) {
          let cut = w.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
          if (line) out.push(line);
          out.push(w.slice(0, cut));
          line = "";
          w = w.slice(cut);
        }
        const next = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(next, size) > width) {
          out.push(line);
          line = w;
        } else line = next;
      }
      if (line) out.push(line);
    }
    if (out.length > max) return [...out.slice(0, max - 1), `${out[max - 1].slice(0, -3)}...`];
    return out;
  };
  /** Une ligne, tronquée avec « ... » si trop large. */
  const fit = (raw: string, font: PDFFont, size: number, width: number) => {
    const t = printable(raw.replace(/\s+/g, " "));
    if (font.widthOfTextAtSize(t, size) <= width) return t;
    let cut = t.length;
    while (cut > 0 && font.widthOfTextAtSize(`${t.slice(0, cut)}...`, size) > width) cut--;
    return `${t.slice(0, cut)}...`;
  };
  const text = (t: string, x: number, size: number, font = helvetica, color = dark) =>
    page.drawText(t, { x, y, size, font, color });
  const textRight = (t: string, xRight: number, size: number, font = helvetica, color = dark) =>
    page.drawText(t, { x: xRight - font.widthOfTextAtSize(t, size), y, size, font, color });
  const rule = (from = margin, thickness = 0.5) =>
    page.drawLine({ start: { x: from, y }, end: { x: right, y }, thickness, color: lineColor });
  const formatDate = (d: Date | string) =>
    new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
  const formatStayDate = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  // ── En-tête : établissement à gauche, titre et numéro à droite ──
  text(fit(s.seller.tradeName, bold, 20, 300), margin, 20, bold);
  textRight(credit ? "AVOIR" : "FACTURE", right, 18, bold, accent);
  y -= 20;
  textRight(`N° ${invoice.number}`, right, 11, bold);
  y -= 15;
  textRight(`Date : ${formatDate(issuedAt)}`, right, 9, helvetica, medium);
  if (credit && s.creditsNumber) {
    y -= 13;
    textRight(`Avoir sur la facture ${s.creditsNumber}`, right, 9, helvetica, medium);
  }
  y -= 22;
  rule(margin, 1);
  y -= 22;

  // ── Vendeur et client, côte à côte ──
  const colW = pageWidth / 2 - 15;
  const sellerLines = [
    s.seller.legalForm ? `${s.seller.name} (${s.seller.legalForm})` : s.seller.name,
    ...wrap(s.seller.address, helvetica, 9, colW, 4),
    `SIRET : ${s.seller.siret}`,
    ...(s.seller.vatNumber ? [`N° TVA : ${s.seller.vatNumber}`] : []),
    ...[s.seller.phone, s.seller.email].filter((v): v is string => !!v),
  ];
  const buyerLines = [
    s.buyer.name,
    ...(s.buyer.company ? [`À l'attention de ${s.buyer.guestName}`] : []),
    ...(s.buyer.address ? wrap(s.buyer.address, helvetica, 9, colW, 4) : []),
    ...(s.buyer.country && !s.buyer.company ? [countryName(s.buyer.country)] : []),
    ...(s.buyer.vatNumber ? [`N° TVA : ${s.buyer.vatNumber}`] : []),
    ...(s.buyer.email ? [s.buyer.email] : []),
  ];
  const xBuyer = margin + pageWidth / 2 + 15;
  text("VENDEUR", margin, 8, bold, accent);
  text("FACTURÉ À", xBuyer, 8, bold, accent);
  y -= 16;
  const top = y;
  sellerLines.forEach((l, i) => {
    page.drawText(fit(l, i === 0 ? bold : helvetica, i === 0 ? 10 : 9, colW), {
      x: margin, y: top - i * 13, size: i === 0 ? 10 : 9, font: i === 0 ? bold : helvetica, color: i === 0 ? dark : medium,
    });
  });
  buyerLines.forEach((l, i) => {
    page.drawText(fit(l, i === 0 ? bold : helvetica, i === 0 ? 10 : 9, colW), {
      x: xBuyer, y: top - i * 13, size: i === 0 ? 10 : 9, font: i === 0 ? bold : helvetica, color: i === 0 ? dark : medium,
    });
  });
  y = top - Math.max(sellerLines.length, buyerLines.length) * 13 - 14;

  // ── Séjour ──
  rule();
  y -= 18;
  const nights = `${s.stay.nights} nuit${s.stay.nights > 1 ? "s" : ""}`;
  text(`Séjour du ${formatStayDate(s.stay.checkIn)} au ${formatStayDate(s.stay.checkOut)} (${nights})`, margin, 10, bold);
  textRight(`Réf. dossier : ${s.dossierRef}`, right, 9, helvetica, light);
  y -= 24;

  // ── Avoir : motif (montants négatifs = crédit au profit du client) ──
  if (credit && s.creditReason) {
    for (const line of wrap(`Motif : ${s.creditReason}`, helvetica, 9, pageWidth, 4)) {
      text(line, margin, 9, helvetica, medium);
      y -= 13;
    }
    y -= 11;
  }

  // ── Lignes, une section par chambre ──
  const col = { qty: 335, unit: 410, rate: 455, total: right };
  const labelW = col.qty - 40 - margin;
  const header = () => {
    ensure(40);
    text("DÉSIGNATION", margin, 7, bold, light);
    textRight("QTÉ", col.qty, 7, bold, light);
    textRight("PU TTC", col.unit, 7, bold, light);
    if (assujetti) textRight("TVA", col.rate, 7, bold, light);
    textRight("MONTANT TTC", col.total, 7, bold, light);
    y -= 6;
    rule();
    y -= 14;
  };
  for (const room of s.rooms) {
    ensure(70);
    const heading = credit || room.guestCount === 0 ? room.name : `${room.name} · ${room.guestCount} voyageur${room.guestCount > 1 ? "s" : ""}`;
    text(fit(heading, bold, 9, pageWidth).toUpperCase(), margin, 9, bold, accent);
    y -= 16;
    header();
    for (const l of room.lines) {
      ensure(18);
      text(fit(l.label, helvetica, 9, labelW), margin, 9, helvetica, dark);
      textRight(String(l.quantity), col.qty, 9, helvetica, medium);
      textRight(formatCents(l.unitPriceCents), col.unit, 9, helvetica, medium);
      if (assujetti) textRight(l.vatRate === null ? "-" : `${formatVatRate(l.vatRate)} %`, col.rate, 9, helvetica, medium);
      const amount = l.exempt ? (l.kind === "tax" ? "Exonérée" : "Offert") : formatCents(l.totalCents);
      textRight(amount, col.total, 9, helvetica, dark);
      y -= 16;
    }
    y -= 8;
  }

  // ── Totaux ──
  const tot = s.totals;
  const xLabel = 330;
  const totalRow = (label: string, cents: number, big = false) => {
    ensure(20);
    text(label, xLabel, big ? 11 : 9, big ? bold : helvetica, big ? dark : medium);
    textRight(formatCents(cents), right, big ? 11 : 9, big ? bold : helvetica, dark);
    y -= big ? 20 : 15;
  };
  ensure(60 + tot.byRate.length * 15);
  rule(xLabel);
  y -= 16;
  if (assujetti) {
    for (const r of tot.byRate) {
      totalRow(`Base HT ${formatVatRate(r.rate)} %`, r.htCents);
      totalRow(`TVA ${formatVatRate(r.rate)} %`, r.vatCents);
    }
    totalRow("Total HT", tot.htCents);
    totalRow("Total TVA", tot.vatCents);
    totalRow("Total TTC", tot.ttcCents);
  } else {
    totalRow("Total", tot.ttcCents);
  }
  if (tot.touristTaxCents !== 0) totalRow("Taxe de séjour (hors TVA)", tot.touristTaxCents);
  ensure(30);
  y -= 2;
  rule(xLabel);
  y -= 18;
  totalRow(credit ? "Montant de l'avoir" : "Total à payer", tot.totalCents, true);

  // ── Mentions ──
  y -= 10;
  const mentions: string[] = [];
  if (credit && s.creditsNumber) mentions.push(`Les montants négatifs viennent en déduction de la facture ${s.creditsNumber}.`);
  if (!assujetti) mentions.push(FRANCHISE_MENTION);
  if (tot.touristTaxCents !== 0) mentions.push("Taxe de séjour collectée pour le compte de la commune, hors champ de la TVA.");
  // Facture au nom d'une société (B2B) : conditions de règlement et pénalités (art. L441-9 et D441-5 du Code de commerce).
  if (s.buyer.company && !credit) {
    if (!s.paidAt && tot.totalCents > 0) {
      mentions.push(`Échéance : ${formatDate(issuedAt)} (paiement à réception de la facture).`);
    }
    mentions.push(
      LATE_PENALTY_MENTION,
      "Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 euros.",
    );
  }
  for (const m of mentions) {
    for (const line of wrap(m, helvetica, 9, pageWidth, 3)) {
      ensure(16);
      text(line, margin, 9, helvetica, medium);
      y -= 13;
    }
    y -= 2;
  }
  if (s.paidAt && !credit) {
    ensure(24);
    y -= 6;
    text(`Acquittée le ${formatDate(s.paidAt)}`, margin, 11, bold, green);
    y -= 16;
  }

  // ── Pied de page et filigrane démo, sur chaque page ──
  pages.forEach((p, i) => {
    if (invoice.demo) {
      p.drawText("SPÉCIMEN", {
        x: 130, y: 260, size: 96, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.15, rotate: degrees(45),
      });
    }
    p.drawText(
      printable(`${s.seller.name} · SIRET ${s.seller.siret} · ${credit ? "Avoir" : "Facture"} ${invoice.number} · page ${i + 1}/${pages.length}`),
      { x: margin, y: 40, size: 7, font: helvetica, color: light },
    );
  });

  const bytes = await pdfDoc.save({ useObjectStreams: false });
  return { bytes, filename: `${credit ? "avoir" : "facture"}-${invoice.number}.pdf` };
}
