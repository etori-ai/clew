import { postgresAppearanceStore, postgresCompanyAppearances } from '../modules/appearance/adapters/postgres';
import { appearanceUsecases } from '../modules/appearance/usecases';
import { clock } from './ambient';
import { companies } from './people';

/**
 * The installation's theme and logo (D98), and those a company has of its own (D169): rows in Postgres, read by every
 * browser and changed on Administration › Utseende. Which company a person belongs to is the people module's answer.
 */
export const appearance = appearanceUsecases({
  store: postgresAppearanceStore(),
  companies: postgresCompanyAppearances(),
  directory: companies,
  clock,
});
