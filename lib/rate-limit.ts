/**
 * Rate limiter in-memory simple pour le middleware Next.js.
 * Chaque règle a sa propre fenêtre (sliding window par IP).
 * Suffisant pour un déploiement single-instance (Coolify).
 */

type Entry = {
  count: number;
  resetAt: number;
};

const stores = new Map<string, Map<string, Entry>>();

// Nettoyage périodique des entrées expirées (toutes les 60 s)
setInterval(() => {
  const now = Date.now();
  for (const store of stores.values()) {
    for (const [key, entry] of store) {
      if (entry.resetAt <= now) store.delete(key);
    }
  }
}, 60_000);

export type RateLimitRule = {
  /** Identifiant unique de la règle */
  name: string;
  /** Nombre max de requêtes dans la fenêtre */
  limit: number;
  /** Fenêtre en secondes */
  windowSec: number;
};

/**
 * Vérifie si l'IP a dépassé la limite pour cette règle.
 * Retourne { limited: false } si ok, { limited: true, retryAfter } si bloqué.
 */
export function checkRateLimit(
  rule: RateLimitRule,
  ip: string,
): { limited: false } | { limited: true; retryAfter: number } {
  if (!stores.has(rule.name)) {
    stores.set(rule.name, new Map());
  }
  const store = stores.get(rule.name)!;
  const now = Date.now();

  const entry = store.get(ip);

  if (!entry || entry.resetAt <= now) {
    store.set(ip, { count: 1, resetAt: now + rule.windowSec * 1000 });
    return { limited: false };
  }

  entry.count++;

  if (entry.count > rule.limit) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    return { limited: true, retryAfter };
  }

  return { limited: false };
}

/**
 * Clé de limitation pour une IP : IPv4 inchangée, IPv4-mappée (`::ffff:1.2.3.4`) ramenée
 * à l'IPv4, IPv6 réduite à son préfixe /64 (un bot en change dans tout son /64).
 */
export function ipRateKey(raw: string): string {
  const ip = raw.trim().toLowerCase().split("%")[0];
  if (!ip.includes(":")) return ip;
  const mapped = ip.match(/^(?:0*:)*:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return mapped[1];
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  if (groups.length !== 8) return ip;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** IP du client d'après les en-têtes du reverse proxy, normalisée pour checkRateLimit. */
export function clientRateKey(headers: { get(name: string): string | null }): string {
  const raw = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
  return ipRateKey(raw);
}
