import { getStripe } from "@/lib/stripe";
import { readStripeIdentity, type StripeIdentity } from "@/lib/invoicing";

const TIMEOUT_MS = 3000;

/**
 * Raison sociale et adresse que Stripe a collectées pour le compte connecté (best-effort) :
 * toute erreur, lenteur ou identité vide donne NULL, la page ne casse jamais.
 */
export async function fetchStripeIdentity(accountId: string): Promise<StripeIdentity | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const account = await Promise.race([
      getStripe().v2.core.accounts.retrieve(accountId, { include: ["identity"] }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      }),
    ]);
    return readStripeIdentity(account.identity?.business_details);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
