import { contractProblems, SourceAssistantsOutputSchema } from '@clew/contracts';
import { SourceToolsOutputSchema } from '@clew/contracts/tools';
import { WorkbenchChartSchema } from '@clew/contracts/workbench';
import { Value } from 'typebox/value';
import { workbenchReads, type ProfileReads } from './validation';

type Entry = { connector: ProfileReads; capability: { name: string } };

/**
 * Whether a capability is one of the three reads its connector's tools profile names (D179): kept apart from every
 * other capability as the installation's reads are (D119), so that a run's result, a declaration and a listing are
 * read only where Clew checks them against the profile.
 */
export const profileRead = ({ connector, capability }: Entry) =>
  (!!connector.tools &&
    (capability.name === connector.tools.list ||
      capability.name === connector.tools.describe ||
      capability.name === connector.tools.result)) ||
  // The workbench's three reads that are not drawn (D176 item 5): what a space holds, an inspection and a query.
  (!!connector.workbench &&
    (capability.name === connector.workbench.material ||
      capability.name === connector.workbench.inspect ||
      capability.name === connector.workbench.query));
/**
 * Whether a capability is one of the five reads its connector's workbench profile names (D176 item 5): never listed
 * where a person or a model finds reads (`capabilitiesFor`, `catalogueFor` and all that is drawn from them: the menu,
 * the views, the entrances' catalogue, a search, `Registry.tools`), and never reached by a connector's callback. Of
 * them `bars` and `lines` stay readable by name as the person, so a chart Clew drew under an answer is drawn again.
 */
export const workbenchRead = ({ connector, capability }: Entry) =>
  !!connector.workbench && workbenchReads(connector.workbench).includes(capability.name);
/** A `bars` or `lines` answer that says the query could not be drawn (D176 item 5): `{ problem }`, which has no series. */
export const chartProblem = ({ connector, capability }: Entry, output: unknown) =>
  !!connector.workbench &&
  (capability.name === connector.workbench.bars || capability.name === connector.workbench.lines) &&
  Value.Check(WorkbenchChartSchema, output) &&
  'problem' in output;

export function assistantListing(answer: unknown) {
  if (Value.Check(SourceAssistantsOutputSchema, answer)) return { rows: answer.assistants } as const;
  const problem = contractProblems(SourceAssistantsOutputSchema, answer, 1)[0];
  return {
    problem: `answer is not a SourceAssistantsOutput: ${problem?.path ?? '/'} ${problem?.message ?? ''}`.trim(),
  } as const;
}

export function toolListing(answer: unknown) {
  if (Value.Check(SourceToolsOutputSchema, answer)) return { rows: answer.tools } as const;
  const problem = contractProblems(SourceToolsOutputSchema, answer, 1)[0];
  return {
    problem: `listing is not a SourceToolsOutput: ${problem?.path ?? '/'} ${problem?.message ?? ''}`.trim(),
  } as const;
}
