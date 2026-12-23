import { test, expect } from "@playwright/test";
import { isMalformedRequestError, isNoise, isStaleChunkError, MAX_MESSAGE, scrubError, scrubPath, scrubText } from "../../lib/error-scrub";

/** Error tracking : rien de personnel ne part chez PostHog, et le bruit navigateur est écarté (lib/error-scrub). */

test("emails masqués, querystrings et fragments retirés des URLs (jeton iCal, session Stripe)", () => {
  const out = scrubText(
    "Échec pour Jean.Dupont+resa@gmail.com sur https://www.airbnb.fr/calendar/ical/123.ics?t=SECRET#x et http://localhost:3001/reserver/merci?session_id=cs_test_42",
    2000,
  );
  expect(out).toBe(
    "Échec pour [email] sur https://www.airbnb.fr/calendar/ical/123.ics et http://localhost:3001/reserver/merci",
  );
  expect(out).not.toContain("SECRET");
  expect(out).not.toContain("cs_test_42");
});

test("stack de navigateur : fichiers gardés, query des chunks retirée", () => {
  const stack = "Error: x\n    at f (https://hotel.fr/_next/static/chunks/a1.js?dpl=abc:1:42)\n    at webpack://app/./x.tsx?3f2a:10:5";
  expect(scrubText(stack, 8000)).toBe("Error: x\n    at f (https://hotel.fr/_next/static/chunks/a1.js)\n    at webpack://app/./x.tsx");
});

test("longueurs plafonnées ; texte vide et 500 caractères inchangés", () => {
  expect(scrubText("", 10)).toBe("");
  const long = "a".repeat(5000);
  expect(scrubText(long, MAX_MESSAGE)).toHaveLength(MAX_MESSAGE + 1); // + « … »
  expect(scrubText("b".repeat(500), MAX_MESSAGE)).toBe("b".repeat(500));
});

test("chemin de page : sans query ni fragment ; vide → /", () => {
  expect(scrubPath("/reserver/merci?session_id=cs_1&email=a@b.fr#top")).toBe("/reserver/merci");
  expect(scrubPath("?x=1")).toBe("/");
  expect(scrubPath("/contact/jean@x.fr")).toBe("/contact/[email]");
});

test("scrubError : nom et stack gardés et nettoyés ; non-Error (chaîne, objet, null) acceptés", () => {
  const e = new TypeError("lecture de undefined pour a@b.fr");
  const clean = scrubError(e);
  expect(clean.name).toBe("TypeError");
  expect(clean.message).toBe("lecture de undefined pour [email]");
  expect(clean.stack).not.toContain("a@b.fr");
  expect(scrubError("texte brut").message).toBe("texte brut");
  expect(scrubError({ code: 42 }).message).toBe('{"code":42}');
  expect(scrubError(null).message).toBe("null");
  expect(scrubError(new Error("")).message).toBe("Error");
});

test("XSS : le texte part tel quel (échappé à l'affichage par PostHog), jamais exécuté ici", () => {
  expect(scrubText("<script>alert(1)</script>", 100)).toBe("<script>alert(1)</script>");
});

test("bruit écarté : « Script error. », ResizeObserver, extensions, scripts d'un autre domaine, message vide", () => {
  const origin = "https://appart-alma.fr";
  expect(isNoise({ message: "Script error." })).toBe(true);
  expect(isNoise({ message: "   " })).toBe(true);
  expect(isNoise({ message: "ResizeObserver loop completed with undelivered notifications." })).toBe(true);
  expect(isNoise({ message: "x", filename: "chrome-extension://abc/content.js", origin })).toBe(true);
  expect(isNoise({ message: "x", filename: "https://js.stripe.com/v3/", origin })).toBe(true);
  // Gardés : nos scripts, fichier inconnu, sans fichier.
  expect(isNoise({ message: "x", filename: "https://appart-alma.fr/_next/static/chunks/a.js", origin })).toBe(false);
  expect(isNoise({ message: "x", filename: "<anonymous>", origin })).toBe(false);
  expect(isNoise({ message: "Cannot read properties of undefined" })).toBe(false);
});

test("bruit écarté : fetch coupé côté visiteur (Firefox, Chrome, Safari), pas les autres TypeError", () => {
  expect(isNoise({ message: "NetworkError when attempting to fetch resource." })).toBe(true);
  expect(isNoise({ message: "Failed to fetch" })).toBe(true);
  expect(isNoise({ message: "Load failed" })).toBe(true);
  expect(isNoise({ message: "Failed to fetch dynamically imported module: /x.js" })).toBe(false);
  expect(isNoise({ message: "fetch is not a function" })).toBe(false);
});

test("requête malformée (scanner) : limite de corps et FormData illisible écartées, le reste gardé", () => {
  expect(isMalformedRequestError(new Error("Body exceeded 1 MB limit.\nTo configure..."))).toBe(true);
  expect(isMalformedRequestError(new TypeError("Failed to parse body as FormData."))).toBe(true);
  expect(isMalformedRequestError(new Error("The router state header was sent but could not be parsed."))).toBe(true);
  expect(isMalformedRequestError(new Error("Invariant: Expected RSC response, got text/plain. This is a bug in Next.js."))).toBe(true);
  expect(isMalformedRequestError(new Error("Invariant: something else"))).toBe(false);
  expect(isMalformedRequestError(new Error("Cannot read properties of undefined"))).toBe(false);
  expect(isMalformedRequestError("Body exceeded 1 MB limit")).toBe(false);
  expect(isMalformedRequestError(null)).toBe(false);
});

test("chunk périmé après déploiement reconnu (Turbopack, webpack), pas les autres erreurs", () => {
  expect(isStaleChunkError(Object.assign(new Error("x"), { name: "ChunkLoadError" }))).toBe(true);
  expect(isStaleChunkError(new Error("Failed to load chunk /_next/static/chunks/3mz.js from module 964893"))).toBe(true);
  expect(isStaleChunkError(new Error("Loading chunk 123 failed."))).toBe(true);
  expect(isStaleChunkError(new Error("Cannot read properties of undefined"))).toBe(false);
  expect(isStaleChunkError("ChunkLoadError")).toBe(false);
});
