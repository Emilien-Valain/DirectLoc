import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PublicLayout from "@/components/public/PublicLayout";
import { isPreviewSlug } from "@/lib/demo";
import { requireTenant } from "@/lib/tenant-context";

export const metadata: Metadata = { title: "Supprimer cette démo", robots: { index: false, follow: false } };

export default async function SupprimerDemoPage() {
  if (!isPreviewSlug((await requireTenant()).slug)) notFound();
  return (
    <PublicLayout>
      <section className="s-page">
        <div className="s-preview-end">
          <h1 className="s-h1">Supprimer cette démo ?</h1>
          <p>Le site, les textes et les photos seront effacés tout de suite. Le lien ne fonctionnera plus pour personne.</p>
          <form method="post" action="/supprimer-demo/confirmer">
            <button type="submit" className="s-btn">Supprimer définitivement</button>
          </form>
          <p><Link href="/">Revenir à la démo</Link></p>
        </div>
      </section>
    </PublicLayout>
  );
}
