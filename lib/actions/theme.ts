"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { tenants } from "@/db/schema";
import { safeParseFormData, type FormResult } from "@/lib/validation";
import { TEMPLATE_NAMES } from "@/lib/tenant-context";
import { mergeTenantConfig } from "@/lib/tenant-config";
import { PLACE_WORDS, UNIT_WORDS } from "@/lib/vocabulary";

const hexColor = z
  .string()
  .trim()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Couleur HEX invalide (#RRGGBB)");

const themeSchema = z.object({
  template: z.enum(TEMPLATE_NAMES),
  primaryColor: hexColor,
  secondaryColor: hexColor,
  placeWord: z.enum(PLACE_WORDS),
  unitWord: z.enum(UNIT_WORDS),
});

export async function updateTheme(formData: FormData): Promise<FormResult> {
  const { tenantId } = await requireSession();

  const parsed = safeParseFormData(themeSchema, formData);
  if ("error" in parsed) return parsed;
  const { data } = parsed;

  await db
    .update(tenants)
    .set({
      config: mergeTenantConfig({
        template: data.template,
        primaryColor: data.primaryColor,
        secondaryColor: data.secondaryColor,
        placeWord: data.placeWord,
        unitWord: data.unitWord,
      }),
    })
    .where(eq(tenants.id, tenantId));

  revalidatePath("/admin/parametres");
  revalidatePath("/");
  revalidatePath("/chambres");
}
