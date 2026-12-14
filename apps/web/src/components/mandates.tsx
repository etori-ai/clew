import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cardDecisionVersion,
  type MandateOffer,
  type MandateGrant,
  type MandateKind,
  type Thread,
  type ActInput,
} from '@clew/contracts';
import { localInstant, localClock } from '@clew/calendar/dates';
import { BoardCard, Link, DateTimeInput, Button, Selector, Text, VStack } from '@clew/ui';
import { api } from '../api';
import { mandatesQuery, conversationsQuery } from '../queries';
import { errorMessage } from '../query-policy';

const labels: Record<MandateKind, string> = {
  once: 'En gång',
  conversation: 'Ett samtal',
  period: 'Vald tidsperiod',
  ongoing: 'Tills jag återkallar mandatet',
};
const scope = ({ connector, capability, registrationId, mandateRevision }: MandateOffer) => ({
  connector,
  capability,
  registrationId,
  mandateRevision,
});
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
function Result({ change }: { change: ReturnType<typeof useChange> }) {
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
const display = (ms: number) => localClock(new Date(ms).toISOString()).replace('T', ' ');
function Offer({ offer, ongoing }: { offer: MandateOffer; ongoing: boolean }) {
  const [kind, pick] = useState<MandateKind>();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const from = epoch(start),
    until = epoch(end);
  const validPeriod = until > from && until > Date.now();
  const [conversationId, select] = useState('');
  const change = useChange();
  const read = useInfiniteQuery({ ...conversationsQuery, enabled: kind === 'conversation' });
  const conversations = read.data?.pages.flatMap(p => p.conversations).filter(t => !t.trigger.standing) ?? [];
  const choices = offer.kinds.filter(k => k !== 'once');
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
            (kind === 'ongoing' ? ongoing : change.isSuccess) ||
            (kind === 'period' && !validPeriod) ||
            (kind === 'conversation' && !conversations.some(t => t.id === conversationId))
          }
          clickAction={give}
        />
      )}
      {(!change.isSuccess || kind !== 'ongoing' || ongoing) && <Result change={change} />}
    </VStack>
  );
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
            {data.grants.map(g => {
              const o = data.offers.find(
                x =>
                  x.capability === g.capability &&
                  x.connector === g.connector &&
                  x.registrationId === g.registrationId &&
                  x.mandateRevision === g.mandateRevision,
              );
              const name = o ? title(o) : 'Åtgärden är inte längre tillgänglig';
              const validity =
                g.kind === 'period'
                  ? display(g.from!) +
                    ' – ' +
                    display(g.until!) +
                    ' (svensk tid)' +
                    (g.until! <= Date.now() ? ' · Utgånget' : '')
                  : labels[g.kind];
              const description = name + ' · ' + validity + ' · Sparat ' + display(Date.parse(g.createdAt));
              return (
                <VStack gap={1} key={g.id}>
                  <Text>
                    {description}
                    {g.reserved ? ' · Reserverat för ett beslut' : ''}
                  </Text>
                  {g.conversationId && (
                    <Link href={'/conversations/' + encodeURIComponent(g.conversationId)} hasUnderline>
                      Öppna samtalet
                    </Link>
                  )}
                  <Button
                    variant="secondary"
                    label="Återkalla mandat"
                    aria-label={'Återkalla mandat · ' + description}
                    isDisabled={change.isPending}
                    clickAction={() => change.mutate(g.id)}
                  />
                </VStack>
              );
            })}
            <Result change={change} />
            {data.offers.map(o => (
              <Offer
                key={o.registrationId + o.capability + o.mandateRevision}
                offer={o}
                ongoing={data.grants.some(
                  g =>
                    g.kind === 'ongoing' &&
                    g.registrationId === o.registrationId &&
                    g.capability === o.capability &&
                    g.mandateRevision === o.mandateRevision,
                )}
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
