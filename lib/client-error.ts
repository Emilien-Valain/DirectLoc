import { isNoise, isStaleChunkError, scrubPath } from "@/lib/error-scrub";

/**
 * Envoi des erreurs JavaScript du navigateur vers /api/client-error (même domaine que la page :
 * aucun script tiers, aucun cookie). Au plus 5 envois par page, jamais deux fois le même message.
 */

const MAX_PER_PAGE = 5;
let sent = 0;
const seen = new Set<string>();

export type ClientErrorKind = "error" | "unhandledrejection" | "boundary";

export function reportClientError(error: unknown, kind: ClientErrorKind, filename?: string): void {
  try {
    const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : String(error));
    const message = err.message || err.name || "Erreur";
    if (isNoise({ message, filename, origin: window.location.origin })) return;
    if (sent >= MAX_PER_PAGE || seen.has(message)) return;
    seen.add(message);
    sent++;
    const digest = (err as Error & { digest?: string }).digest;
    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        kind,
        name: err.name,
        message: message.slice(0, 1000),
        stack: err.stack?.slice(0, 8000),
        filename,
        path: scrubPath(window.location.pathname),
        ...(digest ? { digest } : {}),
      }),
    }).catch(() => {});
  } catch {
    // Le rapport d'erreur ne doit jamais casser la page.
  }
}

/**
 * Chunk introuvable après un déploiement : recharge la page une fois (garde en sessionStorage,
 * pas de boucle). Renvoie true si le rechargement est lancé ; sinon l'erreur doit être signalée.
 */
export function reloadOnStaleChunk(error: unknown): boolean {
  try {
    if (!isStaleChunkError(error)) return false;
    const key = "directloc:chunk-reload";
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/** Écoute les erreurs non attrapées de la page ; renvoie de quoi se désabonner. */
export function installErrorBeacon(): () => void {
  const onError = (e: ErrorEvent) => reportClientError(e.error ?? e.message, "error", e.filename || undefined);
  const onRejection = (e: PromiseRejectionEvent) => reportClientError(e.reason, "unhandledrejection");
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
