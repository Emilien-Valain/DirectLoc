import { test, expect } from "@playwright/test";
import { almaBeds, stayCopy } from "../../lib/stay-copy";

test("Alma et les futurs sites utilisent uniquement leur propre localisation", () => {
  const units = [{ name: "Gîte du lac", capacity: 6 }, { name: "Gîte bleu", capacity: 3 }];
  const alma = stayCopy({ name: "APPART ALMA", domain: "appart-alma.fr", config: {} }, units);
  expect(alma.title).toContain("15 min du Puy du Fou");
  expect(alma.headline).toBe("Studios et appartements à 15 min du Puy du Fou");
  const other = stayCopy({ name: "La Roche", domain: "test.fr", config: { city: "Les Epesses" } }, units);
  expect(other.title).toBe("La Roche – Gîtes aux Epesses");
  expect(other.description).toContain("6 personnes");
  expect(other.description).not.toContain("Puy du Fou");
  expect(other.headline).toBeUndefined();
  expect(stayCopy({ name: "Ma maison", domain: null, config: {} }, []).title).toBe("Ma maison — réservation en direct");
});

test("les couchages sont déduits des équipements, jamais du nombre de places", () => {
  const bz = "Un canapé/lit BZ (140x190). ";
  expect(almaBeds(bz + "Deux chambres fermées avec chacune un lit double")?.kind).toBe("two");
  expect(almaBeds(bz + "Une chambres ouverte avec un lit double")?.kind).toBe("open");
  expect(almaBeds("Deux lits 1 personne (90x190) dont un en Mezzanine")?.kind).toBe("twin");
  expect(almaBeds("Un lit double, un futon et une mezzanine")).toBeUndefined();
  expect(almaBeds(null)).toBeUndefined();
});
