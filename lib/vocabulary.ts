/**
 * Vocabulaire de l'hébergement : le lieu (« la maison », « la résidence »…) et
 * l'unité réservable (« chambres », « logements »…). Choisi par l'hôte dans
 * Paramètres (config.placeWord / config.unitWord) ; listes fermées pour que les
 * accords (genre, nombre, article) soient justes. Pur et sérialisable : utilisable
 * côté serveur, client et dans les emails.
 */

export const PLACE_WORDS = ["maison", "residence", "domaine", "gite", "hotel"] as const;
export const UNIT_WORDS = ["chambres", "logements", "gites", "studios-appartements", "appartements"] as const;
export type PlaceWord = (typeof PLACE_WORDS)[number];
export type UnitWord = (typeof UNIT_WORDS)[number];

export type Place = {
  /** « la maison », « le domaine », « l'hôtel » */
  the: string;
  /** « de la maison », « du domaine », « de l'hôtel » */
  of: string;
};

export type Unit = {
  /** Singulier : « chambre », « logement » (studios et appartements → logement). */
  one: string;
  /** Pluriel : « chambres », « studios et appartements ». */
  many: string;
  fem: boolean;
};

export const PLACES: Record<PlaceWord, Place & { label: string }> = {
  maison: { label: "La maison", the: "la maison", of: "de la maison" },
  residence: { label: "La résidence", the: "la résidence", of: "de la résidence" },
  domaine: { label: "Le domaine", the: "le domaine", of: "du domaine" },
  gite: { label: "Le gîte", the: "le gîte", of: "du gîte" },
  hotel: { label: "L'hôtel", the: "l'hôtel", of: "de l'hôtel" },
};

export const UNITS: Record<UnitWord, Unit & { label: string }> = {
  chambres: { label: "Chambres", one: "chambre", many: "chambres", fem: true },
  logements: { label: "Logements", one: "logement", many: "logements", fem: false },
  gites: { label: "Gîtes", one: "gîte", many: "gîtes", fem: false },
  "studios-appartements": { label: "Studios et appartements", one: "logement", many: "studios et appartements", fem: false },
  appartements: { label: "Appartements", one: "appartement", many: "appartements", fem: false },
};

/** Devinette quand l'hôte n'a rien choisi : d'après les noms des unités. */
export function guessUnitWord(roomNames: string[]): UnitWord {
  const named = roomNames.map((n) => n.toLowerCase());
  if (!named.length) return "chambres";
  if (named.every((n) => /\b(studio|appt|appartement|t[1-6])\b/.test(n))) return "logements";
  if (named.every((n) => /\bg[iî]te\b/.test(n))) return "gites";
  return "chambres";
}

export type Vocabulary = { place: Place; unit: Unit };

type VocabConfig = { placeWord?: string; unitWord?: string };

export function placeWordOf(config: VocabConfig): PlaceWord {
  return (PLACE_WORDS as readonly string[]).includes(config.placeWord ?? "") ? (config.placeWord as PlaceWord) : "maison";
}

export function unitWordOf(config: VocabConfig, roomNames: string[]): UnitWord {
  return (UNIT_WORDS as readonly string[]).includes(config.unitWord ?? "")
    ? (config.unitWord as UnitWord) : guessUnitWord(roomNames);
}

export function vocabulary(config: unknown, roomNames: string[] = []): Vocabulary {
  const c = (config ?? {}) as VocabConfig;
  const p = PLACES[placeWordOf(c)];
  const u = UNITS[unitWordOf(c, roomNames)];
  return { place: { the: p.the, of: p.of }, unit: { one: u.one, many: u.many, fem: u.fem } };
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Mot de l'unité accordé au nombre : « chambre » / « chambres ». */
export const unitWord = (u: Unit, n: number) => (n > 1 ? u.many : u.one);

/** « 1 chambre », « 3 studios et appartements ». */
export const units = (u: Unit, n: number) => `${n} ${unitWord(u, n)}`;

/** Accord en genre d'un adjectif ou déterminant : g(u, "un", "une"). */
export const g = (u: Unit, masc: string, fem: string) => (u.fem ? fem : masc);

const VOWEL = /^[aeiouyàâéèêëîïôöûüh]/i;

/** « les chambres » / « la chambre » / « l'appartement » (article défini accordé et élidé). */
export function theUnit(u: Unit, n: number) {
  if (n > 1) return `les ${u.many}`;
  return VOWEL.test(u.one) ? `l'${u.one}` : `${g(u, "le", "la")} ${u.one}`;
}

/** « cette chambre » / « ce logement » / « cet appartement ». */
export function thisUnit(u: Unit) {
  if (u.fem) return `cette ${u.one}`;
  return VOWEL.test(u.one) ? `cet ${u.one}` : `ce ${u.one}`;
}

/** Unité par défaut, quand l'appelant n'a pas le vocabulaire de l'hôte. */
export const DEFAULT_UNIT: Unit = { one: "chambre", many: "chambres", fem: true };
