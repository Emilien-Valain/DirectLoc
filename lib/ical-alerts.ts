/**
 * Quand prévenir l'admin qu'une source iCal est en panne (logique pure, sans base ni horloge).
 *
 * - Une source est en panne quand elle échoue et que son dernier succès (ou sa création, si elle
 *   n'a jamais réussi) date de plus de `BROKEN_AFTER_MS` : une coupure courte d'Airbnb/Booking
 *   (quelques minutes, fréquente) ne réveille personne.
 * - Un seul email par panne (`alerted_at`, remis à null au succès suivant ou à la réactivation).
 * - Les sources d'un même établissement partent ensemble, au plus un email par `ALERT_COOLDOWN_MS` :
 *   celles qui passent le seuil entre-temps attendent le suivant.
 *   shortcut: le délai se lit sur les `alerted_at` encore posés ; une source rétablie entre-temps ne compte plus.
 */

export const BROKEN_AFTER_MS = 2 * 60 * 60 * 1000;
export const ALERT_COOLDOWN_MS = 60 * 60 * 1000;

export type AlertCandidate = {
  id: string;
  tenantId: string;
  active: boolean;
  failureCount: number;
  lastSyncAt: Date | null;
  createdAt: Date | null;
  alertedAt: Date | null;
};

/** Début de la panne : dernier succès, sinon création de la source. */
export function brokenSince(s: Pick<AlertCandidate, "lastSyncAt" | "createdAt">): Date | null {
  return s.lastSyncAt ?? s.createdAt;
}

/** Sources à signaler maintenant, groupées par tenant (un email par tenant). */
export function sourcesToAlert(sources: AlertCandidate[], now: Date): Map<string, string[]> {
  const lastAlert = new Map<string, number>();
  for (const s of sources) {
    if (s.alertedAt) lastAlert.set(s.tenantId, Math.max(lastAlert.get(s.tenantId) ?? 0, s.alertedAt.getTime()));
  }

  const due = new Map<string, string[]>();
  for (const s of sources) {
    if (!s.active || s.failureCount === 0 || s.alertedAt) continue;
    const since = brokenSince(s);
    if (!since || now.getTime() - since.getTime() <= BROKEN_AFTER_MS) continue;
    const last = lastAlert.get(s.tenantId);
    if (last !== undefined && now.getTime() - last < ALERT_COOLDOWN_MS) continue;
    due.set(s.tenantId, [...(due.get(s.tenantId) ?? []), s.id]);
  }
  return due;
}
