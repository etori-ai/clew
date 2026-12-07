// PROPOSED (2026-12-04): an entrance is edited where it is read. The rows under Administration › Ingångar (Innehåll,
// Inställningar, "Lägg till från anslutna system") are replaced by one workspace, the one a guidance page already has
// (`EditorPanel`, `EditorBlock` of `@clew/ui`, after Astryx's `editor` template): the entrance drawn as its reader
// meets it, a card selected on it, and its fields beside it. Administration keeps what only an administrator does.
// v=las: the entrance as the one who keeps it reads it. v=redigera: the workspace, nothing selected.
// v=kort: a card selected. v=lagg: adding from connected systems. v=ingangen: the entrance's own properties.
// v=ny: making an entrance. v=tom: the new entrance, empty. v=admin: what is left in Administration.
// v=mobil: the workspace on a phone.
import type { ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  CheckboxList,
  CheckboxListItem,
  ClickableCard,
  Divider,
  DropdownMenu,
  DropdownMenuItem,
  EditorBlock,
  EditorPanel,
  EmptyState,
  FigureRow,
  FileInput,
  FormLayout,
  Grid,
  Heading,
  HStack,
  Icon,
  IconButton,
  KeyFigure,
  Link,
  List,
  ListItem,
  MultiSelector,
  RadioList,
  RadioListItem,
  Section,
  SegmentedControl,
  SegmentedControlItem,
  Selector,
  StackItem,
  Tab,
  TabList,
  Table,
  Text,
  TextInput,
  ToggleButton,
  VStack,
  pixel,
  proportional,
  useMediaQuery,
} from '@clew/ui';
import {
  AdjustmentsHorizontalIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  DocumentTextIcon,
  HashtagIcon,
  LinkIcon,
  PencilSquareIcon,
  PlusIcon,
  Squares2X2Icon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { PageFrame } from '../frame';
import { Door, Shell, variant } from '../proto';
import { Kind, Moves, SectionsPanel, State } from '../admin';

const nothing = () => {};

interface Figure {
  id: string;
  label: string;
  value: string;
  tone?: 'success' | 'warning' | 'error';
  line: string;
  foot: string;
}
const FIGURES: Figure[] = [
  { id: 'sjuk', label: 'Sjukfrånvaro', value: '5,8 %', line: 'november 2026 · 7,1 % i fjol', foot: 'Beslutsstödet' },
  {
    id: 'ekonomi',
    label: 'Ekonomi, avvikelse mot budget',
    value: '−5,1 mnkr',
    line: 'Helårsprognos mot helårsbudget',
    foot: 'Beslutsstödet',
  },
  { id: 'pass', label: 'Pass utan vikarie', value: '3', tone: 'warning', line: 'Vecka 50', foot: 'Tidrapporteringen' },
  {
    id: 'tillbud',
    label: 'Öppna tillbud',
    value: '3',
    tone: 'error',
    line: '3 äldre än 14 dagar',
    foot: 'Avvikelsesystemet',
  },
];
interface Item {
  id: string;
  kind: 'Verktyg' | 'Sida' | 'Assistent' | 'Länk';
  from: string;
  name: string;
  line: string;
  /** What the editor is told of the card, under it. */
  mark?: string;
}
interface Part {
  id: string;
  title: string;
  about: string;
  items: Item[];
}
const ADDED: Item = {
  id: 'avvikelser',
  kind: 'Verktyg',
  from: 'Avvikelsesystemet',
  name: 'Avvikelser och tillbud',
  line: 'Öppna avvikelser och tillbud på din enhet.',
};
const PARTS: Part[] = [
  {
    id: 'verktyg',
    title: 'Verktyg',
    about: 'Det du gör som chef, samlat från flera system.',
    items: [
      {
        id: 'ledighet',
        kind: 'Verktyg',
        from: 'Personalsystemet',
        name: 'Ledighetsansökningar',
        line: 'Ansökningar som väntar på ditt beslut.',
      },
      {
        id: 'fakturor',
        kind: 'Verktyg',
        from: 'Ekonomisystemet',
        name: 'Fakturor att attestera',
        line: 'Fakturor som väntar på din attest.',
      },
      {
        id: 'franvaro',
        kind: 'Verktyg',
        from: 'Personalsystemet',
        name: 'Frånvaro per person',
        line: 'Vem som är frånvarande och hur länge.',
      },
      {
        id: 'pass',
        kind: 'Verktyg',
        from: 'Tidrapporteringen',
        name: 'Dagens pass',
        line: 'Dagens pass på din enhet.',
      },
      {
        id: 'utskick',
        kind: 'Verktyg',
        from: 'Eneo',
        name: 'Utskick',
        line: 'Ett brev till hushållen i områdena du väljer, som en PDF.',
      },
      {
        id: 'hr',
        kind: 'Assistent',
        from: 'Eneo',
        name: 'HR-assistenten',
        line: 'Svarar på frågor om avtal, ledighet och arbetsrätt.',
      },
    ],
  },
  {
    id: 'vagledning',
    title: 'Vägledning',
    about: 'Så gör du, steg för steg.',
    items: [
      {
        id: 'rehab',
        kind: 'Sida',
        from: 'Vägledning',
        name: 'Rehabilitering steg för steg',
        line: 'Från första sjukdagen till avslut, med vad du ska göra när.',
      },
      {
        id: 'anstallning',
        kind: 'Länk',
        from: 'Intranätet',
        name: 'Anställning och arbetsmiljö',
        line: 'Det som gäller för anställning och ditt arbetsmiljöansvar.',
      },
    ],
  },
];
const kindLine = (item: Item) => (item.kind === 'Sida' ? 'Vägledning' : `${item.kind} · ${item.from}`);

/** A card's words, as `item-card.tsx` draws them for the reader. */
function ItemWords({ item }: { item: Item }) {
  return (
    <VStack gap={1}>
      <Kind>{kindLine(item)}</Kind>
      <Text weight="bold">{item.name}</Text>
      <Text type="supporting" color="secondary">
        {item.line}
      </Text>
    </VStack>
  );
}
/** A figure's words, as `KeyFigure` draws them for the reader. */
function FigureWords({ figure }: { figure: Figure }) {
  return (
    <VStack gap={1} paddingInline={1}>
      <HStack justify="between" vAlign="start" gap={2}>
        <Text type="eyebrow">{figure.label}</Text>
        <Icon icon={ArrowRightIcon} size="sm" color="secondary" />
      </HStack>
      <Text type="display-3" color={figure.tone ?? 'accent'}>
        {figure.value}
      </Text>
      <VStack gap={0}>
        <Text type="supporting" color="secondary">
          {figure.line}
        </Text>
        <Text type="supporting" color="secondary">
          {figure.foot}
        </Text>
      </VStack>
    </VStack>
  );
}
function Title({ title, about, end }: { title: string; about: string; end?: ReactNode }) {
  return (
    <HStack gap={3} vAlign="end" justify="between" wrap="wrap">
      <VStack gap={0.5}>
        <Heading level={2}>{title}</Heading>
        <Text type="supporting" color="secondary">
          {about}
        </Text>
      </VStack>
      {end}
    </HStack>
  );
}
const Views = ({ fill = false }: { fill?: boolean }) => (
  <SegmentedControl label="Visa som" value="manager" onChange={nothing} {...(fill ? { layout: 'fill' as const } : {})}>
    <SegmentedControlItem value="manager" label="Chef" />
    <SegmentedControlItem value="new" label="Ny som chef" />
  </SegmentedControl>
);

/** v=las: the reader's page, with the one new thing on it for whoever keeps the entrance: the way into editing it. */
function Read() {
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        cards
        title="Chef"
        meta="Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef."
        actions={
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Views />
            <Button variant="secondary" label="Redigera" icon={<Icon icon={PencilSquareIcon} />} href="#" />
            <Door />
          </HStack>
        }
      >
        <VStack gap={8}>
          <VStack as="section" gap={3}>
            <Title title="Din enhet" about="Nyckeltalen för det du leder." />
            <FigureRow>
              {FIGURES.map(f => (
                <KeyFigure key={f.id} name={`${f.label} ${f.value}`} {...f} href="#" />
              ))}
            </FigureRow>
          </VStack>
          {PARTS.map(part => (
            <VStack as="section" gap={3} key={part.id}>
              <Title title={part.title} about={part.about} />
              <Grid columns={{ minWidth: 340 }} gap={3}>
                {part.items.map(item => (
                  <ClickableCard key={item.id} label={item.name} href="#" padding={4} height="100%">
                    <ItemWords item={item} />
                  </ClickableCard>
                ))}
              </Grid>
            </VStack>
          ))}
        </VStack>
      </PageFrame>
    </Shell>
  );
}

/** What a section carries at the end of its heading while the entrance is edited. */
function SectionTools({ name, first, last }: { name: string; first: boolean; last: boolean }) {
  return (
    <HStack gap={1} vAlign="center">
      <Button size="sm" variant="secondary" label="Lägg till" icon={<Icon icon={PlusIcon} size="sm" />} />
      <IconButton
        variant="ghost"
        size="sm"
        label={`Ändra avsnittet ${name}`}
        tooltip="Ändra rubrik och rad"
        icon={<Icon icon={PencilSquareIcon} size="sm" />}
      />
      <Moves name={`avsnittet ${name}`} first={first} last={last} />
    </HStack>
  );
}
const Mark = ({ children }: { children: string }) => <Badge variant="warning" label={children} />;

/** The entrance on the canvas: the reader's page, each card selectable, each section with its tools. */
function EntranceCanvas({
  selected,
  parts = PARTS,
  columns = 240,
}: {
  selected?: string | undefined;
  parts?: Part[];
  columns?: number;
}) {
  return (
    <VStack gap={8} role="group" aria-label="Ingången">
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Views />
        <Button size="sm" variant="ghost" label="Ny vy" icon={<Icon icon={PlusIcon} size="sm" />} />
      </HStack>
      <VStack as="section" gap={3}>
        <Title
          title="Din enhet"
          about="Nyckeltalen för det du leder."
          end={<SectionTools name="Din enhet" first last={false} />}
        />
        <Grid columns={{ minWidth: columns }} gap={3}>
          {FIGURES.map((f, i) => (
            <EditorBlock
              key={f.id}
              id={`f-${f.id}`}
              label={`Siffra, ${f.label}, ${i + 1} av ${FIGURES.length}`}
              isSelected={selected === f.id}
              onSelectedChange={nothing}
            >
              <FigureWords figure={f} />
            </EditorBlock>
          ))}
        </Grid>
      </VStack>
      {parts.map((part, p) => (
        <VStack as="section" gap={3} key={part.id}>
          <Title
            title={part.title}
            about={part.about}
            end={<SectionTools name={part.title} first={false} last={p === parts.length - 1} />}
          />
          <Grid columns={{ minWidth: columns }} gap={3}>
            {part.items.map((item, i) => (
              <EditorBlock
                key={item.id}
                id={`i-${item.id}`}
                label={`${item.kind}, ${item.name}, ${i + 1} av ${part.items.length}`}
                isSelected={selected === item.id}
                onSelectedChange={nothing}
                marks={item.mark ? <Mark>{item.mark}</Mark> : undefined}
              >
                <ItemWords item={item} />
              </EditorBlock>
            ))}
          </Grid>
        </VStack>
      ))}
      <HStack>
        <Button variant="secondary" label="Nytt avsnitt" icon={<Icon icon={PlusIcon} />} />
      </HStack>
    </VStack>
  );
}

/** The panel's two tabs, as `EditorTabs` composes them; the first is named for what an entrance holds. */
function Tabs({ tab, children }: { tab: 'content' | 'properties'; children: ReactNode }) {
  return (
    <VStack gap={4}>
      <VStack gap={0}>
        <TabList layout="fill" role="tablist" aria-label="Redigera ingången" value={tab} onChange={nothing}>
          <Tab value="content" label="Innehåll" />
          <Tab value="properties" label="Egenskaper" />
        </TabList>
        <Divider />
      </VStack>
      <Section variant="transparent" padding={4} role="tabpanel" aria-label={tab}>
        {children}
      </Section>
    </VStack>
  );
}

const KINDS = [
  { label: 'Avsnitt', about: 'En rubrik och det som hör till den', icon: HashtagIcon },
  { label: 'Från anslutna system', about: 'Verktyg, siffror, assistenter och åtgärder', icon: Squares2X2Icon },
  { label: 'Vägledningssida', about: 'En sida du skriver här, från block', icon: DocumentTextIcon },
  { label: 'Länk', about: 'En adress utanför ingången', icon: LinkIcon },
];
/** Innehåll: what may be added, the view's sections in order, and the entrance's guidance pages. */
function ContentTab({ empty = false }: { empty?: boolean }) {
  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={3}>Lägg till</Heading>
        <List aria-label="Att lägga till" density="compact">
          {KINDS.map(k => (
            <ListItem
              key={k.label}
              label={k.label}
              description={k.about}
              startContent={<Icon icon={k.icon} color="secondary" />}
              onClick={nothing}
            />
          ))}
        </List>
      </VStack>
      {!empty && (
        <>
          <VStack gap={1}>
            <Heading level={3}>Avsnitt i vyn Chef</Heading>
            <List aria-label="Avsnitt i vyn Chef" density="compact">
              <ListItem
                label="Din enhet"
                description="4 siffror"
                onClick={nothing}
                endContent={<Moves name="Din enhet" first />}
              />
              <ListItem label="Verktyg" description="6 kort" onClick={nothing} endContent={<Moves name="Verktyg" />} />
              <ListItem
                label="Vägledning"
                description="2 kort"
                onClick={nothing}
                endContent={<Moves name="Vägledning" last />}
              />
            </List>
          </VStack>
          <VStack gap={1}>
            <Heading level={3}>Ingångens sidor</Heading>
            <List aria-label="Ingångens sidor" density="compact">
              <ListItem
                label="Rehabilitering steg för steg"
                description="Publicerad · öppnas i samma redigerare"
                href="#"
              />
            </List>
          </VStack>
        </>
      )}
    </VStack>
  );
}

/** Egenskaper of a selected card: the one thing its editor writes, where it stands, and who is offered it. */
function CardProperties() {
  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Kind>Verktyg · Personalsystemet</Kind>
        <Text weight="bold">Ledighetsansökningar</Text>
        <Text type="supporting" color="secondary">
          Namnet kommer från Personalsystemet och ändras där.
        </Text>
      </VStack>
      <FormLayout>
        <TextInput
          label="Rad under namnet"
          description="Det läsaren ser under kortets namn."
          value="Ansökningar som väntar på ditt beslut."
          onChange={nothing}
        />
        <Selector
          label="Avsnitt"
          options={[
            { value: 'enhet', label: 'Din enhet' },
            { value: 'verktyg', label: 'Verktyg' },
            { value: 'vagledning', label: 'Vägledning' },
          ]}
          value="verktyg"
          onChange={nothing}
        />
      </FormLayout>
      <VStack gap={0}>
        <Text weight="semibold">Erbjuds 112 av 112 läsare</Text>
        <Text type="supporting" color="secondary">
          Alla som får läsa ingången får också använda verktyget.
        </Text>
      </VStack>
      <Divider />
      <HStack gap={2} vAlign="center" justify="between">
        <Text type="supporting" color="secondary">
          Kort 1 av 6 i Verktyg
        </Text>
        <Moves name="Ledighetsansökningar" first />
      </HStack>
    </VStack>
  );
}

interface Offer {
  name: string;
  about: string;
  from: string;
  offered: string;
  added?: boolean;
}
const OFFERS: Offer[] = [
  {
    name: 'Avvikelser och tillbud',
    about: 'Öppna avvikelser och tillbud på enheten.',
    from: 'Avvikelsesystemet',
    offered: 'Alla 112',
    added: true,
  },
  {
    name: 'Rapportera tillbud',
    about: 'Anmäl en händelse eller en risk.',
    from: 'Avvikelsesystemet',
    offered: 'Alla 112',
  },
  {
    name: 'Mina beställningar',
    about: 'Det du har beställt eller felanmält.',
    from: 'IT-servicedesken',
    offered: 'Alla 112',
  },
  { name: 'Mötesrum', about: 'Rum som kan bokas i kalendern.', from: 'Kalendern', offered: 'Alla 112' },
  {
    name: 'Sammanfatta en text',
    about: 'En kort sammanfattning i punktform.',
    from: 'Eneo',
    offered: 'Avgörs i Eneo',
  },
  { name: 'Lånekalkylatorn', about: 'Räknar på återbetalning av lån.', from: 'Eneo', offered: 'Avgörs i Eneo' },
  {
    name: 'Mitt pass',
    about: 'Ditt eget pass i dag.',
    from: 'Personalsystemet',
    offered: '0 av 112',
  },
];
/** Innehåll while something of a connected system is chosen: the list stands in the panel, the entrance beside it. */
function OffersTab() {
  return (
    <VStack gap={4}>
      <HStack>
        <Button size="sm" variant="ghost" label="Tillbaka" icon={<Icon icon={ArrowLeftIcon} size="sm" />} />
      </HStack>
      <VStack gap={0.5}>
        <Heading level={3}>Lägg till i Verktyg</Heading>
        <Text type="supporting" color="secondary">
          Du ser det du själv får använda.
        </Text>
      </VStack>
      <VStack gap={2}>
        <TextInput
          label="Sök"
          isLabelHidden
          type="search"
          size="sm"
          width="100%"
          placeholder="Namn eller beskrivning"
          startIcon="search"
          value=""
          onChange={nothing}
        />
        <Selector
          label="Från"
          isLabelHidden
          placeholder="Från alla system"
          size="sm"
          options={[{ value: 'eneo', label: 'Eneo' }]}
          value={null}
          onChange={nothing}
        />
      </VStack>
      <List aria-label="Det du kan lägga till" hasDividers>
        {OFFERS.map(o => (
          <ListItem
            key={o.name}
            label={o.name}
            description={
              <VStack gap={0}>
                <Text type="supporting" color="secondary">
                  {o.about}
                </Text>
                <Text type="supporting" color="secondary">
                  {o.from} · {o.offered === 'Avgörs i Eneo' ? o.offered : `Erbjuds ${o.offered.toLowerCase()}`}
                </Text>
              </VStack>
            }
            endContent={
              o.added ? (
                <Badge variant="success" label="Tillagd" />
              ) : (
                <Button size="sm" variant="secondary" label="Lägg till" />
              )
            }
          />
        ))}
      </List>
    </VStack>
  );
}

/** Egenskaper with nothing selected: the entrance itself. Who keeps it is said, and changed by an administrator. */
function EntranceProperties() {
  return (
    <VStack gap={6}>
      <VStack gap={3}>
        <Heading level={3}>Ingången</Heading>
        <FormLayout>
          <TextInput label="Namn" value="Chef" onChange={nothing} />
          <TextInput
            label="Beskrivning"
            description="Raden under ingångens namn."
            value="Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef."
            onChange={nothing}
          />
        </FormLayout>
      </VStack>
      <VStack gap={3}>
        <RadioList label="Vem får läsa ingången" value="selected" onChange={nothing}>
          <RadioListItem value="all" label="Alla som är inloggade" />
          <RadioListItem value="selected" label="Endast valda" description="Andra ser inte att ingången finns." />
        </RadioList>
        <CheckboxList label="Roller" value={['manager']} onChange={nothing}>
          <CheckboxListItem value="manager" label="Chefer" />
          <CheckboxListItem value="employee" label="Medarbetare" />
        </CheckboxList>
        <MultiSelector
          label="Enheter"
          placeholder="Välj enheter"
          value={[]}
          onChange={nothing}
          options={[{ value: 'hr', label: 'HR-avdelningen' }]}
        />
      </VStack>
      <VStack gap={1}>
        <HStack justify="between" vAlign="center">
          <Heading level={3}>Vyer</Heading>
          <Button size="sm" variant="ghost" label="Ny vy" icon={<Icon icon={PlusIcon} size="sm" />} />
        </HStack>
        <List aria-label="Vyer" density="compact">
          <ListItem
            label="Chef"
            description="Visas först för Chefer"
            onClick={nothing}
            endContent={<Moves name="vyn Chef" first />}
          />
          <ListItem
            label="Ny som chef"
            description="Visas först för alla"
            onClick={nothing}
            endContent={<Moves name="vyn Ny som chef" last />}
          />
        </List>
      </VStack>
      <VStack gap={1}>
        <Heading level={3}>Redaktörer</Heading>
        <Text>HR-avdelningen</Text>
        <Text type="supporting" color="secondary">
          Vilka som håller ingången ändras av en administratör, under Administration › Ingångar.
        </Text>
      </VStack>
    </VStack>
  );
}

/** The workspace: the entrance's head with what is done to the whole of it, the panel, and the canvas. */
function Workspace({
  title = 'Chef',
  state = 'Ändringar är inte publicerade',
  meta = 'Du redigerar ingången. Läsarna ser det som publicerades 3 dec. 2026.',
  panel,
  children,
}: {
  title?: string;
  state?: string;
  meta?: string;
  panel: ReactNode;
  children: ReactNode;
}) {
  const mobile = useMediaQuery('(max-width: 767px)');
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        back={{ label: 'Till ingången', href: '/entrances/chef' }}
        title={title}
        status={<Badge variant="neutral" label={state} />}
        meta={meta}
        actions={
          <HStack gap={2} wrap="wrap">
            <ToggleButton label="Förhandsvisa" isPressed={false} onPressedChange={nothing} />
            {mobile && (
              <Button variant="secondary" label="Redigera ingången" icon={<Icon icon={AdjustmentsHorizontalIcon} />} />
            )}
            <Button variant="primary" label="Publicera" />
          </HStack>
        }
        start={
          mobile ? undefined : (
            <EditorPanel label="Redigera ingången" viewport="desktop" onViewportChange={nothing}>
              {panel}
            </EditorPanel>
          )
        }
        label="Ingången"
        scrollTabStop
      >
        {children}
      </PageFrame>
    </Shell>
  );
}

/** v=ny: making an entrance asks the three things it cannot be used without, and ends in the workspace. */
function Create() {
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        back={{ label: 'Ingångar', href: '/admin/entrances' }}
        title="Ny ingång"
        meta="Ingången skapas som ett utkast. Ingen läser den förrän den är publicerad."
        start={<SectionsPanel current="Ingångar" />}
        scrollTabStop
      >
        <VStack gap={8} maxWidth={720}>
          <VStack as="section" gap={4}>
            <Heading level={2}>1 · Vad den heter</Heading>
            <FormLayout defaultOptionality="required">
              <TextInput label="Namn" description="Ingångens rubrik." value="Kommunikation" onChange={nothing} />
              <TextInput
                label="Adress"
                description="Sidan nås på /entrances/kommunikation. Adressen går inte att ändra senare."
                value="kommunikation"
                onChange={nothing}
              />
            </FormLayout>
          </VStack>
          <VStack as="section" gap={4}>
            <Heading level={2}>2 · Vem den är för</Heading>
            <RadioList label="Vem får läsa ingången" value="all" onChange={nothing}>
              <RadioListItem
                value="all"
                label="Alla som är inloggade"
                description="Alla kan öppna ingången när den är publicerad."
              />
              <RadioListItem
                value="selected"
                label="Endast valda"
                description="Välj roller, enheter eller grupper. Andra ser inte att ingången finns."
              />
            </RadioList>
          </VStack>
          <VStack as="section" gap={4}>
            <Heading level={2}>3 · Vem som håller den</Heading>
            <FormLayout>
              <MultiSelector
                label="Redaktörer"
                description="En enhet, en grupp eller en roll. De fyller ingången, skriver dess sidor och publicerar."
                placeholder="Välj enheter och grupper"
                triggerDisplay="badges"
                value={['kom']}
                onChange={nothing}
                options={[{ value: 'kom', label: 'Kommunikationsavdelningen' }]}
              />
              <FileInput
                label="Från en exporterad fil"
                description="Valfritt. En ingång som exporterats härifrån eller från en annan installation."
                onChange={nothing}
              />
            </FormLayout>
          </VStack>
          <HStack gap={2}>
            <Button variant="primary" label="Skapa och börja redigera" />
            <Button variant="ghost" label="Avbryt" href="#" />
          </HStack>
        </VStack>
      </PageFrame>
    </Shell>
  );
}

interface Row {
  id: string;
  name: string;
  readers: string;
  editors: string;
  holds: string;
  published: boolean;
  changed: string;
}
const ROWS: Row[] = [
  {
    id: 'chef',
    name: 'Chef',
    readers: 'Chefer · 112 personer',
    editors: 'HR-avdelningen',
    holds: '2 vyer, 12 kort, 1 sida',
    published: true,
    changed: 'i går',
  },
  {
    id: 'kommunikation',
    name: 'Kommunikation',
    readers: 'Alla som är inloggade',
    editors: 'Kommunikationsavdelningen',
    holds: 'Inget ännu',
    published: false,
    changed: 'i dag',
  },
];
/** v=admin: what only an administrator does. A name leads to the entrance, where it is edited. */
function Admin() {
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        title="Ingångar"
        meta="2 ingångar, 1 publicerad"
        actions={<Button variant="primary" label="Ny ingång" icon={<Icon icon={PlusIcon} color="inherit" />} />}
        start={<SectionsPanel current="Ingångar" />}
        scrollTabStop
      >
        <Table<Row>
          data={ROWS}
          idKey="id"
          density="balanced"
          hasHover
          columns={[
            {
              key: 'name',
              header: 'Ingång',
              width: proportional(2, { minWidth: 200 }),
              renderCell: r => (
                <VStack gap={0}>
                  <Link href={`/entrances/${r.id}`} color="primary" weight="semibold">
                    {r.name}
                  </Link>
                  <Text type="supporting" color="secondary">
                    {r.holds}
                  </Text>
                </VStack>
              ),
            },
            { key: 'readers', header: 'Läsare', width: proportional(2), renderCell: r => <Text>{r.readers}</Text> },
            { key: 'editors', header: 'Redaktörer', width: proportional(2), renderCell: r => <Text>{r.editors}</Text> },
            { key: 'state', header: 'Läge', width: pixel(130), renderCell: r => <State published={r.published} /> },
            { key: 'changed', header: 'Ändrad', width: pixel(100), renderCell: r => <Text>{r.changed}</Text> },
            {
              key: 'more',
              header: '',
              width: pixel(170),
              renderCell: r => (
                <DropdownMenu button={{ label: 'Hantera', variant: 'ghost', size: 'sm' }}>
                  <DropdownMenuItem label={`Ändra redaktörer för ${r.name}`} />
                  <DropdownMenuItem label="Exportera" />
                  <DropdownMenuItem label="Ta bort" />
                </DropdownMenu>
              ),
            },
          ]}
        />
      </PageFrame>
    </Shell>
  );
}

export default function Redigera() {
  const v = variant();
  if (v === 'las') return <Read />;
  if (v === 'ny') return <Create />;
  if (v === 'admin') return <Admin />;
  if (v === 'tom')
    return (
      <Workspace
        title="Kommunikation"
        state="Utkast"
        meta="Ingången är inte publicerad ännu. Den har vyn Kommunikation, som visas först för alla."
        panel={
          <Tabs tab="content">
            <ContentTab empty />
          </Tabs>
        }
      >
        <Card padding={6}>
          <EmptyState
            headingLevel={2}
            title="Ingången har inget innehåll ännu"
            description="Börja med ett avsnitt: en rubrik och det som hör till den. Lägg sedan till verktyg, siffror, sidor och länkar i det."
            actions={<Button variant="primary" label="Lägg till ett avsnitt" icon={<Icon icon={PlusIcon} />} />}
          />
        </Card>
      </Workspace>
    );
  if (v === 'kort')
    return (
      <Workspace
        panel={
          <Tabs tab="properties">
            <CardProperties />
          </Tabs>
        }
      >
        <EntranceCanvas selected="ledighet" />
      </Workspace>
    );
  if (v === 'lagg')
    return (
      <Workspace
        panel={
          <Tabs tab="content">
            <OffersTab />
          </Tabs>
        }
      >
        <EntranceCanvas
          selected="avvikelser"
          parts={[{ ...PARTS[0]!, items: [...PARTS[0]!.items, ADDED] }, PARTS[1]!]}
        />
      </Workspace>
    );
  if (v === 'ingangen')
    return (
      <Workspace
        panel={
          <Tabs tab="properties">
            <EntranceProperties />
          </Tabs>
        }
      >
        <EntranceCanvas />
      </Workspace>
    );
  // v=redigera and v=mobil: nothing selected. One card says what its editor is told of it.
  const marked = PARTS.map(part => ({
    ...part,
    items: part.items.map(item => (item.id === 'utskick' ? { ...item, mark: 'Erbjuds 14 av 112 läsare' } : item)),
  }));
  return (
    <Workspace
      panel={
        <Tabs tab="content">
          <ContentTab />
        </Tabs>
      }
    >
      <EntranceCanvas parts={marked} />
    </Workspace>
  );
}
