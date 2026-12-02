import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { StandaloneAction } from '@clew/contracts';
import { useEntityAction } from './entity-actions';
import { standaloneActionsQuery } from './queries';
import { errorMessage } from './query-policy';

/** Said under an action's card when the reader may no longer start it: switched off, or no longer theirs. */
export const NOT_STARTABLE = 'Åtgärden går inte att starta längre.';
/** Said under an action's card when the actions the reader may start could not be read. */
export const NOT_READ = 'Åtgärden kunde inte läsas. Försök igen.';

/** Starting an action that stands by itself, about nobody; a source's refusal is said in the action dialog. */
export interface StandaloneActionStart {
  /**
   * Open the action dialog of the action named `capability`, as `GET /api/actions` lists it for the reader, or of the
   * action given whole from that list. Nothing is sent before the dialog's last button.
   */
  start: (action: string | StandaloneAction) => void;
  busy: boolean;
  /** The action whose list is being read before its dialog opens, by capability: its card shows that it is busy. */
  reading: string | null;
  /**
   * Why an action could not be started, by capability, said where its card is until it is pressed again: the reader may
   * no longer start it, or the list could not be read.
   */
  refusals: Readonly<Record<string, string>>;
  /** The action dialog (D112 item 10); the page renders it wherever it renders the cards. */
  dialog: ReactNode;
}

/**
 * The action a card names in the list the reader may start now (`GET /api/actions`), or why it cannot be started: one
 * switched off since the page was drawn, or no longer the reader's, is not in the list.
 */
export function standaloneOf(
  actions: readonly StandaloneAction[],
  capability: string,
): { action: StandaloneAction } | { refusal: string } {
  const action = actions.find(a => a.capability === capability);
  return action ? { action } : { refusal: NOT_STARTABLE };
}

/**
 * Starting an action that stands by itself, about nobody (the system design for entrances, section 3): what an
 * entrance's card calls with the capability it points at. It is the one path every action passes (`useEntityAction`,
 * with no subject): the action dialog asks what the action asks and says what will happen; its last button makes the
 * work item, a propose's draft with the answers (`POST /api/actions`) or an execute's with the human decision in it
 * (`POST /api/actions/decide`), and the work item opens on its own page with the page the card was on as its way back.
 * ✕, Esc and Avbryt send nothing and give the focus back to the card's button.
 *
 * The press reads the list of actions the reader may start (the page has read it already, so this is the cache unless it
 * has grown old) and says while it does that the card is busy (`reading`); a second press meanwhile does nothing. An
 * action the reader may no longer start (switched off since the page was drawn), and a list that cannot be read, open
 * nothing: why is said where the card is (`refusals`), and stays until the card is pressed again; the focus stays on
 * the card's button.
 */
export function useStandaloneAction(): StandaloneActionStart {
  const { start, busy, dialog } = useEntityAction();
  const client = useQueryClient();
  const [reading, setReading] = useState<string | null>(null);
  const readingNow = useRef<string | null>(null);
  const [refusals, setRefusals] = useState<Readonly<Record<string, string>>>({});
  const refuse = useCallback((capability: string, message: string | null) => {
    setRefusals(({ [capability]: _was, ...rest }) => (message ? { ...rest, [capability]: message } : rest));
  }, []);
  const open = useCallback(
    (action: string | StandaloneAction) => {
      if (typeof action !== 'string') return start(action, null);
      if (readingNow.current) return;
      readingNow.current = action;
      setReading(action);
      refuse(action, null);
      const done = () => {
        readingNow.current = null;
        setReading(null);
      };
      void client.fetchQuery(standaloneActionsQuery).then(
        ({ actions }) => {
          done();
          const found = standaloneOf(actions, action);
          if ('action' in found) start(found.action, null);
          else refuse(action, found.refusal);
        },
        (error: unknown) => {
          done();
          refuse(action, errorMessage(error, NOT_READ));
        },
      );
    },
    [client, start, refuse],
  );
  return { start: open, busy, reading, refusals, dialog };
}
