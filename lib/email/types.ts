/** Données des emails voyageur (partagées par l'envoi et le rendu par monde). */
import type { TenantConfig } from "@/lib/tenant-context";

/** Ce que les messages personnalisés peuvent citer en plus du séjour ({voyageurs}, {lits}…). */
export type MessageContext = {
  guestFirstName?: string;
  roomInfo?: Record<string, string>;
  guestCount?: number;
  roomCapacity?: number;
  roomBeds?: number | null;
  /** Message propre à la chambre (rooms.email_message). */
  roomMessage?: string | null;
};

export type BookingEmailData = MessageContext & {
  guestName: string;
  guestEmail: string;
  roomName: string;
  checkIn: Date;
  checkOut: Date;
  nights: number;
  totalPrice: string;
  /** Lignes d'Extras (ADR-0010), déjà incluses dans `totalPrice`. */
  extras?: EmailExtraLine[];
  hotelName: string;
  config?: TenantConfig;
  tenantId: string;
};

export type EmailExtraLine = { label: string; quantity: number; unitPrice: number; total: number };


/** Une chambre du Dossier telle que l'email l'affiche. */
export type RoomEmailData = MessageContext & {
  roomName: string;
  /** Prix de la chambre, options incluses (« 270.00 »). */
  totalPrice: string;
  extras?: EmailExtraLine[];
};

/** Ce que tout email voyageur affiche autour de son contenu : en-tête, pied, Reply-To, salutation. */
export type GuestEmailHost = {
  guestName: string;
  /** Vide pour une saisie admin sans prénom : le nom complet sert alors. */
  guestFirstName?: string;
  guestEmail: string;
  hotelName: string;
  config?: TenantConfig;
  tenantId: string;
  /** Domaine du site de l'hôte (`tenants.domain`) : lien du pied d'email ; absent = pas de lien. */
  siteDomain?: string | null;
  /** Email du compte de l'hôte : Reply-To quand `config.email` est vide ; jamais affiché. */
  hostAccountEmail?: string | null;
};

/** Ce qu'un email par Dossier affiche : le séjour commun + une entrée par chambre non annulée. */
export type DossierEmailData = GuestEmailHost & {
  checkIn: Date;
  checkOut: Date;
  nights: number;
  rooms: RoomEmailData[];
  /** Somme des chambres listées. */
  totalPrice: string;
  /** Le Dossier a été payé en ligne (« Total payé ») ; sinon « Total du séjour ». */
  paidOnline?: boolean;
};
