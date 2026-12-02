import { useCallback, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { StandaloneAction } from '@clew/contracts';
import { useToast } from '@clew/ui';
import { useEntityAction } from './entity-actions';
import { standaloneActionsQuery } from './queries';
import { errorMessage } from './query-policy';

/** Starting an action that stands by itself, about nobody; a source's refusal is said in the action dialog. */
export interface StandaloneActionStart {
  /**
   * Open the action dialog of the action named `capability`, as `GET /api/actions` lists it for the reader, or of the
   * action given whole from that list. Nothing is sent before the dialog's last button.
   */
  start: (action: string | StandaloneAction) => void;
  busy: boolean;
  /** The action dialog (D112 item 10); the page renders it wherever it renders the cards. */
  dialog: ReactNode;
}

/**
 * Starting an action that stands by itself, about nobody (the system design for entrances, section 3): what an
 * entrance's card calls with the capability it points at. It is the one path every action passes (`useEntityAction`,
 * with no subject): the action dialog asks what the action asks and says what will happen; its last button makes the
 * work item, a propose's draft with the answers (`POST /api/actions`) or an execute's with the human decision in it
 * (`POST /api/actions/decide`), and the work item opens on its own page with the page the card was on as its way back.
 * ✕, Esc and Avbryt send nothing and give the focus back to the card's button. An action the reader may no longer
 * start (switched off since the page was drawn) opens nothing and says so in a toast.
 */
export function useStandaloneAction(): StandaloneActionStart {
  const { start, busy, dialog } = useEntityAction();
  const client = useQueryClient();
  const toast = useToast();
  const open = useCallback(
    (action: string | StandaloneAction) => {
      if (typeof action !== 'string') return start(action, null);
      void client.fetchQuery(standaloneActionsQuery).then(
        ({ actions }) => {
          const found = actions.find(a => a.capability === action);
          if (found) start(found, null);
          else toast({ type: 'error', body: 'Åtgärden kan inte startas.' });
        },
        (error: unknown) => toast({ type: 'error', body: errorMessage(error, 'Åtgärden kunde inte läsas.') }),
      );
    },
    [client, start, toast],
  );
  return { start: open, busy, dialog };
}
