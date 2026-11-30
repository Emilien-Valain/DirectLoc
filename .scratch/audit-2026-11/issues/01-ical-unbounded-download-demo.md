# N'importe qui peut faire tomber la plateforme via l'iCal de la démo

Status: resolved — flux iCal plafonné (2 Mo, 5 000 événements) et ajout/synchro iCal refusés en démo
Group: Must fix
Effort: ~45 min
Fichiers : `lib/ical-sync.ts`, `lib/actions/ical-sources.ts`, `app/api/admin/ical-sync/route.ts`, `e2e/admin/ical-sync.spec.ts`, `e2e/admin/demo-guards.spec.ts`
Même agent que l'issue 05 (même fichier `lib/actions/ical-sources.ts`) : faire 05 d'abord.

## Problème

`syncSource` (`lib/ical-sync.ts:L64-70`) télécharge l'URL d'une source iCal avec `res.text()` : tout le corps en mémoire, **sans limite de taille**. Le timeout de 15 s n'arrête pas un serveur rapide qui envoie plusieurs Go dans ce délai.

L'admin démo est ouvert à tous (`/essayer`), et ni `addIcalSource` (`lib/actions/ical-sources.ts:L11`) ni `POST /api/admin/ical-sync` (`app/api/admin/ical-sync/route.ts`) ne refusent le tenant démo.

Scénario : un visiteur ouvre `/essayer`, ajoute une source `https://attaquant.example/big.ics` qui sert 2 Go commençant par `BEGIN:VCALENDAR`, puis clique « Synchroniser ». Le process Node manque de mémoire et plante. Tous les hôtels sont hors ligne, et c'est rejouable après chaque redémarrage.

Effets secondaires d'un gros flux, même sous la limite mémoire :
- une requête `INSERT … ON CONFLICT` par VEVENT (boucle `L98-119`) : 100 000 événements = 100 000 requêtes ;
- `notInArray(icalBlocks.uid, remoteUids)` (`L127-135`) dépasse la limite Postgres de 65 535 paramètres et lève une erreur.

Les vrais flux Airbnb/Booking pèsent quelques Ko (quelques centaines d'événements au plus).

## Correctif attendu (les deux parties)

### 1. Plafonner le téléchargement et le nombre d'événements (`lib/ical-sync.ts`)

- Constantes en tête : `MAX_ICS_BYTES = 2 * 1024 * 1024` et `MAX_ICS_EVENTS = 5000`, chacune avec un commentaire d'une ligne sur le pourquoi (un flux Airbnb fait quelques Ko).
- Remplacer `icsText = await res.text()` par une lecture en flux qui s'arrête dès que le plafond est dépassé. Par exemple :
  ```ts
  /** Corps texte, au plus `max` octets : au-delà, la connexion est coupée et une erreur levée. */
  async function readCapped(res: Response, max: number, controller: AbortController): Promise<string> {
    const len = Number(res.headers.get("content-length"));
    if (len > max) { controller.abort(); throw new Error("Calendrier trop gros"); }
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { controller.abort(); throw new Error("Calendrier trop gros"); }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf-8");
  }
  ```
  Ne pas faire confiance au seul `content-length` : un serveur peut mentir ou envoyer en chunked. Le compteur dans la boucle est le vrai garde.
- Après `parseICS`, si `vevents.length > MAX_ICS_EVENTS` : `throw new Error("Calendrier trop gros")` **avant** tout insert ou delete. Les blocs existants restent intacts, comme pour le garde HTML (`L84-86`).
- `icalErrorCategory` : ajouter `if (/trop gros/i.test(msg)) return "too_large";` pour que PostHog distingue ce cas.
- Ne pas changer le reste (redirections, anti-SSRF, garde `BEGIN:VCALENDAR`).

### 2. Garde démo (même modèle que les uploads de photos)

Modèle existant : `app/api/admin/hero-photo/route.ts:L42-46`.
- `app/api/admin/ical-sync/route.ts` (POST) : après `requireSession()`, `if (await isDemoTenant(tenantId)) return NextResponse.json({ error: "Désactivé en démo" }, { status: 403 });`
- `lib/actions/ical-sources.ts` `addIcalSource` : après `requireSession()`, `if (await isDemoTenant(tenantId)) return { error: "Désactivé en démo" };` (vérifier que la forme correspond au type `FormResult` de `lib/validation.ts` et que `IcalSourcesSection` affiche bien ce message).
- Ne pas garder `toggleIcalSource` / `deleteIcalSource` : la seule source seedée de la démo (`lib/demo-seed.ts:L261`) pointe vers airbnb.fr, sans danger, et le cron `demo-reset` la recrée.
- UI démo (optionnel, seulement si trivial) : si `app/admin/parametres/page.tsx` sait déjà qu'on est en démo (il importe `isDemoTenant`), désactiver le bouton « Synchroniser » et le formulaire d'ajout avec la même mention que les autres réglages bloqués en démo. Sinon, laisser le 403 et le message d'erreur.

## Tests

`e2e/admin/ical-sync.spec.ts` réutilise déjà un serveur HTTP local (`http.createServer`, `ICAL_ALLOW_PRIVATE=1` côté webServer exempte `localhost`). Y ajouter :
1. **Flux trop gros** : le serveur sert `BEGIN:VCALENDAR\r\n` suivi d'environ 3 Mo de remplissage (par exemple des lignes `X-PAD:` répétées) puis un VEVENT. Attendu : `POST /api/admin/ical-sync` répond 200 avec `errors: 1` (format actuel des résultats), et les blocs déjà importés de la source sont **conservés** (même assertion que le test HTML existant).
2. **Trop d'événements** : 5 001 VEVENTs minuscules (moins de 2 Mo). Attendu : `errors: 1`, blocs existants conservés, aucun nouveau bloc.
3. **Flux sans `content-length` (chunked) trop gros** : `res.write()` en boucle sans en-tête de longueur. Attendu : erreur, et le test finit en moins de 10 s (la connexion est bien coupée).
Remettre `body` à la valeur valide après chaque test, sinon les tests suivants du fichier cassent.

`e2e/admin/demo-guards.spec.ts` (connexion déjà en place avec un admin du tenant démo) :
4. `POST /api/admin/ical-sync` en démo → 403.
5. Ajout d'une source iCal en démo (via l'UI Paramètres, comme les autres gardes du fichier) → message « Désactivé en démo », et `SELECT count(*) FROM ical_sources WHERE tenant_id = demo` inchangé.
6. Contrôle : le tenant `test-tenant` peut toujours ajouter une source et synchroniser (déjà couvert ailleurs ? sinon un test court).

## Docs

- Obsidian `iCal Sync.md` : limites 2 Mo / 5 000 événements, et iCal désactivé en démo.
- Obsidian `Tests de non-régression.md` : les 5 nouveaux cas.

## Acceptance

- Un flux de plus de 2 Mo ou de plus de 5 000 événements est refusé sans rien effacer, et la mémoire du process ne dépasse jamais beaucoup plus de 2 Mo pour ce flux.
- Admin démo : impossible d'ajouter une source ou de lancer une synchro (403 ou message).
- `npx playwright test e2e/admin/ical-sync.spec.ts e2e/admin/demo-guards.spec.ts` est vert, et `tsc` est vert.

## Comments
Fichiers : `lib/ical-sync.ts` (`readCapped`, `MAX_ICS_BYTES`, `MAX_ICS_EVENTS`, catégorie `too_large`), `lib/actions/ical-sources.ts` (`addIcalSource` renvoie « Désactivé en démo »), `app/api/admin/ical-sync/route.ts` (403 en démo).
Tests ajoutés : `e2e/admin/ical-sync.spec.ts` (flux 3 Mo, 5 001 événements, chunked infini coupé < 10 s ; blocs conservés), `e2e/admin/demo-guards.spec.ts` (synchro 403, ajout refusé via l'UI sans ligne créée, contrôle test-tenant synchro 200).
Résultat : `ical-sync` + `demo-guards` 14/14 verts, tsc et eslint verts. Docs Obsidian : `iCal Sync.md`, `Tests de non-régression.md`.
Non fait : désactivation visuelle du bouton « Synchroniser » / du formulaire en démo (optionnel) ; le message d'erreur et le 403 suffisent.
