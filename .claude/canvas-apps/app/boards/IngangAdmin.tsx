// PROPOSED: how an entrance is made and kept, in Administration › Ingångar. An entrance has
// views (each for an audience), sections in each view, and items in each section: a page written here, an app, a tool
// of a connected system, another system's assistant or a link. Its editors are the department that owns it.
// v=lista: the register. v=innehall: what a view holds. v=installningar: views, audiences, editors, assistant.
// v=sida: a guidance page being written, from a closed catalogue of blocks. v=valj: choosing a thing a connected
// system declares (a view, an action, an assistant, a flow, a figure) to place it in a view of an entrance.
import type { ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  CheckboxList,
  CheckboxListItem,
  DropdownMenu,
  DropdownMenuItem,
  FormLayout,
  Grid,
  Heading,
  HStack,
  Icon,
  LayoutPanel,
  Link,
  List,
  ListItem,
  Selector,
  StackItem,
  StatusDot,
  Tab,
  TabList,
  Table,
  Text,
  TextArea,
  TextInput,
  VStack,
  pixel,
  proportional,
} from '@clew/ui';
import {
  ArrowsRightLeftIcon,
  Bars3BottomLeftIcon,
  ChatBubbleLeftRightIcon,
  ClipboardDocumentIcon,
  DocumentArrowDownIcon,
  HashtagIcon,
  InformationCircleIcon,
  ListBulletIcon,
  PlusIcon,
  QuestionMarkCircleIcon,
  Squares2X2Icon,
  UserIcon,
  AcademicCapIcon,
} from '@heroicons/react/24/outline';
import { PageFrame } from '../frame';
import { Shell, variant } from '../proto';
import { Kind, Moves, SectionsPanel, State } from '../admin';
import { Canvas, EditorPanel, Selectable } from '../editor';
import { eventBlocks, type PageBlock } from './Ingang';

const nothing = () => {};

interface EntranceRow {
  id: string;
  name: string;
  about: string;
  views: string;
  holds: string;
  editors: string;
  published: boolean;
  changed: string;
}
const ENTRANCES: EntranceRow[] = [
  {
    id: 'communication',
    name: 'Kommunikation',
    about: 'För alla som kommunicerar i tjänsten',
    views: 'Medarbetare, Kommunikatör',
    holds: '24 sidor, 4 verktyg',
    editors: 'Kommunikationsavdelningen',
    published: true,
    changed: '28 nov. 2026',
  },
  {
    id: 'development',
    name: 'Utveckling',
    about: 'För dig som bygger och förvaltar kommunens system',
    views: 'Utvecklare',
    holds: '3 sidor, 2 verktyg',
    editors: 'IT-utveckling',
    published: false,
    changed: 'I dag',
  },
  {
    id: 'new-manager',
    name: 'Ny som chef',
    about: 'Det du behöver under ditt första år som chef',
    views: 'Chefer',
    holds: '11 sidor, 1 verktyg',
    editors: 'HR-avdelningen',
    published: true,
    changed: '4 nov. 2026',
  },
];
function Register() {
  return (
    <Table<EntranceRow>
      data={ENTRANCES}
      idKey="id"
      density="balanced"
      hasHover
      columns={[
        {
          key: 'name',
          header: 'Ingång',
          width: proportional(3, { minWidth: 260 }),
          renderCell: r => (
            <VStack gap={0}>
              <Link href={`/admin/entrances/${r.id}`} color="primary" weight="semibold">
                {r.name}
              </Link>
              <Text type="supporting" color="secondary">
                {r.about}
              </Text>
            </VStack>
          ),
        },
        {
          key: 'views',
          header: 'Vyer',
          width: proportional(2, { minWidth: 200 }),
          renderCell: r => <Text>{r.views}</Text>,
        },
        { key: 'holds', header: 'Innehåll', width: pixel(170), renderCell: r => <Text>{r.holds}</Text> },
        { key: 'editors', header: 'Redaktörer', width: pixel(220), renderCell: r => <Text>{r.editors}</Text> },
        { key: 'state', header: 'Läge', width: pixel(130), renderCell: r => <State published={r.published} /> },
        { key: 'changed', header: 'Ändrad', width: pixel(130), renderCell: r => <Text>{r.changed}</Text> },
      ]}
    />
  );
}

interface Item {
  kind: string;
  title: string;
  about: string;
  draft?: boolean;
}
const PARTS: { title: string; items: Item[] }[] = [
  {
    title: 'Planera',
    items: [
      { kind: 'Sida', title: 'Planera din kommunikation', about: 'Sex frågor, en snabbkoll och en mall för planen.' },
      {
        kind: 'Sida',
        title: 'Så når du medarbetare bäst som chef',
        about: 'Vilken kanal som passar när, och en checklista.',
      },
      { kind: 'Sida', title: 'Det här gäller inom kommunikation', about: 'Strategierna, riktlinjerna och lagarna.' },
    ],
  },
  {
    title: 'Skriva och skapa innehåll',
    items: [
      { kind: 'Sida', title: 'Skriva texter', about: 'Skriv begripligt enligt språklagen.' },
      {
        kind: 'Verktyg · Eneo',
        title: 'Informationsutskick',
        about: 'Utskick till boende och verksamheter som påverkas.',
      },
      {
        kind: 'Verktyg · Eneo',
        title: 'Vykort och affisch för tryck',
        about: 'Tryckfärdig PDF med utfall och skärmärken.',
        draft: true,
      },
      {
        kind: 'Assistent · Eneo',
        title: 'Klarspråksassistenten',
        about: 'Skriver om text till tydligt, begripligt språk.',
      },
      {
        kind: 'Verktyg · Bildbanken',
        title: 'Sök i bildbanken',
        about: 'Bilder och illustrationer som kommunen får använda.',
      },
    ],
  },
  {
    title: 'Lär dig mer',
    items: [
      {
        kind: 'Sida',
        title: 'Testa dig på riktlinjerna',
        about: 'Åtta frågor om media, bilder, digitala kanaler, dialog och webb.',
      },
      {
        kind: 'Länk · Kompetensplattformen',
        title: 'När media hör av sig',
        about: 'En kort utbildning i hur du hanterar kontakt med media.',
      },
    ],
  },
];
const ADD = [
  { value: 'page', label: 'Ny sida' },
  { value: 'existing', label: 'Något som redan finns' },
  { value: 'link', label: 'Länk' },
];
function PartCard({ part, first, last }: { part: (typeof PARTS)[number]; first: boolean; last: boolean }) {
  return (
    <Card padding={0}>
      <VStack gap={0}>
        <HStack justify="between" vAlign="center" gap={3} padding={4} paddingBlockEnd={2} wrap="wrap">
          <Heading level={2}>{part.title}</Heading>
          <HStack gap={2} vAlign="center">
            <DropdownMenu button={{ label: 'Lägg till', variant: 'secondary', size: 'sm' }}>
              {ADD.map(a => (
                <DropdownMenuItem key={a.value} label={a.label} />
              ))}
            </DropdownMenu>
            <Moves name={part.title} first={first} last={last} />
          </HStack>
        </HStack>
        <List hasDividers aria-label={part.title}>
          {part.items.map((item, i) => (
            <ListItem
              key={item.title}
              label={
                <VStack gap={0.5} hAlign="start">
                  <Kind>{item.kind}</Kind>
                  <HStack gap={2} vAlign="center">
                    <Link href="#" color="primary" weight="semibold">
                      {item.title}
                    </Link>
                    {item.draft && <Badge variant="neutral" label="Utkast, visas inte" />}
                  </HStack>
                </VStack>
              }
              description={item.about}
              endContent={<Moves name={item.title} first={i === 0} last={i === part.items.length - 1} />}
            />
          ))}
        </List>
      </VStack>
    </Card>
  );
}
function Content() {
  return (
    <VStack gap={4}>
      <HStack justify="between" vAlign="end" gap={3} wrap="wrap">
        <Selector
          label="Vy"
          options={[
            { value: 'employee', label: 'Medarbetare' },
            { value: 'communicator', label: 'Kommunikatör' },
          ]}
          value="employee"
          onChange={nothing}
          width={240}
        />
        <Button variant="secondary" label="Nytt avsnitt" icon={<Icon icon={PlusIcon} />} />
      </HStack>
      {PARTS.map((p, i) => (
        <PartCard key={p.title} part={p} first={i === 0} last={i === PARTS.length - 1} />
      ))}
    </VStack>
  );
}

function Rows({ title, add, children }: { title: string; add: string; children: ReactNode }) {
  return (
    <VStack as="section" gap={3}>
      <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={2}>{title}</Heading>
        <Button size="sm" variant="secondary" label={add} icon={<Icon icon={PlusIcon} size="sm" />} />
      </HStack>
      <Card padding={0}>{children}</Card>
    </VStack>
  );
}
function Settings() {
  return (
    <VStack gap={8} maxWidth={860}>
      <VStack as="section" gap={4}>
        <Heading level={2}>Ingången</Heading>
        <FormLayout defaultOptionality="required">
          <TextInput label="Namn" value="Kommunikation" onChange={nothing} />
          <TextInput
            label="Beskrivning"
            description="Raden under ingångens namn."
            value="Verktyg, vägledning och svar på dina frågor när du ska kommunicera."
            onChange={nothing}
          />
          <TextInput label="Adress" description="Efter /entrances/." value="communication" onChange={nothing} />
        </FormLayout>
      </VStack>
      <Rows title="Vyer" add="Ny vy">
        <List hasDividers aria-label="Vyer">
          <ListItem
            label={
              <Link href="#" color="primary" weight="semibold">
                Medarbetare
              </Link>
            }
            description="Visas först för alla. 5 avsnitt, 21 kort."
            endContent={<Moves name="Medarbetare" first />}
          />
          <ListItem
            label={
              <Link href="#" color="primary" weight="semibold">
                Kommunikatör
              </Link>
            }
            description="Visas först för gruppen Kommunikatörer (befattning). 4 avsnitt, 11 kort."
            endContent={<Moves name="Kommunikatör" last />}
          />
        </List>
      </Rows>
      <Rows title="Redaktörer" add="Lägg till">
        <List hasDividers aria-label="Redaktörer">
          <ListItem
            label="Kommunikationsavdelningen"
            description="Enhet. 14 personer får ändra ingångens sidor och innehåll."
            endContent={<Button size="sm" variant="ghost" label="Ta bort" />}
          />
          <ListItem
            label="Webbredaktionen"
            description="Grupp. 3 personer får ändra, och publicera ändringar."
            endContent={<Button size="sm" variant="ghost" label="Ta bort" />}
          />
        </List>
      </Rows>
      <VStack as="section" gap={4}>
        <Heading level={2}>Assistenten</Heading>
        <FormLayout>
          <Selector
            label="Assistent med ingångens kunskap"
            description="Frågor på ingångens sidor kan lämnas över till den. Assistenten och dess kunskap sköts i Eneo."
            options={[
              { value: 'guide', label: 'Kommunikationsguiden (Eneo)' },
              { value: 'none', label: 'Ingen' },
            ]}
            value="guide"
            onChange={nothing}
          />
        </FormLayout>
      </VStack>
      <VStack as="section" gap={4}>
        <Heading level={2}>Var ingången syns</Heading>
        <CheckboxList label="Var ingången syns" isLabelHidden value={['tools', 'home']} onChange={nothing}>
          <CheckboxListItem
            value="tools"
            label="Under Verktyg i menyraden"
            description="För alla som får se ingången."
          />
          <CheckboxListItem
            value="home"
            label="På Start"
            description="För dem som en vy visas först för: här gruppen Kommunikatörer (befattning)."
          />
        </CheckboxList>
      </VStack>
    </VStack>
  );
}

const BLOCK_KINDS = [
  { label: 'Nytt avsnitt', about: 'Rubrik, och kort namn i sidans meny', icon: HashtagIcon },
  { label: 'Text', about: 'Stycken, listor, mellanrubriker och citat', icon: Bars3BottomLeftIcon },
  { label: 'Notis', about: 'Viktigt att veta, ett tips eller en varning', icon: InformationCircleIcon },
  { label: 'Kort', about: 'En grupp kort, med eller utan länk vidare', icon: Squares2X2Icon },
  { label: 'Jämförelse', about: 'Gör så och undvik, eller före och efter', icon: ArrowsRightLeftIcon },
  { label: 'Checklista', about: 'Punkter i grupper, med räknare', icon: ListBulletIcon },
  { label: 'Väljare', about: 'Välj en situation, som lista eller flikar', icon: QuestionMarkCircleIcon },
  { label: 'Frågor med utfall', about: 'Ett test, eller en bedömning med resultat', icon: AcademicCapIcon },
  { label: 'Text att kopiera', about: 'En mening eller en prompt', icon: ClipboardDocumentIcon },
  { label: 'Filer', about: 'Mallar och dokument att hämta', icon: DocumentArrowDownIcon },
  { label: 'Kontaktperson', about: 'Rätt person ur katalogen för läsaren', icon: UserIcon },
  { label: 'Assistent', about: 'En assistent med sidans kunskap', icon: ChatBubbleLeftRightIcon },
];
/** The first tab of the editor's panel: what can be added, and the page's blocks in order, moved by buttons. */
function BlocksTab({ blocks, selected }: { blocks: PageBlock[]; selected: string }) {
  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={3}>Lägg till</Heading>
        <List aria-label="Block att lägga till" density="compact">
          {BLOCK_KINDS.map(b => (
            <ListItem
              key={b.label}
              label={b.label}
              description={b.about}
              startContent={<Icon icon={b.icon} color="secondary" />}
              onClick={nothing}
            />
          ))}
        </List>
      </VStack>
      <VStack gap={1}>
        <Heading level={3}>Sidans block</Heading>
        <List aria-label="Sidans block" density="compact">
          {blocks.map((block, i) => (
            <ListItem
              key={block.id}
              label={block.kind === 'Avsnitt' ? block.label : block.kind}
              description={block.kind === 'Avsnitt' ? `Avsnitt · ${block.short}` : block.label}
              isSelected={block.id === selected}
              onClick={nothing}
              endContent={<Moves name={block.label} first={i === 0} last={i === blocks.length - 1} />}
            />
          ))}
        </List>
      </VStack>
    </VStack>
  );
}
/** The second tab: the fields of the block that is selected on the canvas. Here a notice. */
function NoticeProperties() {
  return (
    <VStack gap={4}>
      <Kind>Notis</Kind>
      <FormLayout>
        <Selector
          label="Ton"
          options={[
            { value: 'info', label: 'Viktigt att veta' },
            { value: 'tip', label: 'Tips' },
            { value: 'warning', label: 'Varning' },
          ]}
          value="info"
          onChange={nothing}
        />
        <TextInput label="Rubrik" value="Informera dem som påverkas, inte bara dem som ska komma" onChange={nothing} />
        <TextArea
          label="Text"
          rows={4}
          value="Den som får en avstängd gata utan förvarning hör av sig. Den som fick veta i tid gör sällan det."
          onChange={nothing}
        />
      </FormLayout>
      <HStack gap={2} vAlign="center" justify="between">
        <Moves name="notisen" />
      </HStack>
    </VStack>
  );
}
/** The page on the canvas, block by block, as its reader meets it; a section also says its short name. */
function PageCanvas({ blocks, selected }: { blocks: PageBlock[]; selected: string }) {
  return (
    <Canvas gap={3}>
      {blocks.map(block => (
        <Selectable key={block.id} selected={block.id === selected}>
          {block.kind === 'Avsnitt' ? (
            <VStack gap={1}>
              {block.node}
              <Text type="supporting" color="secondary">{`I sidans meny: ${block.short}`}</Text>
            </VStack>
          ) : (
            block.node
          )}
        </Selectable>
      ))}
    </Canvas>
  );
}
const TABS = [
  { id: 'innehall', label: 'Innehåll' },
  { id: 'installningar', label: 'Inställningar' },
];

interface Offered {
  id: string;
  name: string;
  about: string;
  kind: 'Vy' | 'Åtgärd' | 'Assistent' | 'Flöde' | 'Siffra' | 'Verktyg';
  system: string;
  reach: string;
  placed: boolean;
}
/** What the connected systems declare that this editor may reach themselves: nothing else is listed. */
const OFFERED: Offered[] = [
  {
    id: 'eneo.contract',
    name: 'Granska avtal',
    about: 'Granskar ett avtal mot kommunens checklista.',
    kind: 'Verktyg',
    system: 'Eneo',
    reach: 'Avgörs i Eneo',
    placed: true,
  },
  {
    id: 'eneo.mailing',
    name: 'Informationsutskick',
    about: 'Utskick till boende och verksamheter som påverkas.',
    kind: 'Verktyg',
    system: 'Eneo',
    reach: 'Avgörs i Eneo',
    placed: false,
  },
  {
    id: 'eneo.plan',
    name: 'Kommunikationsplan',
    about: 'Sex frågor som blir en plan i Word.',
    kind: 'Verktyg',
    system: 'Eneo',
    reach: 'Avgörs i Eneo',
    placed: false,
  },
  {
    id: 'eneo.hr',
    name: 'HR-assistenten',
    about: 'Svarar på frågor om avtal, ledighet och arbetsrätt.',
    kind: 'Assistent',
    system: 'Eneo',
    reach: 'Avgörs i Eneo',
    placed: true,
  },
  {
    id: 'eneo.plain',
    name: 'Klarspråksassistenten',
    about: 'Skriver om text till tydligt, begripligt språk.',
    kind: 'Assistent',
    system: 'Eneo',
    reach: 'Avgörs i Eneo',
    placed: false,
  },
  {
    id: 'eneo.minutes',
    name: 'Protokoll från inspelat möte',
    about: 'Ladda upp inspelningen. Protokollet kommer till Att göra.',
    kind: 'Flöde',
    system: 'Eneo',
    reach: 'Avgörs i Eneo',
    placed: true,
  },
  {
    id: 'bi.sick',
    name: 'Sjukfrånvaro',
    about: 'Senaste månadens sjukfrånvaro för läsarens enhet.',
    kind: 'Siffra',
    system: 'Beslutsstödet',
    reach: '198 av 212',
    placed: true,
  },
  {
    id: 'bi.sick-view',
    name: 'Sjukfrånvaro per enhet',
    about: 'Månad för månad, för de enheter läsaren leder.',
    kind: 'Vy',
    system: 'Beslutsstödet',
    reach: '198 av 212',
    placed: false,
  },
  {
    id: 'fin.outcome',
    name: 'Utfall mot budget',
    about: 'Utfallet hittills i år mot budget, för läsarens enhet.',
    kind: 'Siffra',
    system: 'Ekonomisystemet',
    reach: '187 av 212',
    placed: true,
  },
  {
    id: 'fin.follow',
    name: 'Budgetuppföljning',
    about: 'Konton och avvikelser för läsarens kostnadsställen.',
    kind: 'Vy',
    system: 'Ekonomisystemet',
    reach: '187 av 212',
    placed: false,
  },
  {
    id: 'it.order',
    name: 'Beställ till ny medarbetare',
    about: 'Dator, telefon och behörigheter inför första dagen.',
    kind: 'Åtgärd',
    system: 'IT-tjänster',
    reach: 'Alla 212',
    placed: true,
  },
  {
    id: 'it.mine',
    name: 'Mina beställningar',
    about: 'Det läsaren har beställt och var det står.',
    kind: 'Vy',
    system: 'IT-tjänster',
    reach: 'Alla 212',
    placed: false,
  },
  {
    id: 'inc.report',
    name: 'Rapportera tillbud',
    about: 'Anmäl en händelse eller en risk i arbetsmiljön.',
    kind: 'Åtgärd',
    system: 'Avvikelsesystemet',
    reach: 'Alla 212',
    placed: true,
  },
  {
    id: 'inc.open',
    name: 'Öppna tillbud',
    about: 'Antal öppna tillbud på läsarens enhet.',
    kind: 'Siffra',
    system: 'Avvikelsesystemet',
    reach: 'Alla 212',
    placed: true,
  },
  {
    id: 'staff.gaps',
    name: 'Pass utan vikarie',
    about: 'Pass som saknar vikarie den kommande veckan.',
    kind: 'Siffra',
    system: 'Bemanningssystemet',
    reach: '96 av 212',
    placed: true,
  },
];
function Choose() {
  return (
    <VStack gap={5}>
      <FormLayout>
        <Grid columns={{ minWidth: 220 }} gap={4}>
          <TextInput label="Sök" placeholder="Namn eller beskrivning" value="" onChange={nothing} />
          <Selector
            label="Från"
            options={[
              { value: 'all', label: 'Alla anslutna system' },
              { value: 'eneo', label: 'Eneo' },
              { value: 'bi', label: 'Beslutsstödet' },
            ]}
            value="all"
            onChange={nothing}
          />
          <Selector
            label="Sort"
            options={[
              { value: 'all', label: 'Alla sorter' },
              { value: 'view', label: 'Vy' },
              { value: 'action', label: 'Åtgärd' },
              { value: 'assistant', label: 'Assistent' },
              { value: 'flow', label: 'Flöde' },
              { value: 'figure', label: 'Siffra' },
              { value: 'own', label: 'Verktyg' },
            ]}
            value="all"
            onChange={nothing}
          />
        </Grid>
      </FormLayout>
      <Table<Offered>
        data={OFFERED}
        idKey="id"
        density="balanced"
        hasHover
        columns={[
          {
            key: 'name',
            header: 'Namn',
            width: proportional(3, { minWidth: 300 }),
            renderCell: o => (
              <VStack gap={0}>
                <Link href={`#${o.id}`} color="primary" weight="semibold">
                  {o.name}
                </Link>
                <Text type="supporting" color="secondary">
                  {o.about}
                </Text>
              </VStack>
            ),
          },
          { key: 'kind', header: 'Sort', width: pixel(120), renderCell: o => <Text>{o.kind}</Text> },
          { key: 'system', header: 'Från', width: pixel(210), renderCell: o => <Text>{o.system}</Text> },
          {
            key: 'reach',
            header: 'Erbjuds ingångens läsare',
            width: pixel(210),
            renderCell: o => <Text>{o.reach}</Text>,
          },
          {
            key: 'placed',
            header: 'I ingången',
            width: pixel(170),
            renderCell: o =>
              o.placed ? (
                <HStack gap={2} vAlign="center">
                  <StatusDot variant="success" label="Tillagd" aria-hidden />
                  <Text>Tillagd</Text>
                </HStack>
              ) : (
                <Button size="sm" variant="secondary" label="Lägg till" aria-label={`Lägg till ${o.name}`} />
              ),
          },
        ]}
      />
    </VStack>
  );
}
export default function IngangAdmin() {
  const v = variant();
  const start = <SectionsPanel current="Ingångar" />;
  if (v === 'lista')
    return (
      <Shell current={'tools' as never} corner={false}>
        <PageFrame
          title="Ingångar"
          meta="3 ingångar, 2 publicerade"
          actions={<Button variant="primary" label="Ny ingång" icon={<Icon icon={PlusIcon} color="inherit" />} />}
          start={start}
          scrollTabStop
        >
          <Register />
        </PageFrame>
      </Shell>
    );
  if (v === 'valj')
    return (
      <Shell current={'tools' as never} corner={false}>
        <PageFrame
          back={{ label: 'Chef', href: '/admin/entrances/managers' }}
          title="Lägg till från anslutna system"
          meta="Till vyn Chef. Du ser det du själv får använda."
          actions={<Button variant="primary" label="Klar" href="/admin/entrances/managers" />}
          start={start}
          scrollTabStop
        >
          <Choose />
        </PageFrame>
      </Shell>
    );
  if (v === 'sida' || v === 'sidablock') {
    const blocks = eventBlocks();
    const selected = 'notis';
    return (
      <Shell current={'tools' as never} corner={false}>
        <PageFrame
          back={{ label: 'Kommunikation', href: '/admin/entrances/communication' }}
          title="Kommunicera evenemang"
          status={<Badge variant="neutral" label="Ändringar är inte publicerade" />}
          meta="Sida i ingången Kommunikation. Senast publicerad 12 nov. 2026."
          actions={
            <HStack gap={2}>
              <Button variant="secondary" label="Förhandsvisa" />
              <Button variant="primary" label="Publicera" />
            </HStack>
          }
          start={
            <EditorPanel tabs={['Block', 'Egenskaper']} tab={v === 'sida' ? 1 : 0} label="Redigera sidan">
              {v === 'sida' ? <NoticeProperties /> : <BlocksTab blocks={blocks} selected={selected} />}
            </EditorPanel>
          }
          label="Sidan"
          scrollTabStop
        >
          <PageCanvas blocks={blocks} selected={selected} />
        </PageFrame>
      </Shell>
    );
  }
  const tab = v === 'installningar' ? 'installningar' : 'innehall';
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        back={{ label: 'Ingångar', href: '/admin/entrances' }}
        title="Kommunikation"
        status={<Badge variant="success" label="Publicerad" />}
        meta="För alla som kommunicerar i tjänsten"
        actions={<Button variant="secondary" label="Visa ingången" href="/entrances/communication" />}
        tabs={
          <TabList value={tab} onChange={nothing} hasDivider>
            {TABS.map(t => (
              <Tab key={t.id} value={t.id} label={t.label} />
            ))}
          </TabList>
        }
        start={start}
        scrollTabStop
      >
        {tab === 'innehall' ? <Content /> : <Settings />}
      </PageFrame>
    </Shell>
  );
}
