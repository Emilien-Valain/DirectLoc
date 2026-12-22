import { test, expect } from "@playwright/test";
import { icalErrorCategory } from "../../lib/ical-sync";
import { ICAL_ERROR_LABELS, icalErrorLabel } from "../../lib/ical-error-labels";

/** Catégories d'échec de synchro iCal (stockées dans `ical_sources.last_error`) et leurs libellés. */

test("chaque erreur de synchro a sa catégorie, jamais le message brut", () => {
  const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
  const cases: [unknown, string][] = [
    [abort, "timeout"],
    [Object.assign(new Error("x"), { name: "TimeoutError" }), "timeout"],
    [new Error("HTTP 404"), "http_error"],
    [new Error("Réponse sans calendrier iCal (BEGIN:VCALENDAR absent)"), "not_ical"],
    [new Error("Calendrier trop gros"), "too_large"],
    [new Error("Calendrier vide suspect"), "empty_suspect"],
    [new Error("Hôte iCal interne refusé : 10.0.0.1"), "blocked_url"],
    [new Error("Trop de redirections"), "blocked_url"],
    [new TypeError("fetch failed"), "network"],
    [Object.assign(new Error("getaddrinfo EAI_AGAIN ical.booking.com"), { code: "EAI_AGAIN" }), "network"],
    [Object.assign(new Error("getaddrinfo ENOTFOUND x.example"), { code: "ENOTFOUND" }), "network"],
    [Object.assign(new Error("boom"), { code: "EWHATEVER" }), "other"],
    [new Error("https://secret.example/feed.ics boom"), "other"],
    ["pas une erreur", "other"],
    [null, "other"],
  ];
  for (const [err, cat] of cases) expect(icalErrorCategory(err), String(err)).toBe(cat);
});

test("libellé français pour chaque catégorie, repli « other » si inconnue ou absente", () => {
  for (const cat of ["timeout", "http_error", "not_ical", "too_large", "blocked_url", "network", "empty_suspect", "other"])
    expect(ICAL_ERROR_LABELS[cat], cat).toBeTruthy();
  expect(icalErrorLabel("inconnue")).toBe(ICAL_ERROR_LABELS.other);
  expect(icalErrorLabel(null)).toBe(ICAL_ERROR_LABELS.other);
  expect(icalErrorLabel("empty_suspect")).toMatch(/vide/);
});
