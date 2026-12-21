import type { CompanyDirectory } from '../apps/server/src/modules/appearance/ports';

/** Two companies of the organisation `poc`, as the appearance's use cases ask for them (D169): each unit and the one above it. */
const ABOVE: Record<string, string | null> = {
  'unit-kommun': null,
  'unit-it': 'unit-kommun',
  'unit-energi': null,
  'unit-elnat': 'unit-energi',
  'unit-elnat-jour': 'unit-elnat',
};
export const companyDirectory: CompanyDirectory = {
  companies: async organisationId =>
    organisationId === 'poc'
      ? [
          { unitId: 'unit-energi', unitLabel: 'Energibolaget' },
          { unitId: 'unit-kommun', unitLabel: 'Kommunen' },
        ]
      : [],
  async companyOf(organisationId, unitId) {
    if (organisationId !== 'poc') return null;
    let at = unitId;
    for (let above = ABOVE[at]; above !== null; above = ABOVE[at]) {
      if (above === undefined) return null;
      at = above;
    }
    return at;
  },
};
