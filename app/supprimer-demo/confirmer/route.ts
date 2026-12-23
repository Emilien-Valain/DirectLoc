import { deletePreview } from "@/lib/preview";
import { PREVIEW_COOKIE } from "@/lib/demo";

// Le jeton de la démo est dans un cookie SameSite=Lax : un formulaire posté depuis un autre site n'a pas de tenant.
export async function POST(request: Request) {
  const tenantId = request.headers.get("x-tenant-id");
  if (!tenantId || !(await deletePreview(tenantId))) return new Response("Not Found", { status: 404 });
  return new Response(
    '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Démo supprimée</title>' +
      '<body style="font:18px/1.6 Georgia,serif;max-width:34em;margin:15vh auto;padding:0 24px;color:#1c3a2c"><h1>La démo est supprimée</h1>' +
      "<p>Le site, les textes et les photos ont été effacés de nos serveurs.</p></body></html>",
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Set-Cookie": `${PREVIEW_COOKIE}=; Path=/; Max-Age=0` } },
  );
}
