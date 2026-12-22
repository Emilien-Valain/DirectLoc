"use client"; // Les error boundaries sont des composants client

import { useEffect, useState } from "react";
import { reloadOnStaleChunk, reportClientError } from "@/lib/client-error";
import "./error.css";

type Contact = { name: string; phone: string | null; email: string | null };

/**
 * Page d'erreur des sites des hôtels (et de la vitrine, sans contact) : le voyageur peut
 * réessayer ou réserver quand même par téléphone ou email. L'erreur part dans l'error tracking.
 */
export default function SiteError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const [contact, setContact] = useState<Contact | null>(null);

  useEffect(() => {
    console.error(error);
    if (reloadOnStaleChunk(error)) return;
    reportClientError(error, "boundary");
  }, [error]);

  useEffect(() => {
    fetch("/api/contact")
      .then((r) => (r.ok ? r.json() : null))
      .then((c: Contact | null) => setContact(c))
      .catch(() => {});
  }, []);

  return (
    <main className="site-error" data-testid="site-error">
      <div className="site-error__card">
        <p className="site-error__eyebrow">{contact?.name ?? "Oups"}</p>
        <h1 className="site-error__title">Un problème est survenu</h1>
        <p className="site-error__text">
          Cette page n&apos;a pas pu s&apos;afficher. Réessayez : la plupart du temps, ça suffit.
        </p>
        <button type="button" className="site-error__retry" onClick={() => unstable_retry()}>
          Réessayer
        </button>
        {contact && (contact.phone || contact.email) && (
          <div className="site-error__contact" data-testid="site-error-contact">
            <p>Vous pouvez aussi réserver directement auprès de nous :</p>
            {contact.phone && (
              <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}>{contact.phone}</a>
            )}
            {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
          </div>
        )}
        {error.digest && <p className="site-error__code">Code : {error.digest}</p>}
      </div>
    </main>
  );
}
