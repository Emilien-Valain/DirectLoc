# Emails envoyés à l'hôte au style de l'admin

Status: needs-triage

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
