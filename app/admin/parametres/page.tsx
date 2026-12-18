import { Suspense } from "react";
import { eq, asc } from "drizzle-orm";
import { headers } from "next/headers";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { tenants, rooms, icalSources } from "@/db/schema";
import SettingsPageClient from "@/components/admin/SettingsPageClient";
import { emailVariableExamples } from "@/lib/actions/email-preview";
import type { TenantConfig } from "@/lib/tenant-context";
import { getExtrasByTenant } from "@/lib/queries/extras";
import { getFeesByTenant } from "@/lib/queries/fees";
import { isDemoTenant } from "@/lib/demo";
import { fetchStripeIdentity } from "@/lib/stripe-identity";

export const metadata = { title: "Paramètres" };

export default async function ParametresPage() {
  const { tenantId } = await requireSession();

  const headersList = await headers();
  const host = headersList.get("host") ?? "localhost:3000";
  const proto = headersList.get("x-forwarded-proto") ?? "http";
  const baseUrl = `${proto}://${host}`;
  // Export iCal servi sur le domaine plateforme (MARKETING_HOST), pas sur le
  // domaine du client : Booking.com a refusé « URL iCal non valide » sans même
  // l'appeler pour appart-alma.fr, et accepté le même export via directloc.app
  // (2026-12-09). /api/ical/ est sans tenant d'hôte (proxy.ts), donc ça marche.
  const marketingHost = process.env.MARKETING_HOST;
  const port = host.includes(":") ? `:${host.split(":")[1]}` : "";
  const icalBaseUrl = marketingHost ? `${proto}://${marketingHost}${port}` : baseUrl;

  const [tenant] = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      domain: tenants.domain,
      stripeAccountId: tenants.stripeAccountId,
      config: tenants.config,
      legalName: tenants.legalName,
      legalForm: tenants.legalForm,
      siret: tenants.siret,
      publicationDirector: tenants.publicationDirector,
      mediator: tenants.mediator,
      cancellationLevel: tenants.cancellationLevel,
      cancellationText: tenants.cancellationText,
      cgvText: tenants.cgvText,
      legalNoticeText: tenants.legalNoticeText,
      privacyText: tenants.privacyText,
      legalPublishedAt: tenants.legalPublishedAt,
      legalAddress: tenants.legalAddress,
      vatRegime: tenants.vatRegime,
      vatNumber: tenants.vatNumber,
      invoicingEnabled: tenants.invoicingEnabled,
      accommodationVatRate: tenants.accommodationVatRate,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const config = (tenant.config ?? {}) as TenantConfig;

  const tenantRooms = await db
    .select({ id: rooms.id, name: rooms.name, emailMessage: rooms.emailMessage, info: rooms.info })
    .from(rooms)
    .where(eq(rooms.tenantId, tenantId))
    .orderBy(asc(rooms.name));

  const sources = await db
    .select({
      id: icalSources.id,
      name: icalSources.name,
      url: icalSources.url,
      active: icalSources.active,
      roomId: icalSources.roomId,
      roomName: rooms.name,
      lastSyncAt: icalSources.lastSyncAt,
      lastError: icalSources.lastError,
      failureCount: icalSources.failureCount,
    })
    .from(icalSources)
    .innerJoin(rooms, eq(icalSources.roomId, rooms.id))
    .where(eq(icalSources.tenantId, tenantId))
    .orderBy(asc(rooms.name), asc(icalSources.name));

  const [extras, fees, demo, variableExamples] = await Promise.all([
    getExtrasByTenant(tenantId),
    getFeesByTenant(tenantId),
    isDemoTenant(tenantId),
    emailVariableExamples(),
  ]);

  const stripeIdentity = tenant.stripeAccountId && !demo ? await fetchStripeIdentity(tenant.stripeAccountId) : null;

  return (
    <Suspense fallback={null}>
      <SettingsPageClient
        tenant={{
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          domain: tenant.domain,
        }}
        config={config}
        baseUrl={icalBaseUrl}
        rooms={tenantRooms}
        icalSources={sources.map((s) => ({
          id: s.id,
          name: s.name,
          url: s.url,
          active: s.active,
          roomId: s.roomId,
          roomName: s.roomName,
          lastSyncAt: s.lastSyncAt?.toISOString() ?? null,
          lastError: s.lastError,
          failureCount: s.failureCount,
        }))}
        hasStripeAccount={!!tenant.stripeAccountId}
        extras={extras}
        fees={fees}
        demo={demo}
        variableExamples={variableExamples}
        invoicing={{
          legalName: tenant.legalName,
          siret: tenant.siret,
          legalAddress: tenant.legalAddress,
          vatRegime: tenant.vatRegime,
          vatNumber: tenant.vatNumber,
          invoicingEnabled: tenant.invoicingEnabled,
          accommodationVatRate: tenant.accommodationVatRate,
          stripeIdentity,
        }}
        legal={{
          base: {
            name: tenant.name,
            address: config.address,
            email: config.email,
            phone: config.phone,
            checkInTime: config.checkInTime,
            checkOutTime: config.checkOutTime,
          },
          legalName: tenant.legalName,
          legalForm: tenant.legalForm,
          siret: tenant.siret,
          publicationDirector: tenant.publicationDirector,
          mediator: tenant.mediator,
          cancellationLevel: tenant.cancellationLevel,
          cancellationText: tenant.cancellationText,
          cgvText: tenant.cgvText,
          legalNoticeText: tenant.legalNoticeText,
          privacyText: tenant.privacyText,
          publishedAt: tenant.legalPublishedAt?.toISOString() ?? null,
        }}
      />
    </Suspense>
  );
}
