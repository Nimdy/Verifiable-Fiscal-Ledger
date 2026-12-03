// A partial OCDS 1.1 release. Fields that were not supplied are omitted.
// USAspending is not itself an OCDS release. This mapping is a projection.

export type OcdsInput = {
  ocid: string;
  awardId: string;
  title: string | null;
  status: string | null;
  amount: string | null;
  currency: string | null;
  supplierName: string | null;
  supplierId: string | null;
};

export function ocdsRelease(input: OcdsInput): Record<string, unknown> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,160}$/.test(input.ocid)) throw new Error('bad ocid');
  const award: Record<string, unknown> = { id: input.awardId };
  if (input.title) award.title = input.title;
  if (input.status) award.status = input.status;
  if (input.amount && input.currency && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(input.amount) && /^[A-Z]{3}$/.test(input.currency)) {
    award.value = { amount: input.amount, currency: input.currency };
  }
  if (input.supplierName) {
    const supplier: Record<string, unknown> = { name: input.supplierName };
    if (input.supplierId) supplier.id = input.supplierId;
    award.suppliers = [supplier];
  }
  const release: Record<string, unknown> = {
    ocid: input.ocid,
    tag: ['award'],
    awards: [award],
  };
  if (input.supplierName) {
    const party: Record<string, unknown> = { name: input.supplierName, roles: ['supplier'] };
    if (input.supplierId) party.id = input.supplierId;
    release.parties = [party];
  }
  return release;
}

export function ocdsFromUsaAward(input: { internalId: string; piid: string | null; description: string | null; amount: string | null; supplier: string | null }): Record<string, unknown> {
  const compact = input.internalId.replace(/[^A-Za-z0-9.:-]/g, '').slice(0, 48);
  return ocdsRelease({
    ocid: `ocds-usa-${compact}`,
    awardId: input.piid ?? input.internalId.slice(0, 40),
    title: input.description,
    status: null,
    amount: input.amount,
    currency: input.amount ? 'USD' : null,
    supplierName: input.supplier,
    supplierId: null,
  });
}
