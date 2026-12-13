import { test, expect } from "@playwright/test";
import { htmlToText, senderName } from "@/lib/email-text";

// Chaque email part aussi en texte (multipart/alternative) : La Poste a refusé une confirmation HTML seule (LPN007_510).
test.describe("Version texte des emails", () => {
  test("récapitulatif : titre, lignes de tableau « libellé : valeur », entités décodées", () => {
    const html = `<html><head><style>p{color:red}</style></head><body>
<h2>R&eacute;servation confirm&eacute;e</h2>
<p>Bonjour Magalie,</p>
<table><tr><td>Arriv&eacute;e</td><td>mer. 28 juillet 2027</td></tr>
<tr><td>Total pay&eacute;</td><td>212,78&nbsp;&euro;</td></tr></table>
<p>&laquo;&nbsp;&Agrave; bient&ocirc;t&nbsp;&raquo; &#039;ok&#039;</p></body></html>`;
    const text = htmlToText(html);
    expect(text).toContain("Réservation confirmée");
    expect(text).toContain("Arrivée : mer. 28 juillet 2027");
    expect(text).toContain("Total payé : 212,78 €");
    expect(text).toContain("« À bientôt » 'ok'");
    expect(text).not.toMatch(/<|&[a-z]+;|color:red/);
  });

  test("liens : « texte (url) », mailto sans préfixe, lien = texte affiché une seule fois", () => {
    const text = htmlToText(
      `<p><a href="https://appart-alma.fr/reserver">Votre s&eacute;jour</a> · <a href="mailto:contact@hotel.fr">contact@hotel.fr</a> · <a href="https://x.fr">https://x.fr</a></p>`,
    );
    expect(text).toContain("Votre séjour (https://appart-alma.fr/reserver)");
    expect(text).toContain("contact@hotel.fr");
    expect(text).not.toContain("mailto:");
    expect(text).not.toContain("https://x.fr (https://x.fr)");
  });

  test("XSS : un texte saisi déjà échappé reste du texte, jamais rejoué en HTML", () => {
    const text = htmlToText("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
    expect(text.trim()).toBe("<script>alert(1)</script>");
  });

  test("vide → ligne vide, pas d'erreur ; pas plus d'une ligne blanche d'affilée", () => {
    expect(htmlToText("")).toBe("\n");
    expect(htmlToText("<p>a</p><p></p><p></p><div></div><p>b</p>")).toBe("a\n\nb\n");
  });
});

test.describe("Nom d'expéditeur", () => {
  test("établissement → « X via DirectLoc » ; plateforme → « DirectLoc »", () => {
    expect(senderName("APPART ALMA")).toBe("APPART ALMA via DirectLoc");
    expect(senderName("DirectLoc")).toBe("DirectLoc");
    expect(senderName("")).toBe("DirectLoc");
  });

  test("injection d'en-tête : retours à la ligne et chevrons retirés", () => {
    expect(senderName('Hôtel\r\nBcc: x@y.z <a@b.c> "q"')).toBe("Hôtel Bcc: x@y.z a@b.c q via DirectLoc");
  });
});
