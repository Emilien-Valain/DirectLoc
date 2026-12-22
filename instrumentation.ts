import type { Instrumentation } from "next";

/**
 * Error tracking : toute exception non gérée d'une page, route, server action ou du proxy
 * devient une issue PostHog (lib/error-reporting). Node seulement (pas de runtime edge ici).
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { isMalformedRequestError } = await import("@/lib/error-scrub");
  if (isMalformedRequestError(err)) return;
  const { reportErrorNow } = await import("@/lib/error-reporting");
  const tenant = request.headers["x-tenant-id"];
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  await reportErrorNow(err, `next.${context.routeType}`, {
    tenantId: typeof tenant === "string" ? tenant : null,
    path: request.path,
    method: request.method,
    route: context.routePath,
    ...(digest ? { digest } : {}),
  });
};
