import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import * as schema from "@/db/schema";
import { sendPasswordResetEmail } from "@/lib/email";
import { prodTrustedOrigins } from "@/lib/trusted-origins";
import { z } from "zod";
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth";
import { isDemoForbiddenAuthPath, isDemoUserEmail } from "@/lib/demo";

const DEMO_SESSION_SEC = 2 * 3600;

// Connexion sans mot de passe au compte de l'hôtel démo, appelée par app/essayer/route.ts
// (qui vérifie le tenant). SERVER_ONLY : absent du routeur /api/auth, joignable via auth.api seulement.
const demoSession = {
  id: "demo-session",
  endpoints: {
    demoSignIn: createAuthEndpoint(
      "/demo/sign-in",
      { method: "POST", body: z.object({ email: z.string() }), metadata: { SERVER_ONLY: true } },
      async (ctx) => {
        // Jamais un vrai compte, même si un appelant se trompe d'adresse.
        if (!isDemoUserEmail(ctx.body.email)) throw new APIError("NOT_FOUND");
        const found = await ctx.context.internalAdapter.findUserByEmail(ctx.body.email);
        if (!found) throw new APIError("NOT_FOUND");
        // dontRememberMe : Better Auth ne prolonge jamais la session (2 h fixes, puis /essayer à nouveau).
        const session = await ctx.context.internalAdapter.createSession(
          found.user.id,
          true,
          { expiresAt: new Date(Date.now() + DEMO_SESSION_SEC * 1000) },
          true,
        );
        await setSessionCookie(ctx, { session, user: found.user }, true, { maxAge: DEMO_SESSION_SEC });
        return ctx.json({ ok: true });
      },
    ),
  },
  // Le compte démo est partagé par tous les visiteurs : pas de liste/révocation des sessions
  // (fuite d'IP, déconnexion de tous) ni de modification du compte. sign-out reste permis.
  hooks: {
    before: [
      {
        matcher: (ctx) => isDemoForbiddenAuthPath(ctx.path),
        handler: createAuthMiddleware(async (ctx) => {
          const session = await getSessionFromCtx(ctx);
          if (isDemoUserEmail(session?.user.email)) {
            throw new APIError("FORBIDDEN", { message: "Indisponible sur le compte de démonstration" });
          }
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
    usePlural: true,
  }),

  plugins: [demoSession],

  emailAndPassword: {
    enabled: true,
    // Les admins sont créés par scripts/create-admin.ts : une inscription publique
    // permettrait de pré-créer le compte d'un futur hôte avec son propre mot de passe.
    disableSignUp: true,
    async sendResetPassword({ user, url }) {
      // Résoudre le tenant de l'admin : nom de l'établissement et domaine du lien
      let hotelName: string | undefined;
      let domain: string | null = null;

      const membership = await db.query.userTenants.findFirst({
        where: eq(schema.userTenants.userId, user.id),
      });

      if (membership) {
        const [tenant] = await db
          .select({
            name: schema.tenants.name,
            domain: schema.tenants.domain,
          })
          .from(schema.tenants)
          .where(eq(schema.tenants.id, membership.tenantId))
          .limit(1);

        if (tenant) {
          hotelName = tenant.name;
          domain = tenant.domain;
        }
      }

      // Better Auth bâtit le lien sur BETTER_AUTH_URL, qui n'a pas de tenant : on le
      // ramène sur le domaine de l'hôtel de l'admin, à défaut sur l'origine d'où il a
      // demandé le reset (callbackURL, déjà validée comme origine de confiance).
      const link = new URL(url);
      const callback = link.searchParams.get("callbackURL");
      const origin = domain
        ? `https://${domain}`
        : callback && URL.canParse(callback)
          ? new URL(callback).origin
          : link.origin;
      const resetUrl = `${origin}${link.pathname}?callbackURL=${encodeURIComponent(`${origin}/reset-password`)}`;

      await sendPasswordResetEmail({
        userName: user.name,
        userEmail: user.email,
        resetUrl,
        hotelName,
        // Compte démo partagé : pas de lien de reset, sinon un visiteur verrouille la démo pour tous.
        tenantId: membership?.tenantId,
      });
    },
  },

  // En dev, tous les *.localhost:<port> sont des origines de confiance
  // Le port est dérivé de BETTER_AUTH_URL pour couvrir aussi le port 3001 des tests
  // Chaque sous-domaine gère sa propre session (miroir du comportement prod)
  ...(process.env.NODE_ENV === "development" ? (() => {
    const devUrl = new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000");
    const port = devUrl.port ? `:${devUrl.port}` : "";
    return {
      trustedOrigins: [
        devUrl.origin,
        `*.localhost${port}`,
      ],
    };
  })() : {
    // En prod, chaque domaine tenant doit être de confiance, sinon les POST avec
    // cookie (signOut, reconnexion) sont refusés en INVALID_ORIGIN.
    // shortcut: une requête DB par appel auth, ajouter un cache court si le nombre de tenants grossit.
    trustedOrigins: async (request) => {
      // Appelée aussi à l'init de Better Auth (sans requête, ex. pendant le build) :
      // pas de DB à ce moment-là, BETTER_AUTH_URL suffit.
      if (!request) return [];
      const rows = await db
        .select({ domain: schema.tenants.domain })
        .from(schema.tenants)
        .where(isNotNull(schema.tenants.domain));
      return prodTrustedOrigins(
        [...rows.map((r) => r.domain), process.env.PREVIEW_HOST ?? null],
        process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
      );
    },
  }),
});

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;
