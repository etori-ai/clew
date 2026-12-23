import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cardDecisionVersion,
  type MandateOffer,
  type MandateGrant,
  type MandateKind,
  type MandateView,
  type Thread,
  type ActInput,
} from '@clew/contracts';
import { localInstant, localClock } from '@clew/calendar/dates';
import { BoardCard, Link, DateTimeInput, Button, Selector, Text, VStack } from '@clew/ui';
import { api } from '../api';
import { mandatesQuery, conversationsQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { MIN_AI_PAGES } from '../min-ai-address';
import { itemPageHref } from '../work-items';

const labels: Record<MandateKind, string> = {
  once: 'En gång',
  conversation: 'Ett samtal',
  period: 'Vald tidsperiod',
  ongoing: 'Tills jag återkallar mandatet',
};
type Scope = Pick<MandateOffer, 'connector' | 'capability' | 'registrationId' | 'mandateRevision'>;
const scope = ({ connector, capability, registrationId, mandateRevision }: Scope) => ({
  connector,
  capability,
  registrationId,
  mandateRevision,
});
/** Whether a grant (or a grant asked for) is of this action, registration and revision. */
const sameScope = (a: Scope, b: Scope) =>
  a.connector === b.connector &&
  a.capability === b.capability &&
  a.registrationId === b.registrationId &&
  a.mandateRevision === b.mandateRevision;
const title = (offer: MandateOffer) => offer.title + ' · ' + offer.source;
const notice =
  'Automatiskt utförande är avstängt. Mandatet sparas och kan användas när funktionen aktiveras. Du kan återkalla det under Min AI, Aktivitet.';
function useChange() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: MandateGrant | string) => {
      if (typeof input === 'string') await api.assistantOwn.revoke(input);
      else await api.assistantOwn.grant(input);
    },
    onSettled: async (_result, error, input) => {
      await client.invalidateQueries({ queryKey: mandatesQuery.queryKey });
      if (!error && typeof input === 'string')
        requestAnimationFrame(() => document.getElementById('min-ai-mandat')?.focus());
    },
    retry: false,
  });
}
type Change = ReturnType<typeof useChange>;
function Result({ change }: { change: Change }) {
  if (change.isError)
    return (
      <Text as="p" role="alert">
        {errorMessage(change.error, 'Mandatet kunde inte ändras. Läs in sidan igen.')}
      </Text>
    );
  return change.isSuccess ? (
    <Text as="p" role="status">
      {typeof change.variables === 'string' ? 'Mandatet är återkallat.' : 'Mandatet är sparat.'}
    </Text>
  ) : null;
}
function epoch(value: string) {
  try {
    return Date.parse(localInstant(value));
  } catch {
    return NaN;
  }
}
const display = (ms: number, unit: 'minute' | 'second' = 'minute') =>
  localClock(new Date(ms).toISOString(), unit).replace('T', ' ');
/**
 * One action the person may delegate, with the choices it allows. Whether the choice made already has a grant is the
 * list's to say (`grants`), so a grant revoked in the list frees the same choice at once. The card has one change
 * (`change`), shared with the list's revocations, so only the latest outcome is said: "Mandatet är sparat." stands only
 * while the grant it speaks of is still in the list.
 */
function Offer({ offer, grants, change }: { offer: MandateOffer; grants: MandateView[]; change: Change }) {
  const [kind, pick] = useState<MandateKind>();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const from = epoch(start),
    until = epoch(end);
  const validPeriod = until > from && until > Date.now();
  const [conversationId, select] = useState('');
  const read = useInfiniteQuery({ ...conversationsQuery, enabled: kind === 'conversation' });
  const conversations = read.data?.pages.flatMap(p => p.conversations).filter(t => !t.trigger.standing) ?? [];
  const choices = offer.kinds.filter(k => k !== 'once');
  const held =
    !!kind &&
    grants.some(
      g =>
        sameScope(g, offer) &&
        g.kind === kind &&
        (kind !== 'conversation' || g.conversationId === conversationId) &&
        (kind !== 'period' || (g.from === from && g.until === until)),
    );
  const asked = change.variables;
  const ours = typeof asked === 'object' && sameScope(asked, offer);
  function give() {
    if (kind === 'period' && validPeriod) change.mutate({ ...scope(offer), kind, from, until });
    if (kind === 'ongoing') change.mutate({ ...scope(offer), kind });
    if (kind === 'conversation' && conversations.some(t => t.id === conversationId))
      change.mutate({ ...scope(offer), kind, conversationId });
  }
  return (
    <VStack gap={2}>
      <Text weight="semibold">{title(offer)}</Text>
      {offer.kinds.includes('once') && <Text>Engångsmandat ges när du granskar åtgärden i ärendet.</Text>}
      {choices.length > 0 && (
        <Selector
          label={'Giltighet för ' + title(offer)}
          options={choices.map(value => ({ value, label: labels[value] }))}
          value={kind ?? ''}
          onChange={v => {
            pick(choices.find(k => k === v));
            change.reset();
          }}
        />
      )}
      {kind === 'period' && (
        <>
          <DateTimeInput
            label="Från, svensk tid"
            value={start as never}
            onChange={v => {
              setStart(v ?? '');
              change.reset();
            }}
            isRequired
            weekStartsOn="mon"
            timeIncrement={15}
          />
          <DateTimeInput
            label="Till, svensk tid"
            value={end as never}
            onChange={v => {
              setEnd(v ?? '');
              change.reset();
            }}
            isRequired
            weekStartsOn="mon"
            timeIncrement={15}
          />
          {start && end && !validPeriod && (
            <Text role="alert">Välj giltiga tider. Sluttiden måste vara efter starten och ligga i framtiden.</Text>
          )}
        </>
      )}
      {kind === 'conversation' && (
        <>
          {conversations.length > 0 ? (
            <Selector
              label={'Samtal för ' + title(offer)}
              value={conversationId}
              options={conversations.map(t => ({
                value: t.id,
                label: t.title + ' · ' + new Date(t.updatedAt).toLocaleString('sv-SE'),
              }))}
              onChange={v => {
                select(v ?? '');
                change.reset();
              }}
            />
          ) : (
            <Text>{read.isPending ? 'Hämtar samtal …' : 'Inga samtal att välja.'}</Text>
          )}
          {read.isError && (
            <Button label="Hämta samtal igen" variant="secondary" clickAction={() => void read.refetch()} />
          )}
          {read.hasNextPage && (
            <Button label="Visa fler samtal" variant="secondary" clickAction={() => void read.fetchNextPage()} />
          )}
        </>
      )}
      {kind && (
        <Button
          label="Ge mandat"
          aria-label={'Ge mandat för ' + title(offer)}
          isDisabled={
            change.isPending ||
            held ||
            (kind === 'period' && !validPeriod) ||
            (kind === 'conversation' && !conversations.some(t => t.id === conversationId))
          }
          clickAction={give}
        />
      )}
      {ours && (change.isError || held) && <Result change={change} />}
    </VStack>
  );
}
/** "1 av 2" after the rows that would otherwise read the same, so no two "Återkalla mandat" are named alike. */
function numbered<T extends { description: string; about?: string }>(rows: T[]): T[] {
  const key = (r: T) => r.description + ' · ' + (r.about ?? '');
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return rows.map(r => {
    const all = counts.get(key(r))!;
    if (all < 2) return r;
    const at = (seen.get(key(r)) ?? 0) + 1;
    seen.set(key(r), at);
    return { ...r, description: r.description + ' · ' + at + ' av ' + all };
  });
}
export function Mandates() {
  const read = useQuery(mandatesQuery);
  const change = useChange();
  const data = read.data;
  return (
    <BoardCard id="min-ai-mandat" title="Mina mandat">
      <VStack gap={3}>
        {read.isError && (
          <>
            <Text role="alert">Mandaten kunde inte hämtas.</Text>
            <Button label="Hämta mandat igen" variant="secondary" clickAction={() => void read.refetch()} />
          </>
        )}
        {read.isPending && <Text>Hämtar mandat …</Text>}
        {data && (
          <>
            {!data.grants.length && <Text>Du har inga sparade mandat.</Text>}
            {(data.offers.length > 0 || data.grants.length > 0) && <Text>{notice}</Text>}
            {numbered(
              data.grants.map(g => {
                const o = data.offers.find(x => sameScope(x, g));
                const name = o ? title(o) : 'Åtgärden är inte längre tillgänglig';
                const validity =
                  g.kind === 'period'
                    ? display(g.from!) +
                      ' – ' +
                      display(g.until!) +
                      ' (svensk tid)' +
                      (g.until! <= Date.now() ? ' · Utgånget' : '')
                    : labels[g.kind];
                // A one-off grant is told from another on the same action by its work item and the second it was saved.
                const saved = display(Date.parse(g.createdAt), g.kind === 'once' ? 'second' : 'minute');
                const description = name + ' · ' + validity + ' · Sparat ' + saved;
                const about =
                  g.kind !== 'once'
                    ? undefined
                    : g.item
                      ? 'Gäller ärendet ' + g.item.title
                      : 'Ärendet kan inte längre visas';
                return { grant: g, description, about };
              }),
            ).map(({ grant: g, description, about }) => (
              <VStack gap={1} key={g.id}>
                <Text>
                  {description}
                  {g.reserved ? ' · Reserverat för ett beslut' : ''}
                </Text>
                {g.kind === 'once' &&
                  (g.item ? (
                    <Text>
                      {'Gäller ärendet '}
                      <Link href={itemPageHref(g.item.id, MIN_AI_PAGES.activity)} type="inherit" hasUnderline>
                        {g.item.title}
                      </Link>
                    </Text>
                  ) : (
                    <Text>Ärendet kan inte längre visas.</Text>
                  ))}
                {g.conversationId && (
                  <Link href={'/conversations/' + encodeURIComponent(g.conversationId)} hasUnderline>
                    Öppna samtalet
                  </Link>
                )}
                <Button
                  variant="secondary"
                  label="Återkalla mandat"
                  aria-label={'Återkalla mandat · ' + description + (about ? ' · ' + about : '')}
                  isDisabled={change.isPending}
                  clickAction={() => change.mutate(g.id)}
                />
              </VStack>
            ))}
            {typeof change.variables === 'string' && <Result change={change} />}
            {data.offers.map(o => (
              <Offer
                key={o.registrationId + o.capability + o.mandateRevision}
                offer={o}
                grants={data.grants}
                change={change}
              />
            ))}
          </>
        )}
      </VStack>
    </BoardCard>
  );
}
export function OnceMandate({
  thread,
  capability,
  actionId,
  values,
}: {
  thread: Thread;
  capability: string;
  actionId: string;
  values: ActInput['values'];
}) {
  const read = useQuery(mandatesQuery);
  const change = useChange();
  const offer = read.data?.offers.find(
    o => o.connector === thread.connector && o.capability === capability && o.kinds.includes('once'),
  );
  if (!offer) return null;
  return (
    <VStack gap={2}>
      <Text>
        {'Ett engångsmandat gäller bara ' + title(offer) + ' med uppgifterna ovan. Det skickar inte ärendet. ' + notice}
      </Text>
      <Button
        variant="secondary"
        label="Ge engångsmandat"
        isDisabled={change.isPending || change.isSuccess}
        clickAction={() =>
          change.mutate({
            ...scope(offer),
            kind: 'once',
            threadId: thread.id,
            action: { actionId, version: cardDecisionVersion(thread), values },
          })
        }
      />
      <Result change={change} />
    </VStack>
  );
}
