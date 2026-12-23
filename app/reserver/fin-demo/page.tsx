import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PublicLayout from "@/components/public/PublicLayout";
import { isPreviewSlug } from "@/lib/demo";
import { requireTenant } from "@/lib/tenant-context";

export const metadata: Metadata = { title: "Fin de la démonstration", robots: { index: false, follow: false } };

/** Fin du parcours voyageur d'une démo de prospect, à la place de la page de paiement. */
export default async function FinDemoPage() {
  if (!isPreviewSlug((await requireTenant()).slug)) notFound();
  return (
    <PublicLayout>
      <section className="s-page">
        <div className="s-preview-end">
          <h1 className="s-h1">C&apos;est ici que votre voyageur paie.</h1>
          <p>
            Sur votre vrai site, il passe au paiement par carte et l&apos;argent arrive directement sur votre compte.
            La démonstration s&apos;arrête avant : rien n&apos;a été réservé, payé ni conservé.
          </p>
          <p>
            <a className="s-btn" href="/essayer">Voir le planning côté hébergeur</a>
          </p>
        </div>
      </section>
    </PublicLayout>
  );
}
