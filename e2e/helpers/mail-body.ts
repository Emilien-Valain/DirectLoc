import type { CapturedMail } from "./smtp-sink";

/**
 * Une partie d'un mail multipart (« text/html » ou « text/plain ») : en-têtes du message + corps de
 * cette partie. Tout email part en HTML + texte (lib/email-text.ts) ; les recherches de contenu et
 * d'échappement XSS portent sur le HTML (le texte brut affiche « <script> » tel quel, sans danger).
 */
function mailPart(raw: string, type: "text/html" | "text/plain"): string | null {
  const at = raw.search(new RegExp(`^Content-Type: ${type}`, "mi"));
  if (at === -1) return null;
  const headersEnd = raw.indexOf("\r\n\r\n");
  const bodyStart = raw.indexOf("\r\n\r\n", at);
  if (bodyStart === -1) return null;
  const end = raw.indexOf("\r\n--", bodyStart + 4);
  return raw.slice(0, headersEnd) + "\r\n\r\n" + raw.slice(bodyStart + 4, end === -1 ? undefined : end);
}

function decodeQuotedPrintable(raw: string): string {
  const joined = raw.replace(/=\r\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    const hex = joined.slice(i + 1, i + 3);
    if (joined[i] === "=" && /^[0-9A-F]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(...Buffer.from(joined[i], "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

/** Corps HTML d'un mail capturé (en-têtes du message compris), quoted-printable décodé en UTF-8 (accents compris). */
export function mailBody(mail: CapturedMail): string {
  return decodeQuotedPrintable(mailPart(mail.raw, "text/html") ?? mail.raw);
}

/** Version texte (text/plain) d'un mail capturé, sans les en-têtes ; null si le mail n'en a pas. */
export function mailPlainText(mail: CapturedMail): string | null {
  const part = mailPart(mail.raw, "text/plain");
  if (part === null) return null;
  const full = decodeQuotedPrintable(part);
  return full.slice(full.indexOf("\r\n\r\n") + 4);
}

/** Sujet décodé (encoded-word =?UTF-8?Q?…?= ou =?UTF-8?B?…?= de nodemailer). */
export function mailSubject(mail: CapturedMail): string {
  const m = /^Subject: (.*(?:\r\n[ \t].*)*)/m.exec(mail.raw);
  if (!m) return "";
  return m[1]
    .replace(/\r\n[ \t]/g, " ")
    .replace(/=\?UTF-8\?([QB])\?([^?]*)\?=\s*/gi, (_, enc: string, text: string) =>
      enc.toUpperCase() === "B"
        ? Buffer.from(text, "base64").toString("utf8")
        : Buffer.from(
            text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16))),
            "latin1",
          ).toString("utf8"),
    )
    .trim();
}

const NAMED: Record<string, string> = {
  eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ocirc: "ô", ccedil: "ç", rsquo: "’", laquo: "«", raquo: "»", nbsp: " ", rarr: "→", middot: "·", euro: "€",
};

/**
 * Corps HTML seul (sans les en-têtes : le sujet est du texte brut, pas du HTML), entités d'accent
 * (&eacute;…) remplacées pour chercher du texte français. Laisse &lt; &gt; &amp; &quot; &#039;
 * tels quels : les tests d'échappement les lisent encore.
 */
export function mailText(mail: CapturedMail): string {
  const full = mailBody(mail);
  const start = full.indexOf("\r\n\r\n");
  return (start === -1 ? full : full.slice(start + 4)).replace(/&([a-z]+);/g, (m, name: string) => NAMED[name] ?? m);
}
