import { almaBeds, PUY_DU_FOU_PATH, unitName } from "@/lib/stay-copy";
import Search from "./Search";
import type { Unit as Word } from "@/lib/vocabulary";

type Unit = { slug: string; name: string; description: string | null; capacity: number };

export default function AlmaGuide({ rooms, unit }: { rooms: Unit[]; unit: Word }) {
  const choices = [
    { kind: "twin", min: 2, label: "Deux lits séparés", hint: "L’un des lits simples est en mezzanine." },
    { kind: "one", min: 4, label: "À quatre, avec une chambre fermée", hint: "Le canapé BZ du salon accueille deux personnes." },
    { kind: "two", min: 4, label: "Deux couples ou une famille", hint: "Chacun des deux lits doubles est dans une chambre fermée." },
  ];
  return (
    <section className="alma-guide" id="couchages" aria-labelledby="alma-guide-title">
      <div>
        <h2 className="s-h2" id="alma-guide-title">Où dormir en famille près du Puy du Fou ?</h2>
        <p className="s-prose">
          À 15 minutes en voiture du parc, les logements d’Appart Alma se distinguent surtout par la disposition des lits.
          Les draps et les serviettes sont en option.{" "}
          <a href={PUY_DU_FOU_PATH} data-cta="puy_du_fou_guide" data-placement="bed_guide">Trajet, groupes et stationnement</a>.
        </p>
        <dl>
          {choices.map(({ kind, min, label, hint }) => {
            const matches = rooms.filter(r => r.capacity >= min && almaBeds(r.description)?.kind === kind);
            if (!matches.length) return null;
            return (
              <div key={kind}>
                <dt>{label}</dt>
                <dd>{hint}
                  <div className="alma-links">
                    {matches.map(r => (
                      <a key={r.slug} href={`/chambres/${r.slug}`} data-cta="view_unit" data-placement="bed_guide">
                        {unitName(r.name)}
                      </a>
                    ))}
                  </div>
                </dd>
              </div>
            );
          })}
        </dl>
        <p className="s-prose">
          <strong>Vous préférez plusieurs logements ?</strong> Indiquez tous les adultes et enfants de votre groupe.
          Prévoyez au moins un adulte par logement. Vous pourrez ajuster la répartition avant de régler le séjour en une fois.
        </p>
      </div>
      <div className="c-book">
        <Search alma unit={unit} title="Votre séjour en direct" submitLabel="Voir les tarifs pour mes dates" />
      </div>
    </section>
  );
}
