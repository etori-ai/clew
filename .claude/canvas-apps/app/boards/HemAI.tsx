// PROPOSED (2026-12-11, "one assistant, one catalogue"): Start for a finance officer. The line to ask starts a
// conversation in Min AI and has the latest conversations under it; "Mina verktyg" are the starred things of the
// catalogue; and a row under "Behöver dig" comes from a standing task of the assistant's.
// v=a: the wide screen. v=mobil: a phone.
import { BoardCard, HStack, Link, List, ListItem, StackItem, Text, VStack, CARD_GAP, useMediaQuery } from '@clew/ui';
import { PageFrame, narrowPageQuery } from '../frame';
import { AskPill, NeedRow, News } from '../hem';
import { Shell } from '../proto';
import type { Item } from '../data';
import { Mine, type Thing } from './Favoriter';

const NEEDS: Item[] = [
  {
    id: 'task',
    title: 'Budgetavvikelser vecka 50: två enheter över 3 %',
    about: 'Uppdraget Budgetavvikelser varje måndag',
    from: 'Min AI',
    due: 'Ny',
    tone: 'neutral',
  },
  {
    id: 'invoice',
    title: 'Attestera faktura, läromedel åk 4–6',
    about: '4 812 kr · kostnadsställe 4410',
    from: 'Ekonomisystemet',
    due: 'I dag',
    tone: 'error',
  },
  {
    id: 'close',
    title: 'Månadsbokslut november: tre konton att stämma av',
    about: 'Bokslutet stänger 14 december',
    from: 'Ekonomisystemet',
    due: 'Måndag',
    tone: 'warning',
  },
  {
    id: 'order',
    title: 'Beställning väntar på ditt godkännande: två skärmar',
    about: 'Beställd av Jonas Ek',
    from: 'IT-servicedesken',
    due: 'Denna vecka',
    tone: 'neutral',
  },
];
const MINE: Thing[] = [
  {
    id: 'rapport',
    kind: 'Verktyg · Eneo',
    name: 'Skapa månadsrapport',
    line: 'Månadsrapporten för en förvaltning, som ett dokument.',
  },
  {
    id: 'uppfoljning',
    kind: 'Verktyg · Ekonomisystemet',
    name: 'Budgetuppföljning',
    line: 'Utfall mot budget per enhet och konto.',
  },
  {
    id: 'avvikelse',
    kind: 'Ekonomi, avvikelse mot budget',
    name: 'Ekonomi',
    value: '−5,1 mnkr',
    line: 'Helårsprognos · Beslutsstödet',
  },
  {
    id: 'assistent',
    kind: 'Assistent · Eneo',
    name: 'Ekonomiassistenten',
    line: 'Svarar på frågor om kontering, attest och regler.',
  },
];
const LATEST = ['Enheter över budget', 'Månadsrapport för november', 'Vikariekostnader i höst'];

/** Under the line to ask: the person's latest conversations, each a link, and the way to all of them. */
function Latest() {
  return (
    <HStack justify="between" vAlign="center" gap={3} wrap="wrap" paddingInline={3}>
      <HStack gap={4} vAlign="center" wrap="wrap">
        <Text type="supporting" color="secondary">
          Senaste samtalen
        </Text>
        {LATEST.map(t => (
          <Link key={t} href="#">
            {t}
          </Link>
        ))}
      </HStack>
      <Link href="/conversations">Alla samtal i Min AI</Link>
    </HStack>
  );
}

const DAY = [
  { at: '08.30', title: 'Ledningsgrupp ekonomi', meta: 'Konferensrum Selånger' },
  { at: '10.00', title: 'Avstämning inför månadsbokslutet', meta: 'Teams' },
  { at: '13.00', title: 'Budgetdialog, barn och utbildning', meta: 'Kommunhuset, plan 4' },
  { at: '15.15', title: 'Arbetsplatsträff', meta: 'Personalrummet' },
];
function Today() {
  return (
    <BoardCard id="i-dag" title="I dag" list action={<Link href="#">Kalender</Link>}>
      <List hasDividers aria-label="I dag">
        {DAY.map(d => (
          <ListItem key={d.at} startContent={<Text weight="bold">{d.at}</Text>} label={d.title} description={d.meta} />
        ))}
      </List>
    </BoardCard>
  );
}

function Needs() {
  return (
    <BoardCard
      id="behover-dig"
      title="Behöver dig"
      count={NEEDS.length}
      countLabel="behöver dig"
      action={<Link href="#">Visa alla</Link>}
    >
      <VStack gap={2}>
        {NEEDS.map(t => (
          <NeedRow key={t.id} t={t} />
        ))}
      </VStack>
    </BoardCard>
  );
}

export default function HemAI() {
  const stacked = useMediaQuery(narrowPageQuery);
  return (
    <Shell current="start" corner={false} minAi unit="Ekonomiavdelningen">
      <PageFrame
        plain
        title="God morgon, Hillevi!"
        meta="Fredag 11 december · vecka 50"
        below={
          <VStack gap={3}>
            <AskPill />
            <Latest />
          </VStack>
        }
      >
        <VStack gap={CARD_GAP}>
          <Mine things={MINE} />
          {stacked ? (
            <VStack gap={CARD_GAP}>
              <Needs />
              <Today />
              <News />
            </VStack>
          ) : (
            <HStack gap={CARD_GAP} vAlign="start">
              <StackItem size="fill">
                <Needs />
              </StackItem>
              <VStack gap={CARD_GAP} width={360}>
                <Today />
                <News />
              </VStack>
            </HStack>
          )}
        </VStack>
      </PageFrame>
    </Shell>
  );
}
