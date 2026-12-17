# Emails envoyés à l'hôte au style de l'admin

Status: done

Issue ouverte par la décision 9 de `.scratch/emails-voyageur/PRD.md`. Les emails voyageur ont désormais le style du site (ADR-0015). Les emails destinés à l'hôte et à l'opérateur gardent l'ancien `renderEmailLayout` de `lib/email.ts`, aux couleurs du site de l'hôte. Pourtant, l'hôte connaît l'admin DirectLoc, pas le site tel que ses voyageurs le voient.

## Emails concernés (`lib/email.ts`)
- `sendAdminNotification` : nouvelle réservation ;
- `sendPaidAfterCancellationAlert` ;
- `sendNetworkNotice` et `sendNetworkMonthlyReport` (Réseau) ;
- `sendEmailBouncedAlert` ;
- `sendIcalConflictAlert` et `sendIcalSyncBrokenAlert` ;
- `sendDisputeAlert` ;
- `sendPasswordResetEmail` ;
- `sendCallbackRequest` (destiné à l'opérateur).

## À décider (triage)
- Style : celui de l'admin (DESIGN.md, palette admin) ou un style DirectLoc neutre ?
- Réutiliser le socle `lib/email/`, avec un monde « admin » hors du registre des templates et du contenu en blocs ? On garderait ainsi une seule mécanique de rendu et on supprimerait `renderEmailLayout`.
- Mêmes règles de délivrabilité que les emails voyageur : polices système, aucune ressource externe, version texte propre, objets inchangés (`lib/email-kinds.ts`).

## Comments

**2026-12-17, triage puis implémentation.** Décisions :
1. Style de l'admin (lin, carte blanche, encre, bouton forêt #2A5C40, titre d'alerte #B91C1C), polices système.
2. En-tête : carré terracotta « D » + « DirectLoc », nom de l'établissement dessous ; pied « Email envoyé par DirectLoc » + lien vers l'admin.
3. Module à part (`lib/email/host.ts` + `host-content.ts`), pas un monde ; `renderHostEmail(kind, data)` pur ; `renderEmailLayout` supprimé.
4. Plus de paramètre `config` dans ces envois.
5. Un bouton vers l'admin dans chaque alerte où l'identifiant est connu (`adminOrigin`, `lib/admin-url.ts`).
6. Objets inchangés, les 11 emails migrés (rappel opérateur et mot de passe compris).
7. Tests unitaires `e2e/unit/host-emails.spec.ts` ; E2E adaptés ; Obsidian à jour.
