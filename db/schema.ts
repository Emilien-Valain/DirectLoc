import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  decimal,
  index,
  uniqueIndex,
  unique,
  primaryKey,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { InvoiceSnapshot } from "@/lib/invoice-snapshot";

// ─── TENANTS ────────────────────────────────────────────────────────────────

/** Niveau des conditions d'annulation (lib/legal-documents.ts). `custom` = texte libre de l'hôte. */
export const cancellationLevelEnum = pgEnum("cancellation_level", ["flexible", "moderate", "strict", "custom"]);

/** Régime de TVA du vendeur (factures) : franchise en base (art. 293 B du CGI) ou assujetti. NULL sur le tenant = non renseigné. */
export const vatRegimeEnum = pgEnum("vat_regime", ["franchise", "assujetti"]);

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    domain: text("domain").unique(),
    config: jsonb("config").notNull().default({}),
    stripeAccountId: text("stripe_account_id"),
    // ── Documents légaux (lib/legal-documents.ts) ──
    // Identité de l'exploitant, reprise dans les modèles (mentions légales, CGV, confidentialité).
    legalName: text("legal_name"),
    legalForm: text("legal_form"),
    siret: text("siret"),
    publicationDirector: text("publication_director"),
    mediator: text("mediator"),
    cancellationLevel: cancellationLevelEnum("cancellation_level").notNull().default("moderate"),
    // Textes modifiés par l'hôte ; NULL = le modèle, rempli à l'affichage avec les infos du tenant.
    cancellationText: text("cancellation_text"),
    cgvText: text("cgv_text"),
    legalNoticeText: text("legal_notice_text"),
    privacyText: text("privacy_text"),
    // NULL = pas encore publiés : le site affiche des pages minimales, rien n'est accepté au paiement.
    legalPublishedAt: timestamp("legal_published_at"),
    // ── Facturation (PRD facturation) : identité du vendeur sur les factures ──
    // Adresse du siège (≠ adresse de l'établissement dans `config`).
    legalAddress: text("legal_address"),
    vatRegime: vatRegimeEnum("vat_regime"),
    // N° de TVA intracommunautaire ; requis si assujetti. Jamais fourni par Stripe.
    vatNumber: text("vat_number"),
    // false = l'hôte facture avec son propre logiciel : DirectLoc n'émet rien.
    invoicingEnabled: boolean("invoicing_enabled").notNull().default(true),
    // Taux de TVA (%) de l'hébergement ; sert aux factures des assujettis (et à la taxe de séjour en %).
    accommodationVatRate: decimal("accommodation_vat_rate", { precision: 5, scale: 2 }).notNull().default("10"),
    // Démo de prospect (lib/preview.ts, slug `apercu-…`) : supprimée après cette date. NULL = vrai hôtel.
    demoExpiresAt: timestamp("demo_expires_at"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [index("tenants_domain_idx").on(table.domain)],
);

// ─── USERS (Better Auth — admins) ────────────────────────────────────────────
// IDs gérés par Better Auth (text/nanoid, pas uuid)
// Les champs emailVerified, image, updatedAt sont requis par Better Auth

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ─── AUTH — Sessions ──────────────────────────────────────────────────────────

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

// ─── AUTH — Accounts ──────────────────────────────────────────────────────────

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ─── AUTH — Verifications ────────────────────────────────────────────────────

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ─── USER ↔ TENANT (many-to-many) ────────────────────────────────────────────
// Permet à un admin de gérer plusieurs tenants (hôtels).

export const userTenants = pgTable(
  "user_tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("admin"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    unique("user_tenants_user_tenant_unique").on(table.userId, table.tenantId),
    index("user_tenants_user_idx").on(table.userId),
    index("user_tenants_tenant_idx").on(table.tenantId),
  ],
);

// ─── PROPERTIES ──────────────────────────────────────────────────────────────

export const properties = pgTable("properties", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id),
  name: text("name").notNull(),
  description: text("description"),
  address: text("address"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── ROOMS ───────────────────────────────────────────────────────────────────

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    pricePerNight: decimal("price_per_night", {
      precision: 10,
      scale: 2,
    }).notNull(),
    capacity: integer("capacity").notNull().default(2),
    // Nombre de lits ; null = non renseigné (une option « par lit » se borne alors à la capacité).
    beds: integer("beds"),
    // Message ajouté aux emails de confirmation et de rappel de cette chambre (variables {client}…).
    emailMessage: text("email_message"),
    // Infos pratiques [{ key, label, value }] (étage, code, wifi, infos libres) → variables {etage}… (lib/room-info.ts).
    info: jsonb("info").notNull().default([]),
    photos: jsonb("photos").notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
  },
  // Unique par tenant : /chambres/[slug] doit désigner une seule chambre
  (table) => [uniqueIndex("rooms_slug_tenant_idx").on(table.tenantId, table.slug)],
);

// ─── DOSSIERS ────────────────────────────────────────────────────────────────
// Un séjour réservé en une fois : une ou plusieurs réservations (une par chambre),
// mêmes dates, même voyageur, un seul paiement (ADR-0012). Le voyageur et les dates
// sont aussi recopiés sur chaque réservation, que lisent listes, emails et PDF.

export const dossiers = pgTable(
  "dossiers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    checkIn: timestamp("check_in").notNull(),
    checkOut: timestamp("check_out").notNull(),
    guestName: text("guest_name").notNull(),
    guestFirstName: text("guest_first_name").notNull().default(""),
    guestLastName: text("guest_last_name").notNull().default(""),
    guestEmail: text("guest_email").notNull(),
    guestPhone: text("guest_phone"),
    guestAddress: text("guest_address"),
    guestCountry: text("guest_country"),
    // Facture au nom d'une société (NULL = particulier, facturé au nom du voyageur). Modifiable
    // tant qu'aucune facture n'est émise ; la facture en garde un instantané.
    billingCompany: text("billing_company"),
    billingAddress: text("billing_address"),
    billingVatNumber: text("billing_vat_number"),
    // Marqueurs des emails automatiques : un email par Dossier, réservé par UPDATE … WHERE … IS NULL.
    reminderSentAt: timestamp("reminder_sent_at"),
    thankYouSentAt: timestamp("thank_you_sent_at"),
    // Preuve d'acceptation au paiement (litiges) : texte exact des conditions d'annulation et des CGV
    // publiées au moment du paiement. NULL si l'établissement n'avait rien publié.
    cancellationLevel: cancellationLevelEnum("cancellation_level"),
    acceptedCancellationText: text("accepted_cancellation_text"),
    acceptedCgvText: text("accepted_cgv_text"),
    termsAcceptedAt: timestamp("terms_accepted_at"),
    // Voisin qui a renvoyé ce voyageur (Réseau des Voisins, ADR-0013) ; NULL = réservation directe.
    referredByTenantId: uuid("referred_by_tenant_id").references(() => tenants.id),
    // Emails du réseau (Voisin + envoyeur) envoyés pour ce Dossier attribué : une seule fois,
    // réservé par UPDATE … WHERE network_notified_at IS NULL (webhook rejoué, saisie admin).
    networkNotifiedAt: timestamp("network_notified_at"),
    // Lien de paiement envoyé par l'admin (/payer/<token>) : NULL = jamais envoyé. Le token ne
    // change plus une fois créé (renvoyer le lien = même URL).
    paymentLinkToken: text("payment_link_token").unique(),
    paymentLinkSentAt: timestamp("payment_link_sent_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("dossiers_tenant_idx").on(table.tenantId)],
);

// ─── EMAILS REFUSÉS (webhook Resend `email.bounced`) ─────────────────────────
// Un email au voyageur refusé par sa messagerie : bandeau sur la fiche Dossier, bloc sur l'accueil.
// Une ligne par (Dossier, type d'email) : un nouveau refus du même email la met à jour. Supprimée
// quand l'hôte le renvoie avec succès ou le marque comme traité (pas d'historique).

export const emailBounces = pgTable(
  "email_bounces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    dossierId: uuid("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    // Type d'email (lib/email-kinds.ts) : confirmation, reminder, invoice… ; « other » si non reconnu.
    kind: text("kind").notNull(),
    subject: text("subject").notNull().default(""),
    // Réponse du serveur destinataire (« 550 5.7.1 … LPN007_510 »).
    reason: text("reason"),
    // Refus ponctuel (filtre anti-spam) plutôt qu'adresse inexistante.
    transient: boolean("transient").notNull().default(false),
    bouncedAt: timestamp("bounced_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_bounces_dossier_kind_uniq").on(table.dossierId, table.kind),
    index("email_bounces_tenant_idx").on(table.tenantId),
  ],
);

// ─── REFERRALS (Renvois du Réseau des Voisins) ───────────────────────────────
// Un clic « aller chez ce Voisin » : aucune donnée voyageur, seulement le séjour cherché.

export const referralKindEnum = pgEnum("referral_kind", ["full", "shared"]);

export const referrals = pgTable(
  "referrals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromTenantId: uuid("from_tenant_id")
      .notNull()
      .references(() => tenants.id),
    toTenantId: uuid("to_tenant_id")
      .notNull()
      .references(() => tenants.id),
    checkIn: timestamp("check_in").notNull(),
    checkOut: timestamp("check_out").notNull(),
    guestCount: integer("guest_count").notNull(),
    kind: referralKindEnum("kind").notNull(),
    // Partage d'un groupe : le Dossier de l'hôte qui envoie (vérifié par /voisin : même tenant,
    // mêmes dates) et celui du Voisin, relié à sa confirmation. Ids internes, jamais affichés à
    // l'autre tenant. `shareNotifiedAt` : échange nom + téléphone des deux hôtes, une seule fois.
    fromDossierId: uuid("from_dossier_id").references(() => dossiers.id, { onDelete: "set null" }),
    toDossierId: uuid("to_dossier_id").references(() => dossiers.id, { onDelete: "set null" }),
    shareNotifiedAt: timestamp("share_notified_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("referrals_from_idx").on(table.fromTenantId),
    index("referrals_to_idx").on(table.toTenantId),
    // Un Dossier du Voisin est relié à un seul Renvoi partagé.
    uniqueIndex("referrals_to_dossier_uniq").on(table.toDossierId),
  ],
);

/**
 * Bilan mensuel du réseau (issue reseau-voisins/05) : une ligne par tenant et par mois envoyé
 * (`month` = "YYYY-MM"). Réservée par INSERT … ON CONFLICT DO NOTHING avant l'envoi : un cron rejoué n'envoie pas deux fois.
 */
export const networkReports = pgTable(
  "network_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("network_reports_tenant_month_uniq").on(table.tenantId, table.month)],
);

// ─── BOOKINGS ────────────────────────────────────────────────────────────────

export const bookingStatusEnum = pgEnum("booking_status", [
  "pending",
  "confirmed",
  "cancelled",
  "completed",
]);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // Toute réservation appartient à un Dossier, même seule (ADR-0012).
    dossierId: uuid("dossier_id")
      .notNull()
      .references(() => dossiers.id),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id),
    checkIn: timestamp("check_in").notNull(),
    checkOut: timestamp("check_out").notNull(),
    totalPrice: decimal("total_price", { precision: 10, scale: 2 }).notNull(),
    status: bookingStatusEnum("status").notNull().default("pending"),
    // Nom affiché = prénom + nom, recomposé à chaque écriture (listes, emails, recherche).
    guestName: text("guest_name").notNull(),
    // Prénom facultatif (saisie admin) ; réservations antérieures découpées au premier espace.
    guestFirstName: text("guest_first_name").notNull().default(""),
    guestLastName: text("guest_last_name").notNull().default(""),
    guestEmail: text("guest_email").notNull(),
    guestPhone: text("guest_phone"),
    // Adresse postale (obligatoire sur le site public, absente des saisies manuelles anciennes).
    guestAddress: text("guest_address"),
    // Pays de résidence, code ISO 3166-1 alpha-2 (fiche de police des voyageurs étrangers).
    guestCountry: text("guest_country"),
    guestCount: integer("guest_count").notNull().default(1),
    // Dont mineurs (−18 ans), exonérés de taxe de séjour (ADR-0011) ; ≤ guestCount.
    childCount: integer("child_count").notNull().default(0),
    notes: text("notes"),
    source: text("source").notNull().default("direct"),
    // Règlement hors ligne (saisie manuelle) marqué par l'hôte ; le paiement en ligne vit dans `payments`.
    paidAt: timestamp("paid_at"),
    reminderSentAt: timestamp("reminder_sent_at"),
    thankYouSentAt: timestamp("thank_you_sent_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("bookings_room_dates_idx").on(
      table.roomId,
      table.checkIn,
      table.checkOut,
    ),
    index("bookings_tenant_idx").on(table.tenantId),
    index("bookings_dossier_idx").on(table.dossierId),
  ],
);

// ─── EXTRAS ──────────────────────────────────────────────────────────────────
// Options payantes du catalogue (petit-déj, linge…), toutes chambres ou certaines (ADR-0010).

export const extraUnitEnum = pgEnum("extra_unit", [
  "per_stay",
  "per_night",
  "per_guest",
  "per_guest_night",
  // Quantité = lits choisis par le client (≤ lits de la chambre), pas dérivée du séjour.
  "per_bed",
]);

export const extras = pgTable(
  "extras",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    label: text("label").notNull(),
    description: text("description"),
    price: decimal("price", { precision: 10, scale: 2 }).notNull(),
    unit: extraUnitEnum("unit").notNull(),
    // Taux de TVA (%), recopié sur les lignes de réservation ; sans effet pour un vendeur en franchise.
    vatRate: decimal("vat_rate", { precision: 5, scale: 2 }).notNull().default("10"),
    // « Par séjour » : nombre que le client peut choisir (2 paniers…) ; NULL ou 1 = pas de choix.
    // Les autres unités sont bornées par le séjour (nuits, voyageurs, lits).
    maxQuantity: integer("max_quantity"),
    // Chambres qui proposent l'option ; vide = toutes. Pas de FK, comme `fees.roomIds`.
    roomIds: uuid("room_ids").array().notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("extras_tenant_idx").on(table.tenantId)],
);

// ─── FEES ────────────────────────────────────────────────────────────────────
// Frais obligatoires (ménage, frais de dossier…), appliqués d'office (ADR-0011).

export const fees = pgTable(
  "fees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    label: text("label").notNull(),
    price: decimal("price", { precision: 10, scale: 2 }).notNull(),
    unit: extraUnitEnum("unit").notNull(),
    // Taux de TVA (%), recopié sur les lignes de réservation ; sans effet pour un vendeur en franchise.
    vatRate: decimal("vat_rate", { precision: 5, scale: 2 }).notNull().default("10"),
    // Chambres concernées ; vide = toutes. Pas de FK : un id de chambre supprimée ne matche plus rien.
    roomIds: uuid("room_ids").array().notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("fees_tenant_idx").on(table.tenantId)],
);

// Tout ce qui s'ajoute à l'hébergement d'une réservation (ADR-0010, ADR-0011) :
// Extras, Fees et taxe de séjour, copiés (libellé, unité, prix) à l'admission.
// `totalPrice` = hébergement + Σ total. Quantité dérivée du séjour, ou du nombre choisi (`chosen`, borné).
export const bookingLineKindEnum = pgEnum("booking_line_kind", ["extra", "fee", "tax"]);

export const bookingLines = pgTable(
  "booking_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    kind: bookingLineKindEnum("kind").notNull(),
    // Extra ou Fee d'origine (pas de FK : polymorphe, et la copie survit à sa suppression).
    sourceId: uuid("source_id"),
    label: text("label").notNull(),
    unit: extraUnitEnum("unit").notNull(),
    unitPrice: decimal("unit_price", { precision: 10, scale: 2 }).notNull(),
    // Taux de TVA (%) copié de l'Extra / du Fee à l'admission (instantané, ADR-0010/0011) ; NULL pour la taxe de séjour (hors champ TVA).
    vatRate: decimal("vat_rate", { precision: 5, scale: 2 }),
    // Nombre choisi : nuits, personnes ou lits du séjour, ou paniers (par séjour) ; NULL = tout
    // le séjour (suit une modification des dates ou des voyageurs). Voir lib/extras.ts.
    chosen: integer("chosen"),
    quantity: integer("quantity").notNull(),
    total: decimal("total", { precision: 10, scale: 2 }).notNull(),
    // Fee ou taxe retirés par l'admin : ligne gardée à 0 € (export de la taxe).
    exempt: boolean("exempt").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [index("booking_lines_booking_idx").on(table.bookingId)],
);

// ─── PAYMENTS ────────────────────────────────────────────────────────────────

// Paiement en ligne d'un Dossier entier (toutes ses chambres, ADR-0012).
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    dossierId: uuid("dossier_id")
      .notNull()
      .references(() => dossiers.id),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentId: text("stripe_payment_id").unique(),
    // Compte connecté qui a encaissé (direct charge) ; null = démo (plateforme) ou paiement antérieur à la colonne.
    stripeAccountId: text("stripe_account_id"),
    amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("eur"),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [index("payments_dossier_idx").on(table.dossierId)],
);

// ─── REFUNDS ────────────────────────────────────────────────────────────────
// Remboursement d'un paiement en ligne (lib/refunds.ts). Le paiement reste `paid` : l'argent
// encaissé net = payé − remboursements non échoués (dossierMoney).

/** `pending` = en cours chez Stripe ; `succeeded` = effectué ; `failed` = échoué (rien n'est parti). */
export const refundStatusEnum = pgEnum("refund_status", ["pending", "succeeded", "failed"]);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    dossierId: uuid("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    // Chambre dont l'annulation a déclenché le remboursement (NULL : remboursement du Dossier).
    bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
    reason: text("reason"),
    status: refundStatusEnum("status").notNull().default("pending"),
    stripeRefundId: text("stripe_refund_id").unique(),
    // Une soumission de formulaire = une clé : un double clic ne rembourse pas deux fois.
    idempotencyKey: text("idempotency_key").notNull().unique(),
    failureReason: text("failure_reason"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("refunds_dossier_idx").on(table.dossierId)],
);

// Litige (chargeback) sur un paiement en ligne, reçu par webhook `charge.dispute.*` (lib/disputes.ts).
// `status` = statut Stripe tel quel (needs_response, under_review, won, lost, warning_*…). Perdu :
// le montant compte comme remboursé dans l'encaissé net. Le statut des réservations ne bouge jamais.
export const disputes = pgTable(
  "disputes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    dossierId: uuid("dossier_id")
      .notNull()
      .references(() => dossiers.id, { onDelete: "cascade" }),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    stripeDisputeId: text("stripe_dispute_id").notNull().unique(),
    amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
    // Code Stripe (fraudulent, product_not_received…) ; traduit à l'affichage.
    reason: text("reason").notNull(),
    status: text("status").notNull(),
    evidenceDueBy: timestamp("evidence_due_by"),
    // Brouillon des preuves texte (clés = champs evidence Stripe), enregistré dans l'app.
    evidence: jsonb("evidence").notNull().default({}),
    submittedAt: timestamp("submitted_at"),
    // Email d'alerte aux admins : une seule fois, réservé par UPDATE … WHERE alerted_at IS NULL.
    alertedAt: timestamp("alerted_at"),
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("disputes_dossier_idx").on(table.dossierId)],
);

// ─── INVOICES (Factures et avoirs, ADR-0014) ─────────────────────────────────
// Émises au nom du tenant, une facture par Dossier ; l'instantané (`snapshot`) porte tout ce que
// le PDF affiche et ne change plus jamais. Jamais supprimées (conservation 10 ans) : FK sans cascade.

export const invoiceKindEnum = pgEnum("invoice_kind", ["invoice", "credit_note"]);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    dossierId: uuid("dossier_id")
      .notNull()
      .references(() => dossiers.id),
    kind: invoiceKindEnum("kind").notNull(),
    // « F-2026-0001 » / « A-2026-0001 » ; unique par tenant.
    number: text("number").notNull(),
    // Rang dans la séquence (tenant, kind, demo), sans trou.
    seq: integer("seq").notNull(),
    // Avoir : la facture qu'il annule (tout ou partie). NULL pour une facture.
    creditsInvoiceId: uuid("credits_invoice_id").references((): AnyPgColumn => invoices.id),
    // Avoir automatique : le remboursement (ou le litige perdu) qui l'a déclenché. Unique : un
    // webhook rejoué ne crée jamais un second avoir pour le même mouvement (issue Facturation 05).
    refundId: uuid("refund_id").references(() => refunds.id, { onDelete: "set null" }),
    disputeId: uuid("dispute_id").references(() => disputes.id, { onDelete: "set null" }),
    // Facture totalement créditée par ses avoirs (posé par l'avoir qui solde) : le Dossier peut
    // recevoir une nouvelle facture. Seule colonne d'une facture qui change après émission ;
    // l'instantané, lui, reste figé (ADR-0014).
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    // Instantané figé (lib/invoices.ts, `InvoiceSnapshot`) : vendeur, acheteur, lignes, totaux par taux.
    snapshot: jsonb("snapshot").$type<InvoiceSnapshot>().notNull(),
    // Hôtel démo : séquence à part, filigrane « SPÉCIMEN », jamais exportée.
    demo: boolean("demo").notNull().default(false),
  },
  (table) => [
    uniqueIndex("invoices_tenant_number_uniq").on(table.tenantId, table.number),
    // Une seule facture en vigueur par Dossier (une facture annulée par avoir peut être remplacée) ;
    // les avoirs, eux, peuvent être plusieurs.
    uniqueIndex("invoices_dossier_active_invoice_uniq")
      .on(table.dossierId)
      .where(sql`${table.kind} = 'invoice' AND ${table.cancelledAt} IS NULL`),
    uniqueIndex("invoices_refund_uniq").on(table.refundId).where(sql`${table.refundId} IS NOT NULL`),
    uniqueIndex("invoices_dispute_uniq").on(table.disputeId).where(sql`${table.disputeId} IS NOT NULL`),
    index("invoices_tenant_issued_idx").on(table.tenantId, table.issuedAt),
    index("invoices_credits_idx").on(table.creditsInvoiceId),
    // Facture : ni facture d'origine ni mouvement. Avoir : toujours rattaché à une facture, jamais « annulé ».
    check(
      "invoices_kind_credits_check",
      sql`(${table.kind} = 'invoice' AND ${table.creditsInvoiceId} IS NULL AND ${table.refundId} IS NULL AND ${table.disputeId} IS NULL)
        OR (${table.kind} = 'credit_note' AND ${table.creditsInvoiceId} IS NOT NULL AND ${table.cancelledAt} IS NULL)`,
    ),
  ],
);

// Compteur de numérotation : une ligne par (tenant, kind, demo), incrémentée par
// INSERT … ON CONFLICT DO UPDATE … RETURNING dans la transaction d'émission (verrou de ligne).
export const invoiceCounters = pgTable(
  "invoice_counters",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    kind: invoiceKindEnum("kind").notNull(),
    demo: boolean("demo").notNull().default(false),
    last: integer("last").notNull(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.kind, table.demo] })],
);

// ─── ICAL SOURCES ────────────────────────────────────────────────────────────

export const icalSources = pgTable("ical_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id),
  roomId: uuid("room_id")
    .notNull()
    .references(() => rooms.id),
  name: text("name").notNull(),
  url: text("url").notNull(),
  lastSyncAt: timestamp("last_sync_at"),
  // Catégorie du dernier échec (jamais le message brut ni l'URL) ; null après un succès.
  lastError: text("last_error"),
  failureCount: integer("failure_count").notNull().default(0),
  // Email « synchro en panne » envoyé pour la panne en cours ; null après un succès ou une réactivation.
  alertedAt: timestamp("alerted_at"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── ICAL BLOCKS ─────────────────────────────────────────────────────────────

export const icalBlocks = pgTable(
  "ical_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => icalSources.id),
    uid: text("uid").notNull(),
    summary: text("summary"),
    start: timestamp("start").notNull(),
    end: timestamp("end").notNull(),
    // Dernière réservation directe signalée en conflit avec ce bloc (pas de FK : simple anti-doublon d'alerte).
    alertedBookingId: uuid("alerted_booking_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    unique().on(table.sourceId, table.uid),
    index("ical_blocks_room_dates_idx").on(
      table.roomId,
      table.start,
      table.end,
    ),
  ],
);

// ─── MANUAL BLOCKS ──────────────────────────────────────────────────────────
// Blocages manuels de dates (une, plusieurs ou toutes les chambres)

export const manualBlocks = pgTable(
  "manual_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // Chambres visées ; vide = toutes. Pas de FK : un id de chambre supprimée ne matche plus rien.
    roomIds: uuid("room_ids").array().notNull().default([]),
    startDate: timestamp("start_date").notNull(),
    endDate: timestamp("end_date").notNull(),
    recurring: boolean("recurring").notNull().default(false),
    recurrenceType: text("recurrence_type"), // "weekly"
    recurrenceDays: jsonb("recurrence_days").default([]), // [0..6] (0=dimanche)
    recurrenceUntil: timestamp("recurrence_until"), // NULL = indéfini
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("manual_blocks_tenant_idx").on(table.tenantId),
    index("manual_blocks_dates_idx").on(table.startDate, table.endDate),
  ],
);

// ─── BOOKING RULES ──────────────────────────────────────────────────────────
// Règles de réservation (une, plusieurs ou toutes les chambres)

export const bookingRules = pgTable(
  "booking_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // Chambres visées ; vide = toutes. Pas de FK : un id de chambre supprimée ne matche plus rien.
    roomIds: uuid("room_ids").array().notNull().default([]),
    validFrom: timestamp("valid_from"), // NULL = toute l'année
    validTo: timestamp("valid_to"),
    minStay: integer("min_stay"), // nuits minimum
    maxStay: integer("max_stay"), // nuits maximum
    allowedCheckInDays: jsonb("allowed_check_in_days"), // [0..6] ou NULL = tous
    allowedCheckOutDays: jsonb("allowed_check_out_days"), // [0..6] ou NULL = tous
    priority: integer("priority").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("booking_rules_tenant_idx").on(table.tenantId),
    index("booking_rules_validity_idx").on(table.validFrom, table.validTo),
  ],
);

// ─── PRICING RULES ──────────────────────────────────────────────────────────
// Tarification dynamique (global % ou override chambre prix fixe)

export const pricingRules = pgTable(
  "pricing_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // Chambres visées ; vide = toutes. Pas de FK : un id de chambre supprimée ne matche plus rien.
    roomIds: uuid("room_ids").array().notNull().default([]),
    // Règles créées ensemble « une valeur par chambre » : même nom, période et jours, une
    // chambre chacune. Affichées, modifiées, activées et supprimées d'un bloc. NULL = seule.
    groupId: uuid("group_id"),
    name: text("name").notNull(), // "Haute saison", "Week-end", etc.
    validFrom: timestamp("valid_from"), // NULL = toute l'année
    validTo: timestamp("valid_to"),
    daysOfWeek: jsonb("days_of_week"), // [0..6] ou NULL = tous les jours
    fixedPrice: decimal("fixed_price", { precision: 10, scale: 2 }), // prix fixe par nuit
    percentageModifier: decimal("percentage_modifier", {
      precision: 6,
      scale: 2,
    }), // ex: 30.00 = +30%, -15.00 = -15%
    priority: integer("priority").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("pricing_rules_tenant_idx").on(table.tenantId),
    index("pricing_rules_validity_idx").on(table.validFrom, table.validTo),
  ],
);
