import { cap, vocabulary, type Vocabulary } from "@/lib/vocabulary";
import { getRoomsPublic } from "@/lib/queries/public";
import Link from "next/link";
import { requireTenant } from "@/lib/tenant-context";
import type { Tenant, TenantConfig } from "@/lib/tenant-context";
import SiteMenu from "@/components/public/SiteMenu";
import { CarnetHeader } from "@/components/public/templates/Carnet";
import { GuideHeader } from "@/components/public/templates/Guide";
import { DefilantFooterTicker, DefilantHeader } from "@/components/public/templates/Defilant";
import { PostaleHeader } from "@/components/public/templates/Postale";
import Analytics from "@/components/Analytics";
import { isDemoSlug, isPreviewSlug } from "@/lib/demo";
import PreviewBanner from "@/components/public/PreviewBanner";
import { LEGAL_DOC_KINDS, LEGAL_PAGES } from "@/lib/legal-documents";
import { initials } from "@/lib/place";
import { PUY_DU_FOU_PATH, stayCopy } from "@/lib/stay-copy";
import { siteTemplate } from "@/lib/site-templates";
import "@/components/public/site.css";
import "@/components/public/templates/plaque.css";
import "@/components/public/templates/linge.css";
import "@/components/public/templates/affiche.css";
import "@/components/public/templates/standard.css";
import "@/components/public/templates/carnet.css";
import "@/components/public/templates/guide.css";
import "@/components/public/templates/defilant.css";
import "@/components/public/templates/postale.css";

/**
 * Coque commune des sites publics. Le balisage est le même pour tous les
 * templates ; chaque univers vit dans sa feuille CSS, scopée par
 * `[data-tpl]`. Clés stockées en base → univers :
 *   "classic"  → plaque   (La Plaque émaillée)
 *   "boutique" → linge    (Le Linge de maison)
 *   "affiche"  → affiche  (L'Affiche touristique)
 *   "standard" → standard (Classique)
 *   "carnet"   → carnet   (Le Carnet) — accueil et en-tête propres (templates/Carnet.tsx)
 *   "guide"    → guide    (Le Guide du parc) — accueil et en-tête propres (templates/Guide.tsx)
 *   "defilant" → defilant (Le Défilant) — accueil, en-tête et bandeau de pied propres (templates/Defilant.tsx)
 *   "postale"  → postale  (La Carte postale) — accueil et en-tête propres (templates/Postale.tsx)
 */


/** Le bloc « Nous trouver » n'existe que si l'hôte a renseigné de quoi le remplir. */
export function hasLocation(config: TenantConfig) {
  return Boolean(
    config.address ||
      config.phone ||
      config.email ||
      (config.latitude != null && config.longitude != null) ||
      config.googleMapsUrl,
  );
}

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const tenant = await requireTenant();
  const config = (tenant.config ?? {}) as TenantConfig;
  const vocab = vocabulary(config, (await getRoomsPublic(tenant.id)).map((r) => r.name));
  return (
    <SiteShell tenant={tenant} config={config} vocab={vocab} demo={isDemoSlug(tenant.slug)}>
      {children}
    </SiteShell>
  );
}

function SiteShell({
  tenant,
  config,
  vocab,
  demo,
  children,
}: {
  tenant: Tenant;
  config: TenantConfig;
  vocab: Vocabulary;
  demo: boolean;
  children: React.ReactNode;
}) {
  const world = siteTemplate(config);
  const showLocation = hasLocation(config);
  const preview = isPreviewSlug(tenant.slug);
  // Appart Alma : page « Dormir près du Puy du Fou » dans le menu et le pied de page.
  const guide = stayCopy(tenant, []).alma ? { href: PUY_DU_FOU_PATH, label: "Puy du Fou" } : undefined;
  const vars = {
    "--color-primary": config.primaryColor ?? world.primary,
    "--color-secondary": config.secondaryColor ?? world.secondary,
  } as React.CSSProperties;

  return (
    <div className="site" data-tpl={world.tpl} style={vars}>
      {preview && <PreviewBanner tenant={tenant} />}
      {demo && !preview && (
        <p className="s-demo" data-testid="demo-banner">
          Site de démonstration · {/* <a> : pas de prefetch, chaque clic ouvre une session */}
          <a href="/essayer">Voir l&apos;admin</a>
        </p>
      )}
      {world.tpl === "carnet" ? (
        <CarnetHeader name={tenant.name} config={config} showLocation={showLocation} vocab={vocab} extra={guide} />
      ) : world.tpl === "guide" ? (
        <GuideHeader name={tenant.name} config={config} showLocation={showLocation} vocab={vocab} />
      ) : world.tpl === "defilant" ? (
        <DefilantHeader name={tenant.name} config={config} showLocation={showLocation} vocab={vocab} />
      ) : world.tpl === "postale" ? (
        <PostaleHeader name={tenant.name} config={config} showLocation={showLocation} vocab={vocab} />
      ) : (
        <header className="s-header">
          <Link href="/" className="s-brand">
            {config.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={config.logoUrl} alt="" height={44} className="s-brand-logo" />
            ) : (
              <span className="s-mark" aria-hidden="true">
                {initials(tenant.name)}
              </span>
            )}
            <span className="s-brand-name">{tenant.name}</span>
          </Link>
          <nav className="s-nav" aria-label="Navigation principale">
            <Link href="/chambres" className="s-nav-link">
              {cap(vocab.unit.many)}
            </Link>
            {showLocation && (
              <Link href="/#nous-trouver" className="s-nav-link">
                Nous trouver
              </Link>
            )}
            <Link href="/#dates" className="s-nav-link s-nav-cta">
              Réserver
            </Link>
          </nav>
          <SiteMenu showLocation={showLocation} vocab={vocab} />
        </header>
      )}

      <main className="s-main">{children}</main>
      {world.tpl === "defilant" && <DefilantFooterTicker config={config} />}

      <footer className="s-footer">
        <div className="s-footer-inner">
          <div>
            <p className="s-footer-name">{tenant.name}</p>
            {config.address && <p className="s-footer-line">{config.address}</p>}
            {config.footerTagline && <p className="s-footer-line">{config.footerTagline}</p>}
          </div>
          <div className="s-footer-contact">
            {config.phone && <a href={`tel:${config.phone}`}>{config.phone}</a>}
            {config.email && <a href={`mailto:${config.email}`}>{config.email}</a>}
          </div>
        </div>
        <nav className="s-footer-legal" aria-label="Informations légales" data-testid="footer-legal">
          <ul>
            {guide && (
              <li>
                <Link href={guide.href}>Dormir près du Puy du Fou</Link>
              </li>
            )}
            {LEGAL_DOC_KINDS.map((k) => (
              <li key={k}>
                <Link href={LEGAL_PAGES[k].path}>{LEGAL_PAGES[k].title}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="s-credit">
          © {new Date().getFullYear()} {tenant.name} · Réservation directe par{" "}
          <a href="https://directloc.app" target="_blank" rel="noopener noreferrer">
            DirectLoc
          </a>
        </p>
      </footer>
      {/* Démo de prospect : ni mesure d'audience ni bandeau de consentement. */}
      {!preview && <Analytics apiKey={process.env.POSTHOG_KEY} surface="tenant_site" tenantId={tenant.id} />}
    </div>
  );
}
