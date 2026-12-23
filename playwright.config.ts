import { generateKeyPairSync } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

// Chargé ici pour que webServer ait DATABASE_URL dès le démarrage,
// avant même que global-setup ne tourne.
config({ path: ".env.test" });
// Le webServer et les tests (cron) doivent partager le même secret.
process.env.CRON_SECRET ??= "test-cron-secret-for-playwright";
process.env.AUDIT_PUBLISH_KEY = "local-playwright-audit-test-key-0001";
process.env.STRIPE_CONNECT_WEBHOOK_SECRET ??= "whsec_test_connect_for_playwright";
process.env.RESEND_WEBHOOK_SECRET ??= "whsec_" + Buffer.from("resend-webhook-secret-playwright").toString("base64");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // Une seule reprise pour tolérer la lenteur ponctuelle du compilateur dev de
  // Next.js qui peut faire dépasser le timeout du goto("/login") après une
  // série d'écritures avec revalidatePath.
  retries: 1,
  workers: 1,
  reporter: "list",
  globalSetup: "./e2e/global-setup.ts",

  use: {
    baseURL: "http://localhost:3001",
    trace: "on-first-retry",
    // Sandbox Chromium : désactivé par défaut dans Playwright.
    launchOptions: { chromiumSandbox: true },
  },

  projects: [
    // Tests qui nécessitent une session admin
    {
      name: "admin",
      testMatch: ["**/admin/**/*.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.auth/admin.json",
      },
    },
    // Tests auth (login/logout) — sans session pré-existante
    {
      name: "auth",
      testMatch: ["**/auth/**/*.spec.ts"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Admin en application installée sur Android (PWA) — téléphone, sans session pré-existante
    {
      name: "mobile",
      testMatch: ["**/mobile/**/*.spec.ts"],
      use: { ...devices["Pixel 7"] },
    },
    // Tests publics (API, pages publiques) — sans session
    {
      name: "public",
      testMatch: ["**/public/**/*.spec.ts", "**/payment/**/*.spec.ts"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Tests unitaires de logique pure (pas de navigateur, pas de session)
    {
      name: "unit",
      testMatch: ["**/unit/**/*.spec.ts"],
    },
  ],

  webServer: {
    command: "next dev -p 3001",
    // /login ne dépend pas du tenant : "/" renvoie 404 tant que global-setup
    // n'a pas seedé test-tenant (le webServer démarre avant global-setup).
    url: "http://localhost:3001/login",
    reuseExistingServer: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      BETTER_AUTH_URL: "http://localhost:3001",
      BETTER_AUTH_SECRET: "test-secret-for-playwright-32chars",
      PUBLIC_TENANT_SLUG: "test-tenant",
      // Site vitrine : http://directloc.localhost:3001
      MARKETING_HOST: "directloc.localhost",
      // Hôtel démo public : http://demo-tenant.localhost:3001 (seedé par global-setup)
      DEMO_TENANT_SLUG: "demo-tenant",
      // Démos de prospects : http://apercu.localhost:3001/p/<jeton>
      PREVIEW_HOST: "apercu.localhost",
      // Vide (et non absent) : next dev ne reprend pas la vraie clé de .env.local, sinon chaque
      // run E2E envoie ses réservations de test dans le projet PostHog de prod.
      POSTHOG_KEY: "",
      OPERATOR_EMAIL: "operateur@directloc.test",
      STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? "sk_test_placeholder",
      STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_test_XXXX",
      STRIPE_CONNECT_WEBHOOK_SECRET: process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
      RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
      // Compte Resend partagé : les refus de stigey.test sont relayés au faux site de e2e/admin/resend-webhook.spec.ts.
      RESEND_WEBHOOK_RELAYS: "stigey.test=http://localhost:3998/api/webhooks/resend",
      // Faux Stripe local (e2e/helpers/fake-stripe.ts), démarré par les specs qui en ont besoin ;
      // ailleurs la connexion est refusée = Stripe indisponible (même effet que la clé placeholder).
      STRIPE_API_BASE: "http://localhost:3995",
      SMTP_HOST: "localhost",
      SMTP_PORT: "1025",
      SMTP_FROM: "test@directloc.test",
      // Les flux iCal de test sont servis en local : on lève le garde anti-SSRF de la sync.
      ICAL_ALLOW_PRIVATE: "1",
      CRON_SECRET: process.env.CRON_SECRET,
      // IndexNow : clé de test, envois captés par e2e/admin/indexnow.spec.ts.
      INDEXNOW_KEY: "test-indexnow-key-0123456789",
      INDEXNOW_ENDPOINT: "http://localhost:3997/indexnow",
      // Search Console : faux Google sur le port 3996 (e2e/admin/search-console.spec.ts), clé RSA jetable.
      GOOGLE_OAUTH_URL: "http://localhost:3996/token",
      GOOGLE_API_BASE: "http://localhost:3996",
      GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        client_email: "sa@test.iam.gserviceaccount.com",
        private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
      }),
      GOOGLE_SEARCH_CONSOLE_OWNERS: "proprietaire@directloc.test",
    },
  },
});
