import { notFound } from "next/navigation";

/**
 * Page qui plante exprès, pour les tests de l'error tracking (e2e/analytics/error-tracking.spec.ts).
 * N'existe que si E2E_TEST_ROUTES=1 (serveur de la suite analytics) : 404 partout ailleurs.
 */
export const dynamic = "force-dynamic";

export default function TestErrorPage() {
  if (process.env.E2E_TEST_ROUTES !== "1") notFound();
  // Donnée construite à l'exécution, comme une vraie (le contexte de code envoyé avec la stack ne la contient pas).
  const email = ["voyageur", "example.com"].join("@");
  const token = ["SECRET", "123"].join("");
  throw new Error(`Erreur de test error-tracking pour ${email} https://feed.example/cal.ics?t=${token}`);
}
