import type { TenantConfig } from "./tenant-context";

type Host = { name: string; domain: string | null; config: unknown };
type Unit = { name: string; capacity: number };

export function stayCopy(host: Host, rooms: Unit[]) {
  const config = (host.config ?? {}) as TenantConfig;
  const alma = host.domain?.toLowerCase().replace(/^www\./, "") === "appart-alma.fr";
  const city = alma ? "Saint-Laurent-sur-Sèvre" : config.city?.trim() ||
    config.address?.match(/\b\d{5}\s+([^,\n]+)/)?.[1]?.trim();
  const where = !city ? "" : /^les /i.test(city) ? " aux " + city.slice(4)
    : /^le /i.test(city) ? " au " + city.slice(3) : " à " + city;
  const named = rooms.map(r => r.name.toLowerCase());
  const flats = named.length > 0 && named.every(n => /\b(studio|appt|appartement|t[1-6])\b/.test(n));
  const houses = named.length > 0 && named.every(n => /\bg[iî]te\b/.test(n));
  const plural = rooms.length !== 1;
  const kind = alma ? "Studios et appartements" : flats ? (plural ? "Logements" : "Logement")
    : houses ? (plural ? "Gîtes" : "Gîte") : (plural ? "Chambres" : "Chambre");
  const heading = (plural ? "Nos " : "Notre ") + kind.toLowerCase();
  const max = Math.max(0, ...rooms.map(r => r.capacity));
  const capacity = max ? ` Jusqu’à ${max} personne${max === 1 ? "" : "s"} par logement.` : "";
  const title = alma ? "Appart Alma – Studios et appartements à 15 min du Puy du Fou"
    : city && rooms.length ? `${host.name} – ${kind}${where}` : `${host.name} — réservation en direct`;
  const intro = alma ? `Appart Alma${where}, à 15 min en voiture du Puy du Fou.`
    : `${host.name}${where}.`;
  return { alma, where, city, kind, heading, title, capacity,
    description: intro + capacity + " Consultez les photos, les tarifs et les disponibilités. Réservez en direct." };
}

export function unitName(name: string) {
  return name.replace(/^appt\b\.?/i, "Appartement").replace(/^studio\b/i, "Studio");
}
