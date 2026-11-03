/** RD2 (S4): the sponsor kinds - every supplier type except «مورد» (Vendor), which is the inventory's own page. */
export const SPONSOR_TYPES = ['DonorIndividual', 'DonorOrganisation', 'Government', 'Other'] as const;
export type SponsorType = (typeof SPONSOR_TYPES)[number];
