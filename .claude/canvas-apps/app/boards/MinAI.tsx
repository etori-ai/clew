// PROPOSED (2026-12-11, "one assistant, one catalogue"): Min AI, the place that was "Samtal", as a window of its own.
// v=fil: a new conversation with a file left in the box, before it is sent. v=svar: the answer, with what was read,
// a table, a chart and the sources, and the conversation's working set beside it. v=tom: a new conversation.
// v=verktyg: a tool of the catalogue opened beside the conversation with its start filled in; the person starts it.
// v=specialist: an answer the assistant asked an assistant of Eneo's for, marked with whose it is.
// v=kvitto: something the assistant did by itself, a reminder, with its receipt and Ångra.
// Composed as the conversation's page is (`apps/web/src/pages/conversation.tsx`): the transcript and its box in
// ChatLayout, what stands beside it in the layout's end panel behind a resize grip.
import type { ReactNode } from 'react';
import {
  Badge,
  Banner,
  Button,
  Card,
  ChatComposer,
  ChatComposerDrawer,
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatToolCalls,
  CheckboxList,
  CheckboxListItem,
  FormLayout,
  Heading,
  HStack,
  Icon,
  IconButton,
  Layout,
  Link,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
  LayoutPanel,
  List,
  ListItem,
  Markdown,
  ResizeHandle,
  Selector,
  SeriesView,
  Table,
  Text,
  Token,
  VisuallyHidden,
  VStack,
  pixel,
  proportional,
  useMediaQuery,
  useResizable,
  type ChatToolCallItem,
} from '@clew/ui';
import {
  ArrowDownTrayIcon,
  ArrowTopRightOnSquareIcon,
  ClipboardDocumentIcon,
  DocumentTextIcon,
  PaperClipIcon,
  TableCellsIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { MinAi } from '../minai';
import { AiMark, variant } from '../proto';

const PHONE = '(max-width: 768px)';
const ASKED = 'Vilka enheter går över budget i år, och varför?';
const FILE = 'budget-2026.csv';
const ANSWER = `Tre av fjorton enheter ligger över budget efter november. Den största posten är **vikarier och övertid**, följt av den nya hyresnivån från 1 juli.`;
const WHY = `Bergsåkers skola står för nästan två tredjedelar av avvikelsen. Där har vikariekostnaden ökat sedan september, samtidigt som två lokalärenden om ventilation är öppna.`;

const CALLS: ChatToolCallItem[] = [
  { key: 'f', name: 'Läste filen', target: 'budget-2026.csv, 1 840 rader', status: 'complete', duration: '0,4 s' },
  { key: 'e', name: 'Läste utfall per enhet', target: 'Ekonomisystemet', status: 'complete', duration: '1,8 s' },
  { key: 'p', name: 'Läste vikarier och övertid', target: 'Personalsystemet', status: 'complete', duration: '2,1 s' },
  { key: 'a', name: 'Läste öppna lokalärenden', target: 'Ärenden', status: 'complete', duration: '0,9 s' },
  { key: 'r', name: 'Räknade på fyra tabeller', target: 'Räknebordet', status: 'complete', duration: '1,2 s' },
];

interface Over {
  id: string;
  unit: string;
  budget: string;
  actual: string;
  diff: string;
}
const OVER: Over[] = [
  { id: 'b', unit: 'Bergsåkers skola', budget: '41 200', actual: '44 930', diff: '+3 730' },
  { id: 's', unit: 'Skönsmons skola', budget: '38 600', actual: '40 150', diff: '+1 550' },
  { id: 'g', unit: 'Granloholms förskola', budget: '12 900', actual: '13 480', diff: '+580' },
];
const number = (header: string, cell: (r: Over) => ReactNode) => ({
  key: header,
  header,
  align: 'end' as const,
  width: proportional(1, { minWidth: 110 }),
  renderCell: cell,
});

/** What the person sent: the file as a row of its own over their words, as the conversation's page draws it. */
function Asked() {
  return (
    <ChatMessage sender="user" name={<VisuallyHidden>Du</VisuallyHidden>}>
      <HStack gap={1} wrap="wrap">
        <Token size="md" label={FILE} icon={<Icon icon={DocumentTextIcon} size="sm" />} />
      </HStack>
      <ChatMessageBubble variant="filled">{ASKED}</ChatMessageBubble>
    </ChatMessage>
  );
}

function Answered() {
  const narrow = useMediaQuery(PHONE);
  return (
    <ChatMessage sender="assistant" name="Min AI">
      <ChatMessageBubble variant="ghost" width="100%">
        <VStack gap={4}>
          <ChatToolCalls calls={CALLS} label="Läste filen och tre system · 5 steg" defaultIsExpanded />
          <Markdown density="compact" headingLevelStart={3} contentWidth={680}>
            {ANSWER}
          </Markdown>
          <VStack gap={2}>
            <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
              <Text weight="semibold" id="over-budget">
                Enheter över budget, januari till november
              </Text>
              <Button
                size="sm"
                variant="ghost"
                label="Hämta som CSV"
                icon={<Icon icon={ArrowDownTrayIcon} size="sm" />}
              />
            </HStack>
            {narrow ? (
              // On a phone a table is a list, as the app's own table view is (1.4.10).
              <Card padding={2}>
                <List hasDividers aria-labelledby="over-budget">
                  {OVER.map(r => (
                    <ListItem
                      key={r.id}
                      label={r.unit}
                      description={`Budget ${r.budget} · Utfall ${r.actual}`}
                      endContent={<Text weight="semibold">{r.diff}</Text>}
                    />
                  ))}
                </List>
              </Card>
            ) : (
              <Card padding={0}>
                <Table<Over>
                  aria-labelledby="over-budget"
                  data={OVER}
                  idKey="id"
                  density="compact"
                  hasHover
                  columns={[
                    {
                      key: 'unit',
                      header: 'Enhet',
                      width: proportional(2, { minWidth: 180 }),
                      renderCell: r => <Text weight="semibold">{r.unit}</Text>,
                    },
                    number('Budget, tkr', r => r.budget),
                    number('Utfall, tkr', r => r.actual),
                    number('Avvikelse, tkr', r => <Text weight="semibold">{r.diff}</Text>),
                  ]}
                />
              </Card>
            )}
          </VStack>
          <Card padding={4}>
            <SeriesView
              chart="bar"
              series={{
                title: 'Avvikelse per orsak',
                unit: 'tkr',
                period: 'Januari till november 2026',
                dataAt: '2026-12-11T09:12:00Z',
                axis: 'category',
                categories: ['Vikarier och övertid', 'Lokalhyra, ny nivå', 'Läromedel'],
                series: [{ id: 'diff', label: 'Avvikelse', role: 'actual', values: [3410, 1640, 810] }],
              }}
            />
          </Card>
          <Markdown density="compact" headingLevelStart={3} contentWidth={680}>
            {WHY}
          </Markdown>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              Källor
            </Text>
            <Token size="sm" label={FILE} icon={<Icon icon={DocumentTextIcon} size="sm" />} />
            <Token size="sm" label="Ekonomisystemet" href="#" />
            <Token size="sm" label="Personalsystemet" href="#" />
            <Token size="sm" label="Ärenden" href="#" />
          </HStack>
          <HStack gap={2} wrap="wrap">
            <Button
              size="sm"
              variant="ghost"
              label="Kopiera svaret"
              icon={<Icon icon={ClipboardDocumentIcon} size="sm" />}
            />
          </HStack>
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

const MATERIAL = [
  { id: 'f', name: 'budget-2026.csv', from: 'Din fil', rows: '1 840 rader', file: true },
  { id: 'e', name: 'Utfall per enhet', from: 'Ekonomisystemet', rows: '2 310 rader' },
  { id: 'p', name: 'Vikarier och övertid', from: 'Personalsystemet', rows: '412 rader' },
  { id: 'a', name: 'Öppna lokalärenden', from: 'Ärenden', rows: '86 rader' },
];
/** The conversation's working set: what the workbench holds for this conversation, and when it goes. */
function WorkingSet() {
  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader padding={5} hasDivider>
          <VStack gap={1}>
            <HStack justify="between" vAlign="center" gap={3}>
              <Heading level={2}>Arbetsmaterial</Heading>
              <IconButton
                size="sm"
                variant="ghost"
                label="Stäng arbetsmaterialet"
                icon={<Icon icon={XMarkIcon} size="sm" />}
              />
            </HStack>
            <Text type="supporting" color="secondary">
              Det Min AI räknar på i det här samtalet. Det sparas inte i Clew.
            </Text>
          </VStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={3}>
          <List aria-label="Arbetsmaterial">
            {MATERIAL.map(m => (
              <ListItem
                key={m.id}
                startContent={<Icon icon={m.file ? DocumentTextIcon : TableCellsIcon} size="sm" color="secondary" />}
                label={m.name}
                description={`${m.from} · ${m.rows}`}
              />
            ))}
          </List>
        </LayoutContent>
      }
      footer={
        <LayoutFooter padding={4}>
          <VStack gap={3}>
            <Text type="supporting" color="secondary">
              Tas bort av sig självt i morgon kl. 09.12.
            </Text>
            <HStack gap={2} wrap="wrap">
              <Button size="sm" variant="secondary" label="Ta bort nu" />
            </HStack>
          </VStack>
        </LayoutFooter>
      }
    />
  );
}

/** Min AI's box. A file is left with the paperclip or dropped on the box, and stands in the drawer until it is sent. */
function Box({ value, file = false }: { value?: string; file?: boolean }) {
  return (
    <VStack gap={2}>
      <ChatComposer
        onSubmit={() => {}}
        {...(value ? { value, onChange: () => {} } : {})}
        placeholder="Skriv till Min AI"
        density="compact"
        headerActions={
          <IconButton size="sm" variant="ghost" label="Bifoga fil" icon={<Icon icon={PaperClipIcon} size="sm" />} />
        }
        drawer={
          file ? (
            <ChatComposerDrawer>
              <Token
                size="md"
                label={`${FILE} · 1 840 rader`}
                icon={<Icon icon={DocumentTextIcon} size="sm" />}
                onRemove={() => {}}
              />
            </ChatComposerDrawer>
          ) : undefined
        }
      />
      <Text type="supporting" color="secondary" align="center">
        {file
          ? 'Filen räknas på och tas bort inom ett dygn. Den sparas inte i Clew.'
          : 'Min AI kan ha fel. Kontrollera viktiga uppgifter.'}
      </Text>
    </VStack>
  );
}

function Greeting() {
  return (
    <VStack gap={2} hAlign="center">
      <AiMark />
      <Heading level={1}>Hej Hillevi! Vad vill du ha hjälp med?</Heading>
      <Text color="secondary" align="center">
        Min AI läser i systemen som du, räknar på filer du lämnar och kan sätta påminnelser.
      </Text>
    </VStack>
  );
}

const nothing = () => {};

/** A plain question and a plain answer, for the boards whose point stands beside or under the answer. */
function Said({ children }: { children: string }) {
  return (
    <ChatMessage sender="user" name={<VisuallyHidden>Du</VisuallyHidden>}>
      <ChatMessageBubble variant="filled">{children}</ChatMessageBubble>
    </ChatMessage>
  );
}
function Reply({
  name = 'Min AI',
  calls,
  label,
  children,
  under,
}: {
  name?: string;
  calls?: ChatToolCallItem[];
  label?: string;
  children: string;
  under?: ReactNode;
}) {
  return (
    <ChatMessage sender="assistant" name={name}>
      <ChatMessageBubble variant="ghost" width="100%">
        <VStack gap={4}>
          {calls && <ChatToolCalls calls={calls} {...(label ? { label } : {})} defaultIsExpanded />}
          <Markdown density="compact" headingLevelStart={3} contentWidth={680}>
            {children}
          </Markdown>
          {under}
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

/** What stands beside the conversation, in one frame whatever it is: a title, a line that says what it is and whose. */
function Beside({
  title,
  line,
  close,
  children,
  foot,
  inset = 5,
}: {
  title: string;
  line: string;
  close: string;
  children: ReactNode;
  foot: ReactNode;
  inset?: 3 | 5;
}) {
  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader padding={5} hasDivider>
          <VStack gap={1}>
            <HStack justify="between" vAlign="center" gap={3}>
              <Heading level={2}>{title}</Heading>
              <IconButton size="sm" variant="ghost" label={close} icon={<Icon icon={XMarkIcon} size="sm" />} />
            </HStack>
            <Text type="supporting" color="secondary">
              {line}
            </Text>
          </VStack>
        </LayoutHeader>
      }
      content={<LayoutContent padding={inset}>{children}</LayoutContent>}
      footer={<LayoutFooter padding={4}>{foot}</LayoutFooter>}
    />
  );
}

const PERIODS = [
  { value: '2026-11', label: 'November 2026' },
  { value: '2026-10', label: 'Oktober 2026' },
  { value: '2026-09', label: 'September 2026' },
];
const DEPARTMENTS = [
  { value: 'bou', label: 'Barn- och utbildningsförvaltningen' },
  { value: 'von', label: 'Vård- och omsorgsförvaltningen' },
  { value: 'ksk', label: 'Kommunstyrelsekontoret' },
];
/** The tool's start, as its own page draws it (`apps/web/src/components/tools/tool-form.tsx`), with what the assistant filled in. */
function ToolStart() {
  return (
    <VStack gap={5}>
      <Banner
        status="info"
        title="Min AI har fyllt i period och förvaltning"
        description="Inget startas förrän du trycker på Starta. Ändra det som inte stämmer."
        collapsible={false}
      />
      <FormLayout defaultOptionality="required">
        <Selector label="Period" options={PERIODS} value="2026-11" onChange={nothing} width="100%" />
        <Selector label="Förvaltning" options={DEPARTMENTS} value="bou" onChange={nothing} width="100%" />
        <CheckboxList label="Ta med" value={['utfall', 'prognos']} onChange={nothing}>
          <CheckboxListItem value="utfall" label="Utfall mot budget" />
          <CheckboxListItem value="prognos" label="Helårsprognos" />
          <CheckboxListItem value="kommentar" label="Kommentarer per enhet" />
        </CheckboxList>
      </FormLayout>
    </VStack>
  );
}

/** What the assistant did by itself, said where it did it: what, when, and the way to take it back. */
function Receipt() {
  return (
    <Card variant="row-success" padding={3}>
      <VStack gap={2} paddingInlineStart={2}>
        <VStack gap={0.5}>
          <Text type="eyebrow">Gjort av Min AI</Text>
          <Text weight="bold">Påminnelse: stäm av konto 1930 inför bokslutet</Text>
          <Text type="supporting" color="secondary">
            Fredag 18 december kl. 09.00 · Kommer som en rad under Behöver dig
          </Text>
        </VStack>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button size="sm" variant="secondary" label="Ångra" />
          <Link href="/conversations/tasks">Visa under Uppdrag</Link>
        </HStack>
      </VStack>
    </Card>
  );
}

interface Scene {
  current: string;
  title: string;
  when: string;
  /** At the end of the title's line: what the conversation holds beside it. */
  action?: ReactNode;
  messages: ReactNode;
  /** What stands beside the transcript, and what its landmark is called. */
  beside?: { label: string; width: number; body: ReactNode };
}

export default function MinAiBoard() {
  // A variant named with `-mobil` is the same scene captured at a phone's width.
  const v = variant().replace(/-mobil$/, '');
  const scenes: Record<string, Scene> = {
    svar: {
      current: 'budget',
      title: 'Enheter över budget',
      when: 'I dag kl. 09.12',
      action: (
        <Button
          variant="secondary"
          size="sm"
          label="Arbetsmaterial"
          aria-expanded
          icon={<Icon icon={TableCellsIcon} size="sm" />}
          endContent={<Badge label="4" />}
        />
      ),
      messages: (
        <>
          <Asked />
          <Answered />
        </>
      ),
      beside: { label: 'Arbetsmaterial', width: 360, body: <WorkingSet /> },
    },
    verktyg: {
      current: 'rapport',
      title: 'Månadsrapport för november',
      when: 'I dag kl. 10.40',
      messages: (
        <>
          <Said>Gör månadsrapporten för november för barn och utbildning.</Said>
          <Reply
            label="Letade bland dina verktyg · 2 steg"
            calls={[
              {
                key: 'f',
                name: 'Letade bland dina verktyg',
                target: 'Katalogen',
                status: 'complete',
                duration: '0,2 s',
              },
              { key: 'o', name: 'Hämtade verktygets formulär', target: 'Eneo', status: 'complete', duration: '0,6 s' },
            ]}
          >
            {`Det finns ett verktyg för det: **Skapa månadsrapport**. Jag har öppnat det här bredvid och fyllt i period och förvaltning efter din fråga.\n\nKontrollera uppgifterna och tryck på Starta när du vill. Jag startar aldrig ett verktyg själv.`}
          </Reply>
        </>
      ),
      beside: {
        label: 'Skapa månadsrapport',
        width: 460,
        body: (
          <Beside
            title="Skapa månadsrapport"
            line="Verktyg från Eneo, kommunens AI-tjänst. Du hittar det också i ingången Ekonomi."
            close="Stäng verktyget"
            foot={
              <HStack gap={2} wrap="wrap">
                <Button variant="primary" label="Starta" />
                <Button variant="secondary" label="Öppna verktygets sida" href="#" />
              </HStack>
            }
          >
            <ToolStart />
          </Beside>
        ),
      },
    },
    specialist: {
      current: 'representation',
      title: 'Regler för representation',
      when: '24 november',
      messages: (
        <>
          <Said>Får vi bjuda styrgruppen på lunch när projektet avslutas?</Said>
          <Reply
            calls={[
              { key: 'c', name: 'Frågade Ekonomiassistenten', target: 'Eneo', status: 'complete', duration: '6,2 s' },
            ]}
          >
            {`Det här är en fråga om kommunens regler, så jag frågade **Ekonomiassistenten**, som har riktlinjerna. Bara din fråga skickades dit.`}
          </Reply>
          <Reply
            name="Ekonomiassistenten, assistent i Eneo"
            under={
              <VStack gap={3}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text type="supporting" color="secondary">
                    Källor
                  </Text>
                  <Token
                    size="sm"
                    label="Riktlinjer för representation, avsnitt 4"
                    icon={<Icon icon={DocumentTextIcon} size="sm" />}
                    href="#"
                  />
                </HStack>
                <HStack gap={2} wrap="wrap">
                  <Button size="sm" variant="secondary" label="Fortsätt med Ekonomiassistenten" />
                  <Button
                    size="sm"
                    variant="ghost"
                    label="Kopiera svaret"
                    icon={<Icon icon={ClipboardDocumentIcon} size="sm" />}
                  />
                </HStack>
              </VStack>
            }
          >
            {`Ja, det räknas som **intern representation** och är tillåtet när ett projekt avslutas.\n\n- Högst 150 kronor per person, exklusive moms.\n- Syfte och deltagare ska stå på underlaget.\n- Alkohol ingår inte.`}
          </Reply>
        </>
      ),
    },
    kvitto: {
      current: 'bokslut',
      title: 'Påminnelse inför bokslutet',
      when: 'I dag kl. 11.05',
      messages: (
        <>
          <Said>Påminn mig på fredag klockan nio att stämma av konto 1930 inför bokslutet.</Said>
          <Reply under={<Receipt />}>{`Klart. Jag påminner dig fredag 18 december klockan 09.00.`}</Reply>
        </>
      ),
    },
  };
  const scene = scenes[v];
  // On a phone nothing stands beside the transcript: the button on the title's line opens it as a page of its own.
  const narrow = useMediaQuery(PHONE);
  const pane = useResizable({ defaultSize: scene?.beside?.width ?? 360, minSize: 300, maxSize: pixel(560) });
  // A new conversation, as the `ai-chat-landing` template holds it: the greeting and the box in one centred measure.
  if (!scene)
    return (
      <MinAi page="talks">
        <Layout
          height="fill"
          contentWidth={760}
          padding={6}
          content={
            <LayoutContent label="Nytt samtal">
              <VStack gap={8} height="100%" vAlign="center">
                <Greeting />
                <Box {...(v === 'tom' ? {} : { value: ASKED, file: true })} />
              </VStack>
            </LayoutContent>
          }
        />
      </MinAi>
    );
  return (
    <MinAi page="talks" current={scene.current}>
      <Layout
        height="fill"
        {...(scene.beside ? {} : { contentWidth: 880 })}
        header={
          <LayoutHeader padding={5} hasDivider>
            <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
              <VStack gap={0.5}>
                <Heading level={1}>{scene.title}</Heading>
                <Text type="supporting" color="secondary">
                  {scene.when}
                </Text>
              </VStack>
              {scene.action}
            </HStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} label="Samtalet">
            {/* As the conversation's page holds it: the chat column is the content's full height, so the box stays docked. */}
            <HStack justify="center" height="100%">
              <VStack height="100%" width="100%" {...(scene.beside ? {} : { maxWidth: 880 })}>
                <ChatLayout density="compact" composer={<Box />}>
                  <ChatMessageList density="compact">{scene.messages}</ChatMessageList>
                </ChatLayout>
              </VStack>
            </HStack>
          </LayoutContent>
        }
        end={
          scene.beside && !narrow ? (
            <>
              <ResizeHandle
                direction="horizontal"
                isReversed
                hasDivider
                resizable={pane.props}
                label="Ändra rutans bredd"
              />
              <LayoutPanel
                width={pane.size}
                padding={0}
                hasDivider={false}
                isScrollable={false}
                role="complementary"
                label={scene.beside.label}
              >
                {scene.beside.body}
              </LayoutPanel>
            </>
          ) : undefined
        }
      />
    </MinAi>
  );
}
