import { contactBlock, renderAudit } from "@/lib/audit-view";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

// Pages hors du layout vitrine. Aucun script de suivi ne reçoit le lien privé.
const folder = path.join(process.env.UPLOADS_DIR ?? path.join(process.cwd(), "uploads"), ".audits");
const fields = z.object({
  name: z.string().trim().min(1).max(180),
  town: z.string().max(120),
  source: z.url({ protocol: /^https?$/ }).max(600),
  date: z.iso.date(),
  observation: z.string().min(5).max(700),
  actions: z.array(z.string().trim().min(5).max(900)).min(1).max(5),
  example: z.string().max(800),
  author: z.object({
    name: z.string().trim().min(1).max(80),
    email: z.email().max(254),
    phone: z.string().trim().max(40),
  }).strict().optional(),
  report: z.object({
    shots: z.array(z.object({
      jpeg: z.string().max(220000).base64().startsWith("/9j/"),
      caption: z.string().min(1).max(400),
    }).strict()).max(2),
    seo: z.array(z.string().max(650)).min(1).max(5),
    choices: z.array(z.string().max(180)).min(1).max(8),
    scenario: z.string().max(650),
    caseText: z.string().max(650),
    assumption: z.string().max(650),
    price: z.number().min(0.01).max(100000),
    units: z.number().int().min(1).max(1000),
  }).strict().optional(),
}).strict();
type Context = { params: Promise<{ token: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer" };
const missing = () => new Response("Ce lien est indisponible ou a expiré.", { status: 404, headers });
const digest = (s: string) => createHash("sha256").update(s).digest();
function allowed(request: Request) {
  const key = process.env.AUDIT_PUBLISH_KEY;
  return !!key && key.length >= 32 && timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest("Bearer " + key));
}
async function filename(ctx: Context) {
  const { token } = await ctx.params;
  return /^[a-f0-9]{48}$/.test(token) ? path.join(folder, digest(token).toString("hex") + ".json") : null;
}

export async function PUT(request: Request, ctx: Context) {
  const file = await filename(ctx);
  if (!file || !allowed(request)) return missing();
  const raw = await request.text();
  if (raw.length > 500000) return new Response(null, { status: 413 });
  let input: unknown;
  try { input = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  const result = fields.safeParse(input);
  if (!result.success) return new Response(null, { status: 400 });
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const expires = Date.now() + 30 * 86400000;
  try {
    await writeFile(file, JSON.stringify({ ...result.data, expires }), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return new Response(null, { status: 409 });
    throw e;
  }
  return Response.json({ expires }, { headers, status: 201 });
}

export async function DELETE(request: Request, ctx: Context) {
  const file = await filename(ctx);
  if (!file || !allowed(request)) return missing();
  await unlink(file).catch((e) => { if (e.code !== "ENOENT") throw e; });
  return new Response(null, { status: 204, headers });
}

function esc(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export async function GET(_request: Request, ctx: Context) {
  const file = await filename(ctx);
  if (!file) return missing();
  const text = await readFile(file, "utf8").catch(() => null);
  if (!text) return missing();
  const data = fields.extend({ expires: z.number() }).parse(JSON.parse(text));
  if (data.expires <= Date.now()) {
    await unlink(file).catch(() => {});
    return missing();
  }
  if (data.report) {
    const nonce = randomBytes(18).toString("base64");
    return new Response(renderAudit({ ...data, report: data.report }, nonce), {
      headers: {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
      },
    });
  }
  const site = new URL(data.source);
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Votre parcours de réservation · ${esc(data.name)}</title>
  <style>
  *{box-sizing:border-box}body{margin:0;background:#f8f6f3;color:#1c3a2c;font:17px/1.6 system-ui;overflow-wrap:anywhere}
  main{max-width:780px;margin:auto;padding:36px 6% 60px;box-sizing:content-box}header{display:flex;justify-content:space-between;gap:12px;border-bottom:2px solid;padding-bottom:14px}
  h1,h2{font-family:Georgia,serif;line-height:1.12;font-weight:500}h1{font-size:clamp(34px,6vw,58px);margin:8px 0 28px}h2{font-size:30px;margin:36px 0 10px}
  li{padding:10px 0 14px 10px;border-bottom:1px solid #d5dacd}li::marker{font-weight:bold;color:#994626}a{color:inherit;text-underline-offset:4px}small{display:block;margin:28px 0 6px}
  blockquote{margin:16px 0;padding:20px 24px;border-left:4px solid #d4784a;background:white;white-space:pre-line}
  footer{margin-top:42px;padding-top:16px;border-top:2px solid}footer a{display:inline-block;background:#1c3a2c;color:white;text-decoration:none;padding:12px 20px;border-radius:6px}
  @media print{footer a{display:none}body{font-size:12pt;background:white}main{padding:0}li,blockquote{break-inside:avoid}}
  </style></head><body><main><header><strong>DirectLoc</strong><span>Diagnostic de réservation</span></header>
  <small>${esc(data.town)} · ${new Date(data.date).toLocaleDateString("fr-FR", {dateStyle:"long", timeZone:"UTC"})}</small>
  <h1>${esc(data.name)}</h1><h2>Le parcours de vos voyageurs</h2><p>${esc(data.observation)}</p>
  <a href="${esc(site.href)}" rel="noreferrer">Voir la page étudiée sur ${esc(site.hostname)}</a>
  <h2>Ce que vous pouvez essayer dès maintenant</h2><ol>${data.actions.map(a => "<li>" + esc(a) + "</li>").join("")}</ol>
  ${data.example ? "<h2>Un exemple à adapter</h2><blockquote>" + esc(data.example) + "</blockquote>" : ""}
  <footer><p>Ce diagnostic gratuit porte sur les pages publiques consultées, sans test de paiement. Vous pouvez appliquer ces conseils avec vos outils actuels.</p>
  ${contactBlock(data.author, esc)}</footer></main></body></html>`;
  return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}
