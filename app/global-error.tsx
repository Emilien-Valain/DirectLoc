"use client"; // Dernier recours : remplace le layout racine, donc <html> et <body> ici.

import { useEffect } from "react";
import { reloadOnStaleChunk, reportClientError } from "@/lib/client-error";

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    if (reloadOnStaleChunk(error)) return;
    reportClientError(error, "boundary");
  }, [error]);

  return (
    <html lang="fr">
      <body style={{ margin: 0, fontFamily: "Georgia, serif", background: "#fbf6ef", color: "#2b2420" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
          <div style={{ maxWidth: 440 }}>
            <h1 style={{ fontWeight: 400, fontSize: 36, margin: "0 0 12px" }}>Un problème est survenu</h1>
            <p style={{ fontFamily: "system-ui, sans-serif", color: "#6f6259", lineHeight: 1.6, margin: "0 0 24px" }}>
              Cette page n&apos;a pas pu s&apos;afficher. Réessayez dans un instant.
            </p>
            <button
              type="button"
              onClick={() => unstable_retry()}
              style={{ minHeight: 48, padding: "0 28px", border: "none", borderRadius: 999, background: "#2b2420", color: "#fbf6ef", fontSize: 16, cursor: "pointer" }}
            >
              Réessayer
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
