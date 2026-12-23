/**
 * Nettoyage et tri des erreurs avant l'error tracking PostHog (logique pure, partagée navigateur/serveur).
 *
 * Rien de personnel ne part : emails masqués, querystrings et fragments retirés des URLs (jeton
 * iCal `?t=…`, `session_id` Stripe…), longueurs plafonnées.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// URL (http(s), webpack, file…) suivie d'une query ou d'un fragment : on garde l'URL nue.
const URL_QUERY = /\b((?:https?|webpack|file|blob):\/\/[^\s?#"'`<>()]*)[?#][^\s"'`<>()]*/gi;

export const MAX_MESSAGE = 1000;
export const MAX_STACK = 8000;

export function scrubText(text: string, max: number): string {
  const clean = text.replace(EMAIL, "[email]").replace(URL_QUERY, "$1");
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** Chemin de page sans query ni fragment, plafonné. */
export function scrubPath(path: string): string {
  return scrubText(path.split(/[?#]/)[0] || "/", 300);
}

/** Copie nettoyée d'une erreur (le nom et la stack sont gardés, la cause non). */
export function scrubError(err: unknown): Error {
  const source = err instanceof Error ? err : new Error(typeof err === "string" ? err : safeString(err));
  const clean = new Error(scrubText(source.message || source.name || "Erreur", MAX_MESSAGE));
  clean.name = source.name || "Error";
  if (source.stack) clean.stack = scrubText(source.stack, MAX_STACK);
  return clean;
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Bruit navigateur sans intérêt : extensions, scripts tiers (Stripe, Google…) et erreurs
 * sans détail (« Script error. » d'un script d'un autre domaine), boucle ResizeObserver.
 * `filename` : fichier d'où vient l'erreur, s'il est connu ; `origin` : celui de la page.
 */
export function isNoise(e: { message?: string; filename?: string; origin?: string }): boolean {
  const message = e.message ?? "";
  if (!message.trim() || /^Script error\.?$/i.test(message.trim())) return true;
  if (/ResizeObserver loop/i.test(message)) return true;
  // Réseau coupé côté visiteur (fetch rejeté) : Firefox, Chrome, Safari. Pas un bug de l'app.
  if (/^(NetworkError when attempting to fetch resource\.?|Failed to fetch|Load failed)$/i.test(message.trim())) return true;
  if (e.filename && e.origin) {
    if (/^(chrome|moz|safari(-web)?)-extension:\/\//i.test(e.filename)) return true;
    try {
      if (new URL(e.filename).origin !== e.origin) return true;
    } catch {
      // filename non URL (« <anonymous> ») : gardé
    }
  }
  return false;
}

/**
 * Requête malformée rejetée par Next avant notre code (scanners qui postent une fausse server action
 * sur /wp-config.php, /RSC/x.txt…) : faute du client, pas un bug. Les vrais envois de fichiers passent
 * par des routes /api, pas par des server actions limitées à 1 Mo.
 * Idem pour les en-têtes RSC forgés (POST sur /, /api, /api/trpc… avec un `Next-Router-State-Tree`
 * illisible ou un `RSC: 1` sur une route qui répond du texte) : Next les rejette lui-même.
 */
export function isMalformedRequestError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return (
    /^Body exceeded .* limit/.test(message) ||
    /^Failed to parse body as FormData/.test(message) ||
    /^The router state header was sent but could not be parsed/.test(message) ||
    /^Invariant: Expected RSC response, got text\/plain/.test(message)
  );
}

/** Chunk JS introuvable : l'onglet a été ouvert avant un déploiement. */
export function isStaleChunkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === "ChunkLoadError" || /Failed to load chunk|Loading chunk \S+ failed/i.test(err.message);
}

export const ERROR_SURFACES = ["tenant_site", "vitrine", "admin"] as const;
export type ErrorSurface = (typeof ERROR_SURFACES)[number];
