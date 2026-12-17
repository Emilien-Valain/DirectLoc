import { test, expect } from "@playwright/test";
import { stayCopy } from "../../lib/stay-copy";

test("Alma et les futurs sites utilisent uniquement leur propre localisation", () => {
  const units = [{ name: "Gîte du lac", capacity: 6 }, { name: "Gîte bleu", capacity: 3 }];
  const alma = stayCopy({ name: "APPART ALMA", domain: "appart-alma.fr", config: {} }, units);
  expect(alma.title).toContain("15 min du Puy du Fou");
  const other = stayCopy({ name: "La Roche", domain: "test.fr", config: { city: "Les Epesses" } }, units);
  expect(other.title).toBe("La Roche – Gîtes aux Epesses");
  expect(other.description).toContain("6 personnes");
  expect(other.description).not.toContain("Puy du Fou");
  expect(stayCopy({ name: "Ma maison", domain: null, config: {} }, []).title).toBe("Ma maison — réservation en direct");
});
