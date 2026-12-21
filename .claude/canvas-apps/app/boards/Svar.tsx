// PROPOSED (2026-12-18, review "the answer on Start and the way to Min AI"): what an answer rests on is shown where
// the answer is, under one word, "Underlag", in place of the line of calls and the row "Visa i samtalet", and the line
// to ask on stands under the answer while it is there.
// v=a: the question about who is sick. v=bemanning: a follow-up to it, with the exchange before folded. v=ledighet,
// v=budget, v=sal4b: other kinds of answer. v=minai: the first answer on the conversation's page. v=mobil: v=a on a phone.
// Composed as the app composes them: the card as `apps/web/src/components/hem/answer.tsx`, the page as
// `apps/web/src/pages/conversation.tsx`. Everything shown is invented.
import { useMemo, type ReactNode } from 'react';
import {
  AppShell,
  Badge,
  BreadcrumbItem,
  Breadcrumbs,
  Button,
  Card,
  CARD_GAP,
  ChatComposer,
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatMessageMetadata,
  Collapsible,
  DropdownMenu,
  DropdownMenuItem,
  Heading,
  FigureRow,
  HStack,
  Icon,
  KeyFigure,
  Link,
  List,
  ListItem,
  Markdown,
  SparklesIcon,
  StackItem,
  StatusRow,
  Table,
  Text,
  TextInput,
  Theme,
  VisuallyHidden,
  VStack,
  proportional,
  useAppearance,
  useMediaQuery,
} from '@clew/ui';
import { createAskFieldTheme, createHeaderBandTheme } from '@clew/ui/theme';
import { SiteHeader, SiteHeaderPerson, type SiteMenu } from '@clew/site-header';
import { ArrowRightIcon, ArrowUpTrayIcon, BellIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { SHELL_WIDTH, useBranding } from '../branding';
import { PageFrame, narrowPageQuery } from '../frame';
import { AiMark, variant } from '../proto';
import { Mine, type Thing } from './Favoriter';

const PHONE = '(max-width: 768px)';
const UNIT = 'Bergsåkers skola';

// The shell as the app draws it today: no places from a header connector, so Start stands first in the row of pages.
const MENU = { version: 1, site: { name: 'Startsidan', href: '/' }, items: [] } as unknown as SiteMenu;
const PAGES = [
  { id: 'start', label: 'Start', href: '/' },
  { id: 'todo', label: 'Att göra', href: '/todo', count: 15, countLabel: 'behöver dig' },
  { id: 'calendar', label: 'Kalender', href: '/calendar' },
  { id: 'staff', label: 'Personal', href: '/staff' },
  { id: 'lage', label: 'Läget', href: '/units' },
  { id: 'organisation', label: 'Organisation', href: '/organisation' },
  { id: 'talks', label: 'Min AI', href: '/conversations' },
];
function Shell({ current, children }: { current: string; children: ReactNode }) {
  const { mode, setMode, isPersistent } = useAppearance();
  const branding = useBranding();
  const band = useMemo(() => createHeaderBandTheme(branding), [branding]);
  return (
    <AppShell
      height="fill"
      variant="wash"
      contentPadding={0}
      mobileNav={false}
      topNav={
        <SiteHeader
          menu={MENU}
          selected={null}
          location={window.location.origin + '/'}
          hostNavigation={{ homeHref: '/', locationKey: 'board' }}
          logo={branding.logo}
          band={band}
          contentWidth={SHELL_WIDTH}
          pages={PAGES}
          currentPage={current}
          pagesLabel="Mina sidor"
          pagesEnd={
            <DropdownMenu button={{ label: 'Verktyg', variant: 'ghost' }}>
              <DropdownMenuItem label="Alla verktyg" />
            </DropdownMenu>
          }
          end={
            <HStack gap={2} vAlign="center">
              <Button
                label="Sök"
                isIconOnly
                icon={<Icon icon={MagnifyingGlassIcon} size="sm" />}
                variant="ghost"
                size="sm"
              />
              <Button
                label="Påminnelser: 0"
                isIconOnly
                icon={<Icon icon={BellIcon} size="sm" />}
                variant="ghost"
                size="sm"
              />
              <SiteHeaderPerson
                name="Hillevi Berg"
                description={UNIT}
                onSignOut={() => {}}
                appearance={{ mode, onChange: setMode, isPersistent }}
                pageHref="/people/me"
              />
            </HStack>
          }
        />
      }
    >
      {children}
    </AppShell>
  );
}

/**
 * The one line to write in. Before anything is asked it is Start's line; while an answer stands it is the follow-up
 * line at the foot of the answer's card, the same field with the same draft.
 */
function AskLine({ placeholder, button }: { placeholder: string; button: string }) {
  const stacked = useMediaQuery(narrowPageQuery);
  const { mode } = useAppearance();
  const branding = useBranding();
  const askTheme = useMemo(() => createAskFieldTheme(branding), [branding]);
  return (
    <Theme theme={askTheme} mode={mode}>
      <Card variant="ask" padding={2}>
        <HStack gap={3} vAlign="center" paddingInlineStart={3}>
          <Card variant="ai-mark" padding={2}>
            <Icon icon={SparklesIcon} color="inherit" />
          </Card>
          <StackItem size="fill">
            <TextInput
              label={placeholder}
              isLabelHidden
              size="lg"
              placeholder={placeholder}
              value=""
              onChange={() => {}}
            />
          </StackItem>
          <Button
            label={button}
            variant="ai"
            size="lg"
            {...(stacked ? { isIconOnly: true, icon: <Icon icon={ArrowRightIcon} color="inherit" /> } : {})}
          />
        </HStack>
      </Card>
    </Theme>
  );
}

/** A read's name, then its system and what it holds in the list's own noun, as the app's folded card says it. */
function ReadName({ title, line }: { title: string; line: string }) {
  return (
    <>
      <Text weight="semibold">{title}</Text>
      <Text type="supporting">{` · ${line}`}</Text>
    </>
  );
}

/** Under a read's rows: the way to the whole of it, named for a screen reader by the read it belongs to. */
function ReadFoot({ list, whole = 'Öppna hela listan' }: { list: string; whole?: string }) {
  return (
    <HStack>
      <Button size="sm" variant="secondary" label={whole} aria-label={`${whole}: ${list}`} href="#" />
    </HStack>
  );
}

/**
 * One read the answer rests on: a card that unfolds where it stands, as an older answer's card does in the conversation
 * today (`FoldedCard`). The read the answer is about is open when the answer is written; nothing opens or closes by
 * itself after that, and a folded read is made only when the person unfolds it.
 */
function Read({
  title,
  line,
  whole,
  open = false,
  children,
}: {
  title: string;
  line: string;
  whole?: string;
  open?: boolean;
  children?: ReactNode;
}) {
  return (
    <Card padding={3}>
      <Collapsible defaultIsOpen={open} chevronPosition="start" trigger={<ReadName title={title} line={line} />}>
        <VStack gap={3} paddingBlockStart={2}>
          {children}
          <ReadFoot list={title} whole={whole} />
        </VStack>
      </Collapsible>
    </Card>
  );
}
/** A read that gave nothing to unfold: it found nothing about the question, or the system did not answer. */
function ReadWithout({ title, line, failed = false }: { title: string; line: string; failed?: boolean }) {
  return (
    <Card padding={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text weight="semibold">{title}</Text>
        <Text type="supporting">{`· ${line}`}</Text>
        {failed && <Badge variant="warning" label="Kunde inte läsas" />}
      </HStack>
    </Card>
  );
}
const AND = new Intl.ListFormat('sv', { type: 'conjunction' });
/** What the answer rests on, and once for all of it where it comes from, in the words the app has. */
function Underlag({ sources, children }: { sources: string[]; children: ReactNode }) {
  return (
    <VStack gap={2} as="section" aria-labelledby="underlag">
      <Text type="eyebrow" id="underlag">
        Underlag
      </Text>
      {children}
      <Text type="supporting" color="secondary">
        Hämtat ur {AND.format(sources)}. Inget av det sparas på Startsidan.
      </Text>
    </VStack>
  );
}

/** A small table of a read, as wide as its content needs and no wider than the answer's text; a list on a phone. */
function Rows<T extends { id: string }>({
  label,
  rows,
  columns,
  line,
  narrow,
}: {
  label: string;
  rows: T[];
  columns: { header: string; wide?: boolean; cell: (r: T) => ReactNode }[];
  /** On a phone: the row's name and the rest of it in a line. */
  line: (r: T) => { name: ReactNode; rest: ReactNode };
  narrow: boolean;
}) {
  if (narrow)
    return (
      <List hasDividers density="compact" aria-label={label}>
        {rows.map(r => (
          <ListItem key={r.id} label={line(r).name} description={line(r).rest} />
        ))}
      </List>
    );
  return (
    <VStack maxWidth={760}>
      <Table<T>
        aria-label={label}
        data={rows}
        idKey="id"
        density="compact"
        columns={columns.map(c => ({
          key: c.header,
          header: c.header,
          width: proportional(c.wide ? 2 : 1, { minWidth: c.wide ? 180 : 120 }),
          renderCell: c.cell,
        }))}
      />
    </VStack>
  );
}
const person = (name: string) => <Link href="#">{name}</Link>;

interface Away {
  id: string;
  name: string;
  why: string;
  period: string;
}
const AWAY: Away[] = [
  { id: 'e', name: 'Erik Sandström', why: 'Sjuk', period: 'I dag' },
  { id: 'l', name: 'Lena Öhman', why: 'Sjukskriven', period: 'Pågår' },
  { id: 'j', name: 'Jonas Kask', why: 'Vård av barn', period: 'I dag' },
];
/** Read again when the conversation's page opens: one more has called in sick since the answer was written. */
const AWAY_LATER: Away[] = [...AWAY, { id: 'm', name: 'Maria Lund', why: 'Sjuk', period: 'I dag' }];
function AwayRead({ narrow, later = false, open = true }: { narrow: boolean; later?: boolean; open?: boolean }) {
  const rows = later ? AWAY_LATER : AWAY;
  return (
    <Read
      open={open}
      title="Vem är på plats i dag?"
      line={`Personalsystemet · ${rows.length} frånvarande${later ? ' · läst 9:52' : ''}`}
    >
      <Rows
        label="Vem är på plats i dag?"
        rows={rows}
        narrow={narrow}
        columns={[
          { header: 'Namn', wide: true, cell: r => person(r.name) },
          { header: 'Frånvaro', cell: r => r.why },
          { header: 'Period', cell: r => r.period },
        ]}
        line={r => ({ name: person(r.name), rest: `${r.why} · ${r.period}` })}
      />
    </Read>
  );
}
const PayrollRead = () => (
  <Read title="Frånvaro som nått lönesystemet" line="Lönesystemet · 1 sjukanmälan, gäller 17 december" />
);

interface Shift {
  id: string;
  time: string;
  name: string;
  away?: string;
}
const SHIFTS: Shift[] = [
  { id: '1', time: '07–16', name: 'Lena Öhman', away: 'Sjukskriven' },
  { id: '2', time: '08–17', name: 'Hassan Ali' },
  { id: '3', time: '08–17', name: 'Johan Byström' },
  { id: '4', time: '10–19', name: 'Sara Nyström' },
];
interface Leave {
  id: string;
  name: string;
  period: string;
  days: string;
}
const LEAVE: Leave[] = [
  { id: 'j', name: 'Johan Byström', period: '29–30 december', days: '2' },
  { id: 'h', name: 'Hassan Ali', period: '29 december–2 januari', days: '5' },
];

interface Scene {
  asked: string;
  answer: string;
  at: string;
  /** The exchange before this one, folded over it. */
  earlier?: string;
  sources: string[];
  underlag: (narrow: boolean) => ReactNode;
}
const SICK: Scene = {
  sources: ['Personalsystemet', 'Lönesystemet'],
  asked: 'Är det några sjuka idag?',
  answer: `Ja. **En är sjuk i dag** och en är sjukskriven sedan tidigare. En tredje är hemma för vård av barn.`,
  at: '9:42',
  underlag: narrow => (
    <>
      <AwayRead narrow={narrow} />
      <PayrollRead />
    </>
  ),
};
const SCENES: Record<string, Scene> = {
  a: SICK,
  mobil: SICK,
  bemanning: {
    earlier: SICK.asked,
    sources: ['Tidrapporteringen', 'Personalsystemet', 'Lönesystemet'],
    asked: 'Jämför med bemanningen. Finns det några problem?',
    answer: `Fyra pass är schemalagda i dag. **Ett av dem, 07–16, ligger på en person som är sjukskriven.**`,
    at: '9:44',
    underlag: narrow => (
      <>
        <Read open title="Dagens pass" line="Tidrapporteringen · 4 pass">
          <Rows
            label="Dagens pass"
            rows={SHIFTS}
            narrow={narrow}
            columns={[
              { header: 'Tid', cell: r => r.time },
              { header: 'Person', wide: true, cell: r => person(r.name) },
              {
                header: 'Frånvaro enligt Personalsystemet',
                wide: true,
                cell: r => (r.away ? <Badge variant="warning" label={r.away} /> : null),
              },
            ]}
            line={r => ({ name: person(r.name), rest: [r.time, r.away].filter(Boolean).join(' · ') })}
          />
        </Read>
        <AwayRead narrow={narrow} open={false} />
        <PayrollRead />
      </>
    ),
  },
  ledighet: {
    sources: ['Personalsystemet'],
    asked: 'Vilka semesteransökningar väntar på mitt godkännande? Överlappar några?',
    answer: `**Två ledighetsansökningar väntar på ditt beslut.** Jag får inte läsa vem de gäller eller vilka dagar. Det står i listan här under.`,
    at: '9:47',
    underlag: narrow => (
      <Read open title="Ledighetsansökningar" line="Personalsystemet · 2 väntar på dig">
        <Rows
          label="Ledighetsansökningar"
          rows={LEAVE}
          narrow={narrow}
          columns={[
            { header: 'Namn', wide: true, cell: r => person(r.name) },
            { header: 'Period', wide: true, cell: r => r.period },
            { header: 'Dagar', cell: r => r.days },
            { header: 'Krock', cell: () => <Badge variant="warning" label="Krockar" /> },
          ]}
          line={r => ({ name: person(r.name), rest: `${r.period} · ${r.days} dagar · krockar` })}
        />
      </Read>
    ),
  },
  budget: {
    sources: ['Ekonomisystemet'],
    asked: 'Hur ligger vi till mot budget? Vad driver avvikelsen?',
    answer: `Prognosen ligger **710 000 kr över budget** (1,9 %). Det som driver avvikelsen är vikarier.`,
    at: '9:50',
    underlag: () => (
      <Read
        open
        title="Budget och prognos"
        line="Ekonomisystemet · kostnadsställe KS-4410, helår 2026"
        whole="Öppna vyn"
      >
        <FigureRow>
          <KeyFigure label="Budget" name="Budget" value="37 400 000 kr" foot="Helår 2026" />
          <KeyFigure label="Prognos" name="Prognos" value="38 110 000 kr" foot="Helår 2026" />
          <KeyFigure
            label="Avvikelse"
            name="Avvikelse"
            value="+710 000 kr"
            tone="error"
            line="Över budget · 1,9 %"
            foot="Drivs av vikarier"
          />
        </FigureRow>
      </Read>
    ),
  },
  sal4b: {
    sources: ['Kommunikation', 'IT-servicedesken', 'Avvikelsesystemet', 'Clew'],
    asked: 'Vad har hänt i sal 4B?',
    answer: `Tre saker rör sal 4B. Salen **stängs 21 december kl. 09–11** för kabelarbete, med sal 3A som ersättning. Ett IT-ärende väntar på besked om tid och vem som öppnar, och ett tillbud om en lös kabel väntar på skyddsombudet.`,
    at: '9:53',
    underlag: () => (
      <>
        <Read open title="Nyheter" line="Kommunikation · 1 träff">
          <StatusRow
            status="neutral"
            title="Sal 4B stängd för kabelarbete"
            meta="21 december kl. 09–11 · ersättningssal 3A"
            href="#"
            end={<Badge variant="neutral" label="Läskvitto krävs" />}
          />
        </Read>
        <Read open title="Mina beställningar" line="IT-servicedesken · 1 träff av 6">
          <StatusRow
            status="warning"
            title="SD-26120078 · Kabelarbete i sal 4B"
            meta="Väntar på besked om tid och vem som öppnar"
            href="#"
            end={<Badge variant="warning" label="Väntar på dig" />}
          />
        </Read>
        <Read open title="Tillbud" line="Avvikelsesystemet · 1 träff av 5">
          <StatusRow
            status="neutral"
            title="Tillbud 2026-1218 · Lös kabel i sal 4B"
            meta="Väntar på skyddsombudet"
            href="#"
            end={<Badge variant="neutral" label="Väntar på andra" />}
          />
        </Read>
        <ReadWithout title="Att göra" line="Clew · inget om sal 4B" />
        <ReadWithout title="Kalender" line="Kalendern svarar inte" failed />
      </>
    ),
  },
};

/**
 * The answer on Start. In reading order: what was asked before (folded), the question, the answer, what it rests on,
 * and the line to ask on, which is the page's one field while the answer stands.
 */
function AnswerCard({ scene }: { scene: Scene }) {
  const narrow = useMediaQuery(PHONE);
  return (
    <Card padding={3}>
      <VStack gap={3} paddingBlockStart={3} paddingBlockEnd={3} as="section" aria-labelledby="answer-title">
        {scene.earlier && (
          <VStack paddingInline={3}>
            <Card variant="muted" padding={2}>
              <Collapsible
                defaultIsOpen={false}
                chevronPosition="start"
                trigger={<ReadName title={scene.earlier} line="tidigare i samtalet, 9:42" />}
              />
            </Card>
          </VStack>
        )}
        <HStack justify="between" vAlign="center" gap={3} wrap="wrap" paddingInline={3}>
          <HStack gap={3} vAlign="center">
            <StackItem>
              <AiMark />
            </StackItem>
            <StackItem size="fill">
              <VStack gap={0}>
                <Text type="eyebrow">Svar</Text>
                <Heading level={2} id="answer-title">
                  {scene.asked}
                </Heading>
              </VStack>
            </StackItem>
          </HStack>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button size="sm" variant="secondary" label="Öppna i Min AI" href="#" />
            <Button size="sm" variant="ghost" label="Stäng" />
          </HStack>
        </HStack>
        <ChatMessageList density="compact" align="top">
          <ChatMessage sender="assistant" name={<VisuallyHidden>Assistenten</VisuallyHidden>}>
            <VStack gap={4} width="100%">
              <Markdown density="compact" headingLevelStart={3} contentWidth={680}>
                {scene.answer}
              </Markdown>
              <Underlag sources={scene.sources}>{scene.underlag(narrow)}</Underlag>
              <Text type="supporting" color="secondary">
                {scene.at} · Svar från gpt-6-luna
              </Text>
            </VStack>
          </ChatMessage>
        </ChatMessageList>
        <VStack gap={2} paddingInline={3}>
          <AskLine placeholder="Ställ en följdfråga" button="Skicka" />
          <HStack>
            <Button size="sm" variant="ghost" label="Ny fråga" />
          </HStack>
        </VStack>
      </VStack>
    </Card>
  );
}

const MINE: Thing[] = [
  {
    id: 'sjuk',
    kind: 'Sjukfrånvaro',
    name: 'Sjukfrånvaro',
    value: '5,8 %',
    tone: 'success',
    line: 'Lugnt · november 2026 · 7,1 % i fjol · Qlik',
  },
  {
    id: 'ekonomi',
    kind: 'Ekonomi, avvikelse mot budget',
    name: 'Ekonomi',
    value: '−5,1 mnkr',
    tone: 'error',
    line: 'Behöver dig · Helårsprognos mot helårsbudget · Qlik',
  },
  {
    id: 'ledighet',
    kind: 'Vy · Personalsystemet',
    name: 'Ledighetsansökningar',
    line: 'Ansökningar som väntar på ditt beslut.',
  },
];

function Start({ scene }: { scene: Scene }) {
  return (
    <Shell current="start">
      <PageFrame
        plain
        title="God morgon, Hillevi"
        meta={`Fredag 18 december · ${UNIT}`}
        below={<AnswerCard scene={scene} />}
      >
        <VStack gap={CARD_GAP}>
          <Mine things={MINE} />
        </VStack>
      </PageFrame>
    </Shell>
  );
}

/** The conversation's box, as the page docks it; the model is chosen there only where there is more than one. */
function Box() {
  return (
    <ChatComposer
      onSubmit={() => {}}
      placeholder="Skriv till assistenten"
      density="compact"
      headerActions={
        <Button size="sm" variant="secondary" label="Lägg till fil" icon={<Icon icon={ArrowUpTrayIcon} size="sm" />} />
      }
    />
  );
}

function Conversation() {
  const narrow = useMediaQuery(PHONE);
  return (
    <Shell current="talks">
      <PageFrame
        trail={
          <Breadcrumbs label="Du är här" variant="supporting" separator="›">
            <BreadcrumbItem href="/">Startsidan</BreadcrumbItem>
            <BreadcrumbItem href="/conversations">Min AI</BreadcrumbItem>
            <BreadcrumbItem isCurrent>Sjukfrånvaro idag</BreadcrumbItem>
          </Breadcrumbs>
        }
        title="Sjukfrånvaro idag"
        meta={
          <Text type="supporting" color="secondary">
            Samtal med assistenten · frågat på Start i dag 9:42
          </Text>
        }
        label="Samtalet"
        bare
      >
        <ChatLayout density="compact" composer={<Box />}>
          <ChatMessageList density="compact">
            <ChatMessage sender="user" name={<VisuallyHidden>Du</VisuallyHidden>}>
              <ChatMessageBubble variant="filled" metadata={<ChatMessageMetadata timestamp="9:42" />}>
                {SICK.asked}
              </ChatMessageBubble>
            </ChatMessage>
            <ChatMessage sender="assistant" name="Assistenten">
              <ChatMessageBubble variant="ghost" width="100%">
                <VStack gap={4}>
                  <Markdown density="compact" headingLevelStart={3} contentWidth={680}>
                    {SICK.answer}
                  </Markdown>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Badge variant="warning" label="Ändrat sedan svaret" />
                    <Text type="supporting">
                      Vem är på plats i dag? lästes om 9:52 och har 4 frånvarande. När svaret skrevs 9:42 var de 3.
                    </Text>
                  </HStack>
                  <Underlag sources={SICK.sources}>
                    <AwayRead narrow={narrow} later />
                    <PayrollRead />
                  </Underlag>
                  <Text type="supporting" color="secondary">
                    9:42 · Svar från gpt-6-luna
                  </Text>
                </VStack>
              </ChatMessageBubble>
            </ChatMessage>
          </ChatMessageList>
        </ChatLayout>
      </PageFrame>
    </Shell>
  );
}

export default function Svar() {
  const v = variant();
  if (v === 'minai') return <Conversation />;
  return <Start scene={SCENES[v] ?? SICK} />;
}
