/**
 * Origine de l'admin d'un établissement, pour les liens des emails envoyés à l'hôte : son domaine
 * (l'admin y est servi), sinon l'URL de l'app. Vide si aucune n'est connue : pas de lien.
 */
export function adminOrigin(domain: string | null | undefined): string {
  return domain ? `https://${domain}` : (process.env.BETTER_AUTH_URL ?? "");
}
