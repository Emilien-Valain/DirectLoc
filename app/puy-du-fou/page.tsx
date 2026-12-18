import { notFound } from "next/navigation";
import Link from "next/link";
import PublicLayout from "@/components/public/PublicLayout";
import Search from "@/components/public/Search";
import { Breadcrumb, sortedPhotos } from "@/components/public/Site";
import { requireTenant } from "@/lib/tenant-context";
import { getRoomsPublic } from "@/lib/queries/public";
import { getMinPricesPerNight } from "@/lib/pricing";
import { almaBeds, PUY_DU_FOU_PATH, stayCopy, unitName } from "@/lib/stay-copy";
import { tenantMetadata } from "@/lib/seo";

// Page éditoriale propre à Appart Alma : « dormir près du Puy du Fou » (hébergement
// proche puy du fou, 880 recherches/mois). Faits vérifiés le 19/12/2026 : trajet
// (OSRM, ~10 km), parkings (Google Maps), dates 2027 (puydufou.com), règles de l'hôte.
// Les autres hébergeurs reçoivent une 404.
const CHECKED = "19 décembre 2026";

export async function generateMetadata() {
  const tenant = await requireTenant();
  if (!stayCopy(tenant, []).alma) return {};
  const rooms = await getRoomsPublic(tenant.id);
  return tenantMetadata(tenant, {
    title: "Dormir près du Puy du Fou : appartements à 15 min | Appart Alma",
    description: "11 studios et appartements de 2 à 7 personnes à Saint-Laurent-sur-Sèvre, à 10 km du Puy du Fou. Trajet, couchages, groupes, parking : tout pour choisir.",
    path: PUY_DU_FOU_PATH,
    image: sortedPhotos(rooms[0]?.photos)[0]?.url,
  });
}

export default async function PuyDuFouPage() {
  const tenant = await requireTenant();
  const copy0 = stayCopy(tenant, []);
  if (!copy0.alma) notFound();

  const rooms = await getRoomsPublic(tenant.id);
  const prices = await getMinPricesPerNight(rooms, tenant.id);
  const copy = stayCopy(tenant, rooms);
  const sorted = [...rooms].sort((a, b) => a.capacity - b.capacity || a.name.localeCompare(b.name, "fr", { numeric: true }));
  const total = rooms.reduce((n, r) => n + r.capacity, 0);
  const minCap = rooms.length ? Math.min(...rooms.map((r) => r.capacity)) : 0;
  const maxCap = rooms.length ? Math.max(...rooms.map((r) => r.capacity)) : 0;
  const from = rooms.length ? Math.min(...rooms.map((r) => prices.get(r.id) ?? Infinity)) : null;
  const euros = (n: number) => `${Math.round(n)} €`;

  return (
    <PublicLayout>
      <div className="s-page alma-pdf">
        <Breadcrumb items={[{ href: "/", label: "Accueil" }, { label: "Dormir près du Puy du Fou" }]} />
        <h1 className="s-h1">Dormir près du Puy du Fou, à 15 minutes du parc</h1>
        <p className="s-prose alma-pdf-lead">
          Appart Alma loue {rooms.length} studios et appartements de {minCap} à {maxCap} personnes à Saint-Laurent-sur-Sèvre,
          à environ 10 km du Puy du Fou, soit 15 minutes en voiture.
          {from != null && Number.isFinite(from) && <> Les prix commencent à {euros(from)} la nuit, hors taxe de séjour.</>}{" "}
          Vous réservez et payez ici, directement auprès de l’hôte.
        </p>

        <div className="alma-guide">
          <div>
            <h2 className="s-h2">Combien de temps pour aller au Puy du Fou ?</h2>
            <p className="s-prose">
              Comptez environ 10 km et 15 minutes de route entre la place Saint-Gabriel et l’entrée du Puy du Fou, aux Epesses.
              Vous pouvez rentrer dormir après le spectacle du soir et repartir au parc le lendemain matin.
            </p>

            <h2 className="s-h2">Quel logement pour votre groupe ?</h2>
            <p className="s-prose">Les logements se distinguent surtout par la disposition des lits.</p>
            <table className="alma-table">
              <caption>Logements d’Appart Alma : capacité, couchages et prix de départ</caption>
              <thead>
                <tr><th scope="col">Logement</th><th scope="col">Personnes</th><th scope="col">Couchages</th><th scope="col">Dès</th></tr>
              </thead>
              <tbody>
                {sorted.map((r) => {
                  const price = prices.get(r.id);
                  return (
                    <tr key={r.id}>
                      <th scope="row"><Link href={`/chambres/${r.slug}`} data-cta="view_unit" data-placement="puy_du_fou">{unitName(r.name)}</Link></th>
                      <td>{r.capacity}</td>
                      <td>{almaBeds(r.description)?.text ?? "Voir le détail du logement."}</td>
                      <td>{price != null ? `${euros(price)} / nuit` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <h2 className="s-h2">Venir à plusieurs familles ou en groupe</h2>
            <p className="s-prose">
              Les {rooms.length} logements accueillent jusqu’à {total} personnes au total. Indiquez tous les adultes et enfants
              dans la recherche, puis répartissez le groupe entre plusieurs logements. Prévoyez au moins un adulte par logement.
              Vous réglez tout le séjour en une seule fois.
            </p>

            <h2 className="s-h2">Bon à savoir avant de réserver</h2>
            <ul className="s-prose alma-pdf-list">
              <li><strong>Arrivée autonome</strong>, à l’heure qui vous convient : pratique si vous arrivez tard la veille d’une journée au parc.</li>
              <li><strong>Linge</strong> : couettes et oreillers sur place. Les draps et les serviettes sont en option.</li>
              <li><strong>Ménage</strong> : il n’est pas inclus.</li>
              <li><strong>Animaux</strong> : ils ne sont pas acceptés.</li>
              <li><strong>Stationnement</strong> : parkings gratuits à proximité, dont l’aire de covoiturage de la rue de la Parié, à environ 300 m.</li>
              <li><strong>Sur place</strong> : wifi gratuit et coin cuisine équipé dans chaque logement.</li>
            </ul>

            <h2 className="s-h2">Quand réserver pour la saison 2027 ?</h2>
            <p className="s-prose">
              Le Puy du Fou ouvre du 27 mars 2027 au 2 janvier 2028, mais pas tous les jours. Vérifiez votre date dans le{" "}
              <a href="https://www.puydufou.com/france/fr/quelles-sont-les-dates-douverture-du-puy-du-fou" rel="noopener">calendrier officiel du parc</a>{" "}
              avant de réserver.
            </p>
            <p className="alma-pdf-checked">Informations vérifiées le {CHECKED}.</p>
          </div>
          <div className="c-book">
            <Search alma unit={copy.vocab.unit} title="Votre séjour près du Puy du Fou" submitLabel="Voir les tarifs pour mes dates" />
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
