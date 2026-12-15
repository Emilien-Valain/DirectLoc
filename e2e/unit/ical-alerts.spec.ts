import { test, expect } from "@playwright/test";
import { ALERT_COOLDOWN_MS, BROKEN_AFTER_MS, brokenSince, sourcesToAlert, type AlertCandidate } from "../../lib/ical-alerts";

/**
 * Email « synchro iCal en panne » (lib/ical-alerts) : seuil de 2 h depuis le dernier succès,
 * un email par établissement, au plus un par heure. Horloge fixe, aucune base.
 */

const NOW = new Date("2027-01-15T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000;

let n = 0;
const src = (over: Partial<AlertCandidate> = {}): AlertCandidate => ({
  id: `s${++n}`,
  tenantId: "A",
  active: true,
  failureCount: 3,
  lastSyncAt: ago(BROKEN_AFTER_MS + MIN),
  createdAt: ago(30 * 24 * 60 * MIN),
  alertedAt: null,
  ...over,
});
const due = (sources: AlertCandidate[]) => Object.fromEntries(sourcesToAlert(sources, NOW));

test("seuil de 2 h : 1h59 de panne → rien ; 2h01 → alerte ; pile 2 h → rien", () => {
  const short = src({ lastSyncAt: ago(BROKEN_AFTER_MS - MIN) });
  const exact = src({ lastSyncAt: ago(BROKEN_AFTER_MS) });
  const long = src({ lastSyncAt: ago(BROKEN_AFTER_MS + MIN) });
  expect(due([short, exact])).toEqual({});
  expect(due([short, exact, long])).toEqual({ A: [long.id] });
});

test("panne Airbnb de 17 min sur 11 sources (14/12/2026) : aucun email", () => {
  const sources = Array.from({ length: 11 }, () => src({ lastSyncAt: ago(17 * MIN), failureCount: 4 }));
  expect(due(sources)).toEqual({});
});

test("11 sources en panne depuis 3 h : un seul groupe (un email) pour l'établissement", () => {
  const sources = Array.from({ length: 11 }, () => src({ lastSyncAt: ago(3 * 60 * MIN) }));
  const out = due(sources);
  expect(Object.keys(out)).toEqual(["A"]);
  expect(out.A).toHaveLength(11);
});

test("deux établissements : un groupe chacun, jamais les sources de l'autre", () => {
  const a = src({ tenantId: "A" });
  const b = src({ tenantId: "B" });
  expect(due([a, b])).toEqual({ A: [a.id], B: [b.id] });
});

test("déjà alertée : pas de second email pour la même panne", () => {
  expect(due([src({ alertedAt: ago(5 * 60 * MIN) })])).toEqual({});
});

test("au plus un email par heure : une source qui passe le seuil 20 min après attend, puis part seule", () => {
  const alerted = src({ alertedAt: ago(20 * MIN) });
  const late = src();
  expect(due([alerted, late])).toEqual({});
  // 61 min après le premier email : elle part.
  const later = src({ alertedAt: ago(ALERT_COOLDOWN_MS + MIN) });
  expect(due([later, late])).toEqual({ A: [late.id] });
  // Le délai d'un établissement ne bloque pas les autres.
  const other = src({ tenantId: "B" });
  expect(due([alerted, other])).toEqual({ B: [other.id] });
});

test("sources en attente pendant le délai : regroupées dans l'email suivant", () => {
  const alerted = src({ alertedAt: ago(ALERT_COOLDOWN_MS + MIN) });
  const w1 = src({ lastSyncAt: ago(BROKEN_AFTER_MS + 50 * MIN) });
  const w2 = src({ lastSyncAt: ago(BROKEN_AFTER_MS + 10 * MIN) });
  expect(due([alerted, w1, w2])).toEqual({ A: [w1.id, w2.id] });
});

test("jamais synchronisée (lien faux dès l'ajout) : comptée depuis la création", () => {
  const fresh = src({ lastSyncAt: null, createdAt: ago(30 * MIN) });
  const old = src({ lastSyncAt: null, createdAt: ago(BROKEN_AFTER_MS + MIN) });
  expect(brokenSince(fresh)).toEqual(fresh.createdAt);
  expect(due([fresh, old])).toEqual({ A: [old.id] });
  // Ni succès ni date de création : on ne sait pas, on n'alerte pas.
  expect(due([src({ lastSyncAt: null, createdAt: null })])).toEqual({});
});

test("source désactivée ou sans échec en cours : jamais d'alerte, même vieille", () => {
  const off = src({ active: false });
  const ok = src({ failureCount: 0, lastSyncAt: ago(10 * 60 * MIN) });
  expect(due([off, ok])).toEqual({});
});

test("réactivée (alerted_at et compteur remis à zéro) puis en échec : alerte au prochain passage", () => {
  // État après toggleIcalSource(active=true) puis un échec du cron : dernier succès vieux de plusieurs jours.
  const revived = src({ failureCount: 1, alertedAt: null, lastSyncAt: ago(3 * 24 * 60 * MIN) });
  expect(due([revived])).toEqual({ A: [revived.id] });
});
