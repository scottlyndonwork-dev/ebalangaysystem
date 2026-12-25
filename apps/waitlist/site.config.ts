/**
 * Everything about the waitlist site that is not decided yet. Leave a value empty (or false) and
 * the site shows the safe fallback from the brief instead; `next build` lists every empty value.
 * Never put a guess here: what is set is shown to the public as fact.
 */
export interface TeamMember {
  name: string;
  /** Path under /public, e.g. /team/ana.jpg. */
  photo?: string;
  /** One line about them. */
  line: string;
}

export interface SiteConfig {
  /** Shown as written, e.g. "March 2027". Empty: "We'll text you when we open." */
  openingDate: string;
  /** Off: no price offer; the business benefits start with the free-plan fallback line. */
  foundingOfferEnabled: boolean;
  foundingOfferLimit: number;
  /** DTI sales promo permit number. Empty: no permit line. */
  promoPermitNumber: string;
  /** Off: no "we open first where..." lines; citywide wording instead. */
  openByBarangay: boolean;
  /** Barangay counts below this are not shown. */
  barangayCountMinimum: number;
  /** "later": supplier ordering is described as coming later; "" treats it as at opening. */
  supplierOrderingTag: 'later' | '';
  /** Off: no language switch, English only. */
  bisayaEnabled: boolean;
  /** Empty: the team line without names. */
  team: TeamMember[];
  facebookUrl: string;
  contactEmail: string;
  legalName: string;
  /** e.g. https://ebalangay.ph. Used for share links and share images. */
  siteUrl: string;
}

export const siteConfig: SiteConfig = {
  openingDate: '',
  foundingOfferEnabled: false,
  foundingOfferLimit: 100,
  promoPermitNumber: '',
  openByBarangay: true,
  barangayCountMinimum: 10,
  supplierOrderingTag: 'later',
  bisayaEnabled: false,
  team: [],
  facebookUrl: '',
  contactEmail: '',
  legalName: '',
  siteUrl: '',
};
