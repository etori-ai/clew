import type { Connector } from '@clew/connectors';
import { ASSISTANT_CONNECTOR } from '@clew/contracts';

/**
 * The connector of the assistant's own work items (D176 item 9): Clew's core, kind `core`, with no capability. A
 * reminder the assistant set, and what a standing task answered, come to the person as a work item of this connector,
 * with no `sourceAuthorization`, so the stream's read boundary (`visibleThread`) shows it to its owner for as long as
 * this connector is visible to them, whatever unit or role they move to. It is registered among the internal providers
 * (`connectors/registry.ts`), with no row on Administration › Anslutna system and nothing an administrator switches
 * off: a reminder or a standing task is the person's own, set in their own conversation, and Clew brings it to them
 * while they have access. Its two areas are what Att göra's "System" menu and a card's mark name the items by. Its id
 * is the contracts' `ASSISTANT_CONNECTOR`, which the browser also reads.
 */
export const OWN_CONNECTOR = ASSISTANT_CONNECTOR;
/** The source a reminder's or a standing task's work item names, as the person knows the assistant. */
export const OWN_SOURCE = 'Fråga AI';
export const REMINDER_AREA = 'paminnelser';
/** The area of what a standing task ("uppdrag") answered. */
export const TASK_AREA = 'uppdrag';
export const ownConnector = (): Connector => ({
  id: OWN_CONNECTOR,
  kind: 'core',
  source: OWN_SOURCE,
  areas: [
    {
      id: REMINDER_AREA,
      title: 'Påminnelser',
      roles: ['manager', 'employee'],
      standing: [],
      schedules: [],
      icon: 'bell',
    },
    {
      id: TASK_AREA,
      title: 'Uppdrag',
      roles: ['manager', 'employee'],
      standing: [],
      schedules: [],
      icon: 'clock',
    },
  ],
  capabilities: [],
});
