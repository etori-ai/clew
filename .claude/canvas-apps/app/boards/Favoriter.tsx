// PROPOSED (2026-12-04): a person's own entrance is a choice among what exists. A star on a thing of an entrance (a
// tool, a figure, a guidance page, an assistant) lifts it to "Mina verktyg" on the person's Start. Nobody makes an
// entrance of their own, and a star gives no access: what the person may no longer use is not drawn.
// v=ingang: the entrance with the star on every card. v=start: Start with Mina verktyg filled by the stars.
// v=tom: Start before anything is starred.
import {
  CARD_GAP,
  ClickableCard,
  Grid,
  Heading,
  HStack,
  Icon,
  Link,
  SegmentedControl,
  SegmentedControlItem,
  Text,
  ToggleButton,
  VStack,
} from '@clew/ui';
import { StarIcon } from '@heroicons/react/24/outline';
import { StarIcon as StarSolidIcon } from '@heroicons/react/24/solid';
import { PageFrame } from '../frame';
import { Door, Shell, variant } from '../proto';
import { Kind } from '../admin';
import { AskPill, Board, Lage } from '../hem';

const nothing = () => {};

export interface Thing {
  id: string;
  kind: string;
  name: string;
  line: string;
  /** A figure's value, drawn large, as its tile draws it. */
  value?: string;
  tone?: 'success' | 'warning' | 'error';
  starred?: boolean;
}
const FIGURES: Thing[] = [
  { id: 'sjuk', kind: 'Sjukfrånvaro', name: 'Sjukfrånvaro', value: '5,8 %', line: 'november 2026 · Beslutsstödet' },
  {
    id: 'ekonomi',
    kind: 'Ekonomi, avvikelse mot budget',
    name: 'Ekonomi',
    value: '−5,1 mnkr',
    line: 'Helårsprognos · Beslutsstödet',
  },
  {
    id: 'pass',
    kind: 'Pass utan vikarie',
    name: 'Pass utan vikarie',
    value: '3',
    tone: 'warning',
    line: 'Vecka 50 · Tidrapporteringen',
    starred: true,
  },
  {
    id: 'tillbud',
    kind: 'Öppna tillbud',
    name: 'Öppna tillbud',
    value: '3',
    tone: 'error',
    line: '3 äldre än 14 dagar · Avvikelsesystemet',
  },
];
const TOOLS: Thing[] = [
  {
    id: 'ledighet',
    kind: 'Verktyg · Personalsystemet',
    name: 'Ledighetsansökningar',
    line: 'Ansökningar som väntar på ditt beslut.',
    starred: true,
  },
  {
    id: 'fakturor',
    kind: 'Verktyg · Ekonomisystemet',
    name: 'Fakturor att attestera',
    line: 'Fakturor som väntar på din attest.',
    starred: true,
  },
  {
    id: 'franvaro',
    kind: 'Verktyg · Personalsystemet',
    name: 'Frånvaro per person',
    line: 'Vem som är frånvarande och hur länge.',
  },
  { id: 'dagens', kind: 'Verktyg · Tidrapporteringen', name: 'Dagens pass', line: 'Dagens pass på din enhet.' },
  {
    id: 'utskick',
    kind: 'Verktyg · Eneo',
    name: 'Utskick',
    line: 'Ett brev till hushållen i områdena du väljer, som en PDF.',
  },
  {
    id: 'hr',
    kind: 'Assistent · Eneo',
    name: 'HR-assistenten',
    line: 'Svarar på frågor om avtal, ledighet och arbetsrätt.',
    starred: true,
  },
];
const GUIDES: Thing[] = [
  {
    id: 'rehab',
    kind: 'Vägledning',
    name: 'Rehabilitering steg för steg',
    line: 'Från första sjukdagen till avslut, med vad du ska göra när.',
    starred: true,
  },
  {
    id: 'anstallning',
    kind: 'Länk · Intranätet',
    name: 'Anställning och arbetsmiljö',
    line: 'Det som gäller för anställning och ditt arbetsmiljöansvar.',
  },
];

/** The star: a button of its own inside the card, pressed when the thing is among the person's own. */
function Star({ thing, on }: { thing: Thing; on: boolean }) {
  return (
    <ToggleButton
      size="sm"
      isIconOnly
      label={on ? `Ta bort ${thing.name} från Mina verktyg` : `Lägg till ${thing.name} i Mina verktyg`}
      isPressed={on}
      onPressedChange={nothing}
      icon={<Icon icon={StarIcon} size="sm" />}
      pressedIcon={<Icon icon={StarSolidIcon} size="sm" />}
    />
  );
}
/** A thing's card, as the entrance draws it, with the star at the end of the kind's line. */
export function ThingCard({ thing, on = !!thing.starred }: { thing: Thing; on?: boolean }) {
  return (
    <ClickableCard label={thing.name} href="#" padding={4} height="100%">
      <VStack gap={1}>
        <HStack justify="between" vAlign="start" gap={2}>
          <Kind>{thing.kind}</Kind>
          <Star thing={thing} on={on} />
        </HStack>
        {thing.value ? (
          <Text type="display-3" color={thing.tone ?? 'accent'}>
            {thing.value}
          </Text>
        ) : (
          <Text weight="bold">{thing.name}</Text>
        )}
        <Text type="supporting" color="secondary">
          {thing.line}
        </Text>
      </VStack>
    </ClickableCard>
  );
}
function Title({ title, about }: { title: string; about: string }) {
  return (
    <VStack gap={0.5}>
      <Heading level={2}>{title}</Heading>
      <Text type="supporting" color="secondary">
        {about}
      </Text>
    </VStack>
  );
}
export function Part({ title, about, things }: { title: string; about: string; things: Thing[] }) {
  return (
    <VStack as="section" gap={3}>
      <Title title={title} about={about} />
      <Grid columns={{ minWidth: 340 }} gap={3}>
        {things.map(t => (
          <ThingCard key={t.id} thing={t} />
        ))}
      </Grid>
    </VStack>
  );
}

/** Mina verktyg on Start: the starred things, drawn by the card they have where they were starred. */
export function Mine({ things }: { things: Thing[] }) {
  return (
    <VStack as="section" gap={3}>
      <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
        <Heading level={2}>Mina verktyg</Heading>
        <Link href="#">Alla verktyg</Link>
      </HStack>
      {things.length ? (
        <Grid columns={{ minWidth: 340 }} gap={3}>
          {things.map(t => (
            <ThingCard key={t.id} thing={t} on />
          ))}
        </Grid>
      ) : (
        <Text color="secondary">Stjärnmärk ett verktyg i en ingång eller under Alla verktyg, så står det här.</Text>
      )}
    </VStack>
  );
}

export default function Favoriter() {
  const v = variant();
  if (v === 'ingang')
    return (
      <Shell current={'tools' as never} corner={false}>
        <PageFrame
          cards
          title="Chef"
          meta="Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef."
          actions={
            <HStack gap={3} vAlign="center" wrap="wrap">
              <SegmentedControl label="Visa som" value="manager" onChange={nothing}>
                <SegmentedControlItem value="manager" label="Chef" />
                <SegmentedControlItem value="new" label="Ny som chef" />
              </SegmentedControl>
              <Door />
            </HStack>
          }
        >
          <VStack gap={8}>
            <Part title="Din enhet" about="Nyckeltalen för det du leder." things={FIGURES} />
            <Part title="Verktyg" about="Det du gör som chef, samlat från flera system." things={TOOLS} />
            <Part title="Vägledning" about="Så gör du, steg för steg." things={GUIDES} />
          </VStack>
        </PageFrame>
      </Shell>
    );
  const starred = [...TOOLS, ...FIGURES, ...GUIDES].filter(t => t.starred);
  return (
    <Shell current="start">
      <PageFrame plain title="God morgon, Hillevi!" meta="Fredag 4 december · vecka 49" below={<AskPill />}>
        <VStack gap={CARD_GAP}>
          <Mine things={v === 'tom' ? [] : starred} />
          <Lage />
          <Board />
        </VStack>
      </PageFrame>
    </Shell>
  );
}
