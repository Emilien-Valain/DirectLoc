import { PREVIEW_TOKEN } from "@/lib/demo";
import { addPreviewPhoto, createPreview, deletePreview, extendPreview, findPreview, PreviewPhotoError, previewSchema } from "@/lib/preview";
import { publisherAllowed } from "@/lib/publish-key";

// API du CRM pour les démos de prospects : https://directloc.app/apercu/<jeton>.
// Le prospect, lui, ouvre https://<PREVIEW_HOST>/p/<jeton>.
type Context = { params: Promise<{ token: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };
const missing = () => new Response("Not Found", { status: 404, headers });
const MAX_PHOTO = 8 * 1024 * 1024;

async function authorized(request: Request, ctx: Context) {
  const { token } = await ctx.params;
  return PREVIEW_TOKEN.test(token) && publisherAllowed(request) ? token : null;
}

const url = (token: string) => {
  const host = process.env.PREVIEW_HOST;
  return host?.endsWith(".localhost") ? `http://${host}:${process.env.PORT ?? "3000"}/p/${token}` : `https://${host}/p/${token}`;
};

export async function GET(request: Request, ctx: Context) {
  const token = await authorized(request, ctx);
  const preview = token && (await findPreview(token));
  if (!preview) return missing();
  return Response.json({ expires: preview.demoExpiresAt, url: url(token) }, { headers });
}

export async function PUT(request: Request, ctx: Context) {
  const token = await authorized(request, ctx);
  if (!token) return missing();
  if (!process.env.PREVIEW_HOST) return Response.json({ error: "PREVIEW_HOST non configuré" }, { status: 503, headers });
  const raw = await request.text();
  if (raw.length > 100_000) return new Response(null, { status: 413, headers });
  let input: unknown;
  try { input = JSON.parse(raw); } catch { return new Response(null, { status: 400, headers }); }
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => i.path.join(".")).join(", ") }, { status: 400, headers });
  }
  const expires = await createPreview(token, parsed.data);
  if (!expires) return new Response(null, { status: 409, headers });
  return Response.json({ expires, url: url(token) }, { status: 201, headers });
}

/** Une photo par requête, octets bruts ; `?room=<rang>` pour un logement. */
export async function POST(request: Request, ctx: Context) {
  const token = await authorized(request, ctx);
  const preview = token && (await findPreview(token));
  if (!preview) return missing();
  const param = new URL(request.url).searchParams.get("room");
  if (param !== null && !/^\d{1,2}$/.test(param)) return new Response(null, { status: 400, headers });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_PHOTO) return new Response(null, { status: 413, headers });
  const image = Buffer.from(await request.arrayBuffer());
  if (image.length > MAX_PHOTO) return new Response(null, { status: 413, headers });
  try {
    await addPreviewPhoto(preview.id, image, param === null ? null : Number(param));
  } catch (e) {
    if (e instanceof PreviewPhotoError) return Response.json({ error: e.message }, { status: 400, headers });
    throw e;
  }
  return new Response(null, { status: 204, headers });
}

/** Prolonge de 30 jours à partir d'aujourd'hui. */
export async function PATCH(request: Request, ctx: Context) {
  const token = await authorized(request, ctx);
  const expires = token && (await extendPreview(token));
  return expires ? Response.json({ expires }, { headers }) : missing();
}

export async function DELETE(request: Request, ctx: Context) {
  const token = await authorized(request, ctx);
  if (!token) return missing();
  const preview = await findPreview(token);
  if (preview) await deletePreview(preview.id);
  return new Response(null, { status: 204, headers });
}
