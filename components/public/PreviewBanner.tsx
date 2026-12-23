import { getRoomsPublic } from "@/lib/queries/public";
import { planFor } from "@/lib/plan";
import type { Tenant } from "@/lib/tenant-context";

/** Bandeau permanent d'une démo de prospect : ce n'est pas le site officiel, et comment la supprimer. */
export default async function PreviewBanner({ tenant }: { tenant: Tenant }) {
  const units = (await getRoomsPublic(tenant.id)).length;
  const plan = planFor(units);
  const until = tenant.demoExpiresAt?.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });
  return (
    <aside className="s-demo s-preview" data-testid="preview-banner" aria-label="Démonstration">
      <p>
        <strong>Démonstration DirectLoc, pas le site officiel.</strong> Non référencée sur internet, accessible uniquement
        avec ce lien{until ? `, supprimée le ${until}` : ""}.
      </p>
      <p>
        Formule {plan.name} pour {units} logement{units > 1 ? "s" : ""} : {plan.monthly} € / mois, installation comprise.
      </p>
      {/* <a> : pas de prefetch, chaque clic ouvre une session */}
      <p className="s-preview-links">
        <a href="/essayer">Essayer l&apos;administration</a>
        <a href="/supprimer-demo">Supprimer cette démo</a>
      </p>
    </aside>
  );
}
