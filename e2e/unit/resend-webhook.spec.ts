import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { parseBouncedEvent, verifyResendSignature } from "@/lib/resend-webhook";

// Webhook Resend (email refusé → alerte à l'hôte) : signature Svix et lecture de l'événement.
const SECRET = "whsec_" + Buffer.from("cle-de-test-resend-32-octets!!!!").toString("base64");
const NOW = 1_800_000_000;

function sign(body: string, id = "msg_1", ts = NOW, secret = SECRET) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return { id, timestamp: String(ts), signature: `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}` };
}

test.describe("Signature Svix", () => {
  const body = '{"type":"email.bounced"}';

  test("signature valide (seule ou parmi plusieurs) → acceptée", () => {
    expect(verifyResendSignature(SECRET, sign(body), body, NOW)).toBe(true);
    const h = sign(body);
    expect(verifyResendSignature(SECRET, { ...h, signature: `v1,AAAA ${h.signature}` }, body, NOW)).toBe(true);
  });

  test("corps modifié, mauvais secret, en-têtes manquants → refusée", () => {
    expect(verifyResendSignature(SECRET, sign(body), body + " ", NOW)).toBe(false);
    const other = "whsec_" + Buffer.from("autre-cle").toString("base64");
    expect(verifyResendSignature(SECRET, sign(body, "msg_1", NOW, other), body, NOW)).toBe(false);
    expect(verifyResendSignature(SECRET, { ...sign(body), signature: null }, body, NOW)).toBe(false);
    expect(verifyResendSignature(SECRET, { ...sign(body), id: null }, body, NOW)).toBe(false);
    expect(verifyResendSignature("", sign(body), body, NOW)).toBe(false);
    expect(verifyResendSignature(SECRET, { ...sign(body), signature: "v2,abc" }, body, NOW)).toBe(false);
  });

  test("rejeu : horodatage à plus de 5 min ou non numérique → refusée", () => {
    expect(verifyResendSignature(SECRET, sign(body, "m", NOW - 301), body, NOW)).toBe(false);
    expect(verifyResendSignature(SECRET, sign(body, "m", NOW + 301), body, NOW)).toBe(false);
    expect(verifyResendSignature(SECRET, sign(body, "m", NOW - 299), body, NOW)).toBe(true);
    expect(verifyResendSignature(SECRET, { ...sign(body), timestamp: "abc" }, body, NOW)).toBe(false);
  });
});

test.describe("Événement email.bounced", () => {
  test("bounce La Poste → destinataire en minuscules, objet, réponse du serveur, type", () => {
    const e = parseBouncedEvent({
      type: "email.bounced",
      data: {
        to: ["MMG@LaPoste.net"],
        subject: "Confirmation de réservation — APPART ALMA",
        bounce: { message: "550 5.7.1 Suspicion de contenu non sollicite LPN007_510", type: "Transient", subType: "General" },
      },
    });
    expect(e).toEqual({
      to: ["mmg@laposte.net"],
      subject: "Confirmation de réservation — APPART ALMA",
      reason: "550 5.7.1 Suspicion de contenu non sollicite LPN007_510",
      bounceType: "Transient",
    });
  });

  test("autres événements, payload malformé, destinataire absent → ignoré", () => {
    expect(parseBouncedEvent({ type: "email.delivered", data: { to: ["a@b.c"] } })).toBeNull();
    expect(parseBouncedEvent({ type: "email.bounced", data: { to: [] } })).toBeNull();
    expect(parseBouncedEvent({ type: "email.bounced", data: { to: ["pas-une-adresse", 42] } })).toBeNull();
    expect(parseBouncedEvent({ type: "email.bounced" })).toBeNull();
    expect(parseBouncedEvent(null)).toBeNull();
    expect(parseBouncedEvent("email.bounced")).toBeNull();
  });

  test("champs absents ou géants → chaînes vides ou tronquées", () => {
    const e = parseBouncedEvent({ type: "email.bounced", data: { to: "x@y.z", subject: "s".repeat(5000) } })!;
    expect(e.subject).toHaveLength(300);
    expect(e.reason).toBe("");
    expect(e.bounceType).toBe("");
  });
});
