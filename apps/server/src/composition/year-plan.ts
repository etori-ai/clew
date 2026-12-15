import { postgresYearPlanDirectory, postgresYearPlanStore } from '../modules/yearplan/adapters/postgres';
import { yearPlanUsecases } from '../modules/yearplan/usecases';
import { clock, ids } from './ambient';

/** The year plan (D168): one table in Postgres, read by a manager's Hem and year and written on Administration › Årshjul. */
export const yearPlan = yearPlanUsecases({
  store: postgresYearPlanStore(),
  directory: postgresYearPlanDirectory(),
  clock,
  ids,
});
