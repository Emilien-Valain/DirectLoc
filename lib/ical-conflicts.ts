import { blockedDates } from "@/lib/holds";

/**
 * Écho Airbnb (2026-12-13, Appart Alma). Airbnb importe notre export et republie ce qu'il
 * importe en « Airbnb (Not available) » : une réservation directe nous revient en bloc Airbnb
 * sur les mêmes dates. Ce n'est pas une double réservation. Mais ce libellé couvre aussi les
 * dates que l'hôtelier bloque lui-même sur Airbnb, parfois pour de vrais voyageurs : on
 * n'ignore donc un tel bloc que s'il est entièrement couvert par nos propres raisons de fermer
 * (réservations, blocages manuels, blocs des autres canaux). Une vraie résa Airbnb (« Reserved »)
 * n'est jamais ignorée.
 */
export const AIRBNB_NOT_AVAILABLE = "Airbnb (Not available)";

type Candidate = {
  blockId: string;
  roomId: string;
  tenantId: string;
  start: Date;
  end: Date;
  summary: string | null;
  sourceId: string;
};

/** Le bloc n'est que notre propre export renvoyé par Airbnb : ses dates à venir sont toutes tenues chez nous sans Airbnb. */
async function isAirbnbEcho(c: Candidate): Promise<boolean> {
  if (c.summary !== AIRBNB_NOT_AVAILABLE) return false;
  // Jour UTC le plus proche : un DTSTART date-only est importé à minuit heure du serveur,
  // qui n'est pas forcément UTC (dev en CET) ; les réservations, elles, sont à minuit UTC.
  const nearestDay = (d: Date) => {
    const x = new Date(new Date(d).getTime() + 12 * 3_600_000);
    x.setUTCHours(0, 0, 0, 0);
    return x;
  };
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const start = new Date(Math.max(nearestDay(c.start).getTime(), today.getTime()));
  const end = nearestDay(c.end);
  const held = await blockedDates(c.roomId, c.tenantId, { start, end }, undefined, undefined, {
    exceptAirbnb: true,
    exceptSourceId: c.sourceId,
  });
  for (const d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
    if (!held.has(d.toISOString().slice(0, 10))) return false;
  }
  return true;
}

/** Retire les conflits dont le bloc n'est que l'écho Airbnb de nos propres fermetures. */
export async function withoutAirbnbEchoes<T extends Candidate>(rows: T[]): Promise<T[]> {
  const echo = new Map<string, Promise<boolean>>();
  for (const r of rows) if (!echo.has(r.blockId)) echo.set(r.blockId, isAirbnbEcho(r));
  const keep = await Promise.all(rows.map(async (r) => !(await echo.get(r.blockId))));
  return rows.filter((_, i) => keep[i]);
}
