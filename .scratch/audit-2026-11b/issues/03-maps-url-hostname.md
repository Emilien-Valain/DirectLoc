# googleMapsUrl : contrôle par `includes`

Status: resolved — https obligatoire + hostname exact (google.<tld>, goo.gl, maps.app.goo.gl)
Fichiers : `lib/validation.ts:436-452`

## Problème
`hostname.includes("google")` accepte `google.evil.tld`, `notgoogle.com`… Lien piégé possible sur le bouton « Itinéraire » (démo ouverte à tous).

## Correctif attendu
`https:` obligatoire + hostname exact : `/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/`, `maps.app.goo.gl`, `goo.gl`.

## Tests
Unit (`e2e/unit/`) : accepte `https://www.google.com/maps/...`, `https://maps.google.fr/...`, `https://maps.app.goo.gl/x` ; refuse `https://google.evil.tld`, `https://notgoogle.com`, `http://maps.google.com`, `javascript:...`.


## Comments
- Touché : `lib/validation.ts` (`isGoogleMapsHost`).
- Tests : `e2e/unit/maps-url.spec.ts` (unit, passent).
- Pas d'E2E requis.
