/** Formats des emails voyageur (montants, dates de séjour). Dates à minuit UTC (ADR-0005). Pur. */
import { todayStart } from "@/lib/date-windows";

const DAY = 86_400_000;

/** « 345.00 » ou 345 → « 345,00 € ». */
export function euros(amount: string | number): string {
  const n = typeof amount === "number" ? amount : parseFloat(amount);
  return `${n.toFixed(2).replace(".", ",")} €`;
}

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("fr-FR", { ...o, timeZone: "UTC" });

/** « vendredi 14 mai 2027 ». */
export const fullDate = (d: Date) => fmt(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** « 14 mai ». */
export const dayMonth = (d: Date) => fmt(d, { day: "numeric", month: "long" });

/** « du 14 au 17 mai 2027 », « du 30 avril au 3 mai 2027 », « du 30 décembre 2026 au 2 janvier 2027 ». */
export function stayRange(from: Date, to: Date): string {
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();
  const start = sameMonth ? fmt(from, { day: "numeric" }) : sameYear ? dayMonth(from) : fmt(from, { day: "numeric", month: "long", year: "numeric" });
  return `du ${start} au ${fmt(to, { day: "numeric", month: "long", year: "numeric" })}`;
}

/**
 * Jour d'arrivée du titre (« À vendredi, Claire. ») : le jour seul si l'arrivée est dans 7 jours
 * ou moins, sinon jour et date (« vendredi 14 mai ») pour lever l'ambiguïté d'une réservation lointaine.
 */
export function arrivalDay(checkIn: Date, now: Date = new Date()): string {
  const days = Math.round((checkIn.getTime() - todayStart(now).getTime()) / DAY);
  return days >= 0 && days <= 7 ? fmt(checkIn, { weekday: "long" }) : fmt(checkIn, { weekday: "long", day: "numeric", month: "long" });
}

export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** « demain », « dans 7 jours ». */
export const inDays = (n: number) => (n <= 1 ? "demain" : `dans ${n} jours`);

/** « 14 mai 2027 » (emails envoyés à l'hôte). */
export const longDate = (d: Date) => fmt(d, { day: "numeric", month: "long", year: "numeric" });
