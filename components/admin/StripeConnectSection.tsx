"use client";

import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { SettingsSection, StatusBanner } from "@/components/admin/ui";

type StripeStatus = {
  connected: boolean;
  accountId?: string;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
};

export default function StripeConnectSection({
  hasAccount,
  demo,
}: {
  hasAccount: boolean;
  demo: boolean;
}) {
  const searchParams = useSearchParams();
  const stripeParam = searchParams.get("stripe");

  const [status, setStatus] = useState<StripeStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hasAccount && !demo) {
      fetch("/api/admin/stripe/status")
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then(setStatus)
        .catch(() => setError("Le statut Stripe est indisponible. Actualisez la page pour réessayer."));
    }
  }, [hasAccount, demo]);

  async function handleConnect() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/stripe/connect", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (data.url) {
        window.location.href = data.url;
      } else {
        setError(data.error ?? "Stripe n'a pas pu ouvrir la configuration de votre compte. Réessayez dans quelques minutes.");
      }
    } catch {
      setError("Stripe n'a pas pu ouvrir la configuration de votre compte. Réessayez dans quelques minutes.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDisconnect() {
    setLoading(true);
    try {
      await fetch("/api/admin/stripe/connect", { method: "DELETE" });
      setStatus(null);
      window.location.reload();
    } finally {
      setLoading(false);
    }
  }

  // Compte v2 : actif dès que la capacité « paiements par carte » l'est ; sinon onboarding à reprendre.
  const isFullyConnected = status?.connected && status.chargesEnabled;
  const needsCompletion = status?.connected && !status.chargesEnabled;
  // Stripe injoignable : on ne sait pas où en est le compte, mais l'hôte garde la main pour reprendre l'onboarding.
  const statusUnknown = hasAccount && !status && !!error;

  return (
    <SettingsSection
      title="Paiement Stripe"
      desc="Recevez les paiements directement sur votre compte Stripe. DirectLoc ne prélève aucune commission."
    >
      {stripeParam === "success" && (
        <StatusBanner variant="success">
          Configuration Stripe mise à jour avec succès.
        </StatusBanner>
      )}
      {stripeParam === "refresh" && (
        <StatusBanner variant="warning">
          La session a expiré. Cliquez ci-dessous pour reprendre la configuration.
        </StatusBanner>
      )}

      {error && <StatusBanner variant="error">{error}</StatusBanner>}

      {demo ? (
        <StatusBanner variant="info">
          Désactivé en démo : les réservations de l&apos;hôtel démo sont payées en mode test Stripe.
        </StatusBanner>
      ) : hasAccount && !status && !error ? (
        <p role="status">Vérification du compte Stripe…</p>
      ) : isFullyConnected ? (
        <>
          <div
            className="mb-4"
            style={{
              padding: 16,
              background: "linear-gradient(135deg, #635BFF 0%, #4D43E8 100%)",
              borderRadius: 10,
              color: "#fff",
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <div
                className="font-extrabold"
                style={{ fontSize: 18, letterSpacing: "-0.5px" }}
              >
                stripe
              </div>
              <span
                style={{
                  fontSize: 12,
                  background: "rgba(255,255,255,0.2)",
                  padding: "3px 10px",
                  borderRadius: 12,
                  fontWeight: 600,
                }}
              >
                Connecté
              </span>
            </div>
            <div
              className="opacity-70"
              style={{ fontSize: 12.5, marginBottom: 4 }}
            >
              Compte Stripe
            </div>
            <div
              className="font-mono font-semibold"
              style={{ fontSize: 14 }}
            >
              {status.accountId}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <StatusItem ok={status.chargesEnabled} label="Paiements par carte" />
            <StatusItem ok={status.payoutsEnabled} label="Virements" />
          </div>

          <div className="flex gap-2.5 mt-4">
            <a
              href="https://dashboard.stripe.com"
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 text-center"
              style={{
                padding: 9,
                background: "var(--admin-surface-2)",
                border: "1px solid var(--admin-border)",
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                color: "var(--admin-text)",
                textDecoration: "none",
              }}
            >
              Ouvrir le Dashboard Stripe ↗
            </a>
            <ConfirmButton
              title="Déconnecter votre compte Stripe ?"
              message="Les clients ne pourront plus payer en ligne sur votre site tant que vous ne l’aurez pas reconnecté. Les réservations existantes ne sont pas modifiées."
              confirmLabel="Déconnecter Stripe"
              onConfirm={handleDisconnect}
              style={{
                padding: "9px 16px",
                background: "transparent",
                border: "1px solid #FCA5A5",
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                color: "var(--admin-danger)",
                cursor: loading ? "not-allowed" : "pointer",
                opacity: loading ? 0.5 : 1,
              }}
            >
              Déconnecter
            </ConfirmButton>
          </div>
        </>
      ) : needsCompletion || statusUnknown ? (
        <>
          <p
            className="text-[13px] mb-3"
            style={{ color: "var(--admin-text-muted)" }}
          >
            {statusUnknown
              ? "Si la configuration de votre compte Stripe n'était pas terminée, vous pouvez la reprendre ici."
              : "La configuration de votre compte Stripe n'est pas terminée. Reprenez l'onboarding pour activer les paiements."}
          </p>
          <button
            type="button"
            onClick={handleConnect}
            disabled={loading}
            style={{
              padding: "10px 20px",
              background: "#635BFF",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? "Chargement…" : "Reprendre la configuration"}
          </button>
        </>
      ) : (
        <div
          className="text-center"
          style={{
            padding: 24,
            background: "var(--admin-surface-2)",
            borderRadius: 10,
            border: "1px dashed var(--admin-border)",
          }}
        >
          <div
            className="font-bold mb-1.5"
            style={{ fontSize: 15, color: "var(--admin-text)" }}
          >
            Aucun compte Stripe connecté
          </div>
          <div
            className="text-[13px] mb-4 mx-auto"
            style={{
              color: "var(--admin-text-muted)",
              maxWidth: 360,
            }}
          >
            Connectez votre compte Stripe pour activer les paiements en ligne sur votre site.
          </div>
          <button
            type="button"
            onClick={handleConnect}
            disabled={loading}
            style={{
              padding: "10px 20px",
              background: "#635BFF",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? "Chargement…" : "Connecter Stripe →"}
          </button>
        </div>
      )}
    </SettingsSection>
  );
}

function StatusItem({ ok, label }: { ok?: boolean; label: string }) {
  return (
    <div
      className="flex items-center gap-2"
      style={{
        padding: "10px 12px",
        background: "var(--admin-surface-2)",
        borderRadius: 8,
        border: "1px solid var(--admin-border-light)",
      }}
    >
      <span
        className="rounded-full"
        style={{
          width: 8,
          height: 8,
          background: ok ? "#16A34A" : "var(--admin-border)",
          flexShrink: 0,
        }}
      />
      <span
        className="text-[13px] font-medium"
        style={{ color: "var(--admin-text)" }}
      >
        {label}
      </span>
    </div>
  );
}
