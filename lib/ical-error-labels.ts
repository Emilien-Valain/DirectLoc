/** Libellé français d'une catégorie d'échec de synchro iCal (`ical_sources.last_error`). */
export const ICAL_ERROR_LABELS: Record<string, string> = {
  timeout: "La plateforme ne répond pas (délai dépassé).",
  http_error: "La plateforme refuse le lien (erreur HTTP) : il a peut-être été régénéré.",
  not_ical: "Le lien ne renvoie pas un calendrier iCal (page web ou page d'erreur).",
  too_large: "Le calendrier est trop volumineux.",
  blocked_url: "Adresse refusée (réseau interne ou redirection non autorisée).",
  network: "Plateforme injoignable (erreur réseau).",
  empty_suspect: "Calendrier soudain vide : dates gardées par précaution, vérifiez l'annonce.",
  other: "Erreur inattendue pendant la synchronisation.",
};

export function icalErrorLabel(category: string | null): string {
  return ICAL_ERROR_LABELS[category ?? ""] ?? ICAL_ERROR_LABELS.other;
}
