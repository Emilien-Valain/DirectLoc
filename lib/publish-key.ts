import { createHash, timingSafeEqual } from "node:crypto";

export const digest = (s: string) => createHash("sha256").update(s).digest();

/** Le CRM signe ses publications (diagnostics et démos) avec AUDIT_PUBLISH_KEY. */
export function publisherAllowed(request: Request): boolean {
  const key = process.env.AUDIT_PUBLISH_KEY;
  return !!key && key.length >= 32 && timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest("Bearer " + key));
}
