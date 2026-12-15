// PROPOSED: an audience entrance as a person meets it in Clew, after the communication guide
// (kommunikation.sundsvall.dev). The entrance is a page of sections and cards; a card leads to a guidance page written
// in Clew, an app, a tool of a connected system, another system's assistant or a link.
// v=medarbetare: the view everyone has. v=kommunikator: the view of the profession. v=sida: a guidance page.
// v=mobil: the entrance on a phone.
import { Fragment, type ReactNode } from 'react';
import {
  Banner,
  Button,
  Card,
  CheckboxList,
  CheckboxListItem,
  ClickableCard,
  DropdownMenu,
  DropdownMenuItem,
  Grid,
  Heading,
  HStack,
  LayoutPanel,
  Markdown,
  Outline,
  PersonAvatar,
  RadioList,
  RadioListItem,
  SegmentedControl,
  SegmentedControlItem,
  StackItem,
  StatusDot,
  Text,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import { PageFrame } from '../frame';
import { Door, Shell, variant } from '../proto';
import { Kind } from '../admin';

const nothing = () => {};
type ItemKind = 'Vägledning' | 'Verktyg' | 'Assistent' | 'Länk' | 'Test' | 'Filer';
interface Item {
  kind: ItemKind;
  /** Where a tool, an assistant or a link comes from. */
  from?: string;
  title: string;
  about: string;
}
interface Part {
  title: string;
  about: string;
  items: Item[];
}
const g = (title: string, about: string): Item => ({ kind: 'Vägledning', title, about });

const EMPLOYEE: Part[] = [
  {
    title: 'Planera',
    about: 'Förstå behovet och lägg upp arbetet.',
    items: [
      g('Planera din kommunikation', 'Sex frågor, en snabbkoll och en mall för planen.'),
      g(
        'Så når du medarbetare bäst som chef',
        'Vilken kanal som passar när, och en checklista för intern kommunikation.',
      ),
      g('Det här gäller inom kommunikation', 'Strategierna, riktlinjerna och lagarna, och vad som gäller när.'),
    ],
  },
  {
    title: 'Kommunicera och nå ut',
    about: 'Skapa, nå ut och möt dina målgrupper.',
    items: [
      g('Kommunicera i digitala kanaler', 'Välj kanal, skriv, fotografera, filma och publicera tillgängligt.'),
      g('Kommunicera evenemang', 'Vem du behöver nå, en tidplan och kanaler efter evenemangets storlek.'),
      g('Skapa utskick vid avbrott och förändringar', 'Börja med det som händer hos mottagaren.'),
      g('Välja rätt dialog', 'Typ av dialog, grad av delaktighet och stegen till återkoppling.'),
      g('Nå svårnådda målgrupper', 'Så når viktig information dem som är svårast att nå.'),
      g('Hantera frågor från media', 'Vem som svarar, de första stegen och intervjun.'),
    ],
  },
  {
    title: 'Skriva och skapa innehåll',
    about: 'Texter, bilder och färdigt material.',
    items: [
      g('Skriva texter', 'Skriv begripligt enligt språklagen, med grundprinciper och checklista.'),
      g('Skapa tillgängliga dokument', 'Vad lagen kräver, tillgängliga mallar och en checklista.'),
      g('Publicera bilder, film och ljud med personuppgifter', 'Rättslig grund, vem som syns och vilka kanaler.'),
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Informationsutskick',
        about: 'Utskick till boende och verksamheter som påverkas.',
      },
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Vykort och affisch för tryck',
        about: 'Tryckfärdig PDF med utfall och skärmärken.',
      },
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Illustration i kommunens manér',
        about: 'En bild efter den grafiska profilens regler.',
      },
      {
        kind: 'Assistent',
        from: 'Eneo',
        title: 'Klarspråksassistenten',
        about: 'Skriver om text till tydligt, begripligt språk.',
      },
      {
        kind: 'Verktyg',
        from: 'Bildbanken',
        title: 'Sök i bildbanken',
        about: 'Bilder och illustrationer som kommunen får använda.',
      },
    ],
  },
  {
    title: 'Mallar och material',
    about: 'Det som följer den grafiska profilen.',
    items: [
      { kind: 'Filer', title: 'Mallar i Word och InDesign', about: 'Affischer, foldrar, annonser och skyltar.' },
      g('Beställa skyltar', 'Vem du kontaktar för skyltar i och vid kommunens fastigheter.'),
    ],
  },
  {
    title: 'Lär dig mer',
    about: 'Bli tryggare i din kommunikation.',
    items: [
      {
        kind: 'Test',
        title: 'Testa dig på riktlinjerna',
        about: 'Åtta frågor om media, bilder, digitala kanaler, dialog och webb.',
      },
      {
        kind: 'Länk',
        from: 'Kompetensplattformen',
        title: 'När media hör av sig',
        about: 'En kort utbildning i hur du hanterar kontakt med media.',
      },
    ],
  },
];
const COMMUNICATOR: Part[] = [
  {
    title: 'Analysera',
    about: 'Förstå målgrupper, beslut och omvärld innan du planerar.',
    items: [g('Nå svårnådda målgrupper', 'Så når viktig information dem som är svårast att nå.')],
  },
  {
    title: 'Planera',
    about: 'Lägg upp arbetet, prioritera och sätt resurser.',
    items: [
      { kind: 'Verktyg', from: 'Eneo', title: 'Kommunikationsplan', about: 'Sex frågor som blir en plan i Word.' },
      g('Prioritera rätt uppdrag', 'Prioriteringsordningen, vår lägsta nivå och en checklista för nya uppdrag.'),
      g('Planeringsrutiner', 'Från behovsinventering till verksamhetsplan och löpande planering.'),
    ],
  },
  {
    title: 'Skapa och genomföra',
    about: 'Ta fram innehåll och nå ut.',
    items: [
      g('Hantera frågor från media', 'Vem som svarar, de första stegen och intervjun.'),
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Informationsutskick',
        about: 'Utskick till boende och verksamheter som påverkas.',
      },
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Vykort och affisch för tryck',
        about: 'Tryckfärdig PDF med utfall och skärmärken.',
      },
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Illustration i kommunens manér',
        about: 'En bild efter den grafiska profilens regler.',
      },
    ],
  },
  {
    title: 'Så arbetar vi',
    about: 'Kommunikationsavdelningens egna rutiner och arbetssätt.',
    items: [
      g('Mötesrutiner', 'Mötestyperna, strukturen och spelreglerna.'),
      g('Dokumenthantering och samarbete', 'Var saker sparas, och hur vi skriver till varandra.'),
      g('Kvalitetskriterier', 'Vad kvalitet betyder och hur mycket varje uppdrag behöver.'),
    ],
  },
];

export function ItemCard({ item }: { item: Item }) {
  return (
    <ClickableCard label={item.title} href="#" padding={4} height="100%">
      <VStack gap={1}>
        <Kind>{item.from ? `${item.kind} · ${item.from}` : item.kind}</Kind>
        <Text weight="bold">{item.title}</Text>
        <Text type="supporting" color="secondary">
          {item.about}
        </Text>
      </VStack>
    </ClickableCard>
  );
}
function Section({ part }: { part: Part }) {
  return (
    <VStack as="section" gap={3}>
      <VStack gap={0.5}>
        <Heading level={2}>{part.title}</Heading>
        <Text type="supporting" color="secondary">
          {part.about}
        </Text>
      </VStack>
      <Grid columns={{ minWidth: 340 }} gap={3}>
        {part.items.map(item => (
          <ItemCard key={item.title} item={item} />
        ))}
      </Grid>
    </VStack>
  );
}

/** The person the directory gives for the reader's own administration. */
export function Contact() {
  return (
    <Card padding={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <PersonAvatar name="Sofia Åberg" size="lg" />
        <StackItem size="fill">
          <VStack gap={0}>
            <Text weight="bold">Sofia Åberg</Text>
            <Text type="supporting" color="secondary">
              Kommunikationsansvarig, Barn- och utbildningsförvaltningen
            </Text>
          </VStack>
        </StackItem>
        <Button variant="secondary" label="Visa kontaktuppgifter" href="#" />
      </HStack>
    </Card>
  );
}

function Entrance({ parts, view }: { parts: Part[]; view: 'employee' | 'communicator' }) {
  const mobile = useMediaQuery('(max-width: 767px)');
  const views = (
    <SegmentedControl label="Visa som" value={view} onChange={nothing} {...(mobile ? { layout: 'fill' as const } : {})}>
      <SegmentedControlItem value="employee" label="Medarbetare" />
      <SegmentedControlItem value="communicator" label="Kommunikatör" />
    </SegmentedControl>
  );
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        cards
        title="Kommunikation"
        meta="Verktyg, vägledning och svar på dina frågor när du ska kommunicera."
        actions={
          <HStack gap={3} vAlign="center" wrap="wrap">
            {!mobile && views}
            <Door />
          </HStack>
        }
        below={mobile ? views : undefined}
      >
        <VStack gap={8}>
          {parts.map(p => (
            <Section key={p.title} part={p} />
          ))}
          {view === 'employee' && (
            <VStack as="section" gap={3}>
              <VStack gap={0.5}>
                <Heading level={2}>Ta hjälp av en kommunikatör</Heading>
                <Text type="supporting" color="secondary">
                  Kommunikationsansvarig för din förvaltning.
                </Text>
              </VStack>
              <Contact />
            </VStack>
          )}
        </VStack>
      </PageFrame>
    </Shell>
  );
}

const GROUPS: [string, string, string][] = [
  ['Besökarna', 'De som ska komma.', '- Tid, plats och program\n- Hur man tar sig dit\n- Vad som gäller på plats'],
  [
    'Boende och verksamheter i närheten',
    'De som påverkas utan att ha valt det.',
    '- Vad som stängs av och när\n- Buller, leveranser och parkering\n- Vem de kan ringa',
  ],
  [
    'Medarbetare och samarbetspartner',
    'De som får frågorna.',
    '- Vad som är bestämt\n- Vad de ska svara\n- Vem som ansvarar under dagen',
  ],
];

const DO = `- Skriv det viktigaste först: vad, var och när
- Skriv du, och säg vad läsaren behöver göra
- Ange veckodag, datum och klockslag`;
const AVOID = `- Bakgrund och syfte i första stycket
- "Berörda fastighetsägare" i stället för du
- "Under helgen" utan datum och tid`;

const BEFORE = [
  ['innehall', 'Vad, var och när står först', 'Med veckodag, datum och klockslag.'],
  ['paverkan', 'Du har beskrivit hur människor påverkas', 'Avstängningar, buller, leveranser och parkering.'],
  ['kontakt', 'Det finns en namngiven kontaktperson', 'Med ett telefonnummer som fungerar under evenemanget.'],
] as const;
const AFTER = [
  ['tack', 'Du har tackat dem som påverkades', 'I samma kanal som du informerade i.'],
  ['bort', 'Gammal information är borttagen', 'Skyltar, webbsidor och inlägg som inte längre stämmer.'],
] as const;

/** One block of a page: its kind, the name it has in the editor's list, and how it is drawn for a reader. */
export interface PageBlock {
  id: string;
  kind: string;
  label: string;
  /** For a section: the short name the page's own menu shows. */
  short?: string;
  node: ReactNode;
}
const section = (id: string, heading: string, short: string): PageBlock => ({
  id,
  kind: 'Avsnitt',
  label: heading,
  short,
  node: (
    <Heading level={2} id={id}>
      {heading}
    </Heading>
  ),
});
/** The page "Kommunicera evenemang" as its document holds it: a list of blocks, each of a kind from the catalogue. */
export function eventBlocks(): PageBlock[] {
  return [
    {
      id: 'intro',
      kind: 'Text',
      label: 'Ett evenemang berör fler än dem som kommer',
      node: (
        <Markdown>
          {'Ett evenemang berör fler än dem som kommer. Börja med dem som påverkas mest, och berätta i god tid.'}
        </Markdown>
      ),
    },
    section('grupper', 'Tre grupper behöver olika information', 'Vem du når'),
    {
      id: 'kort',
      kind: 'Kort',
      label: 'Tre kort',
      node: (
        <Grid columns={{ minWidth: 240 }} gap={3}>
          {GROUPS.map(([title, about, wants]) => (
            <Card key={title} padding={4}>
              <VStack gap={2}>
                <VStack gap={0.5}>
                  <Text weight="bold">{title}</Text>
                  <Text type="supporting" color="secondary">
                    {about}
                  </Text>
                </VStack>
                <Markdown>{wants}</Markdown>
              </VStack>
            </Card>
          ))}
        </Grid>
      ),
    },
    {
      id: 'notis',
      kind: 'Notis',
      label: 'Informera dem som påverkas',
      node: (
        <Banner
          status="info"
          title="Informera dem som påverkas, inte bara dem som ska komma"
          description="Den som får en avstängd gata utan förvarning hör av sig. Den som fick veta i tid gör sällan det."
          collapsible={false}
        />
      ),
    },
    section('kanaler', 'Välj kanal efter hur stort evenemanget är', 'Kanaler'),
    {
      id: 'valjare',
      kind: 'Väljare',
      label: 'Hur stort är evenemanget?',
      node: (
        <VStack gap={3}>
          <RadioList label="Hur stort är evenemanget?" value="gata" onChange={nothing}>
            <RadioListItem value="litet" label="Litet evenemang för en avgränsad grupp" />
            <RadioListItem value="publikt" label="Publikt evenemang för många besökare" />
            <RadioListItem value="gata" label="Evenemang som stänger gator eller ger buller" />
          </RadioList>
          <Card variant="muted" padding={4}>
            <VStack gap={2}>
              <Text weight="bold">Direkta kanaler först, sedan de breda</Text>
              <Markdown>
                {
                  '- Utskick i brevlådan till boende och verksamheter, minst två veckor före\n- Skyltar på platsen från samma dag\n- Kommunens webbplats och evenemangskalendern\n- Sociala medier veckan före'
                }
              </Markdown>
            </VStack>
          </Card>
        </VStack>
      ),
    },
    section('skriv', 'Det viktigaste först, i du-form', 'Skriv tydligt'),
    {
      id: 'jamforelse',
      kind: 'Jämförelse',
      label: 'Gör så här och undvik',
      node: (
        <Grid columns={{ minWidth: 300 }} gap={3}>
          <Card padding={4}>
            <VStack gap={2}>
              <HStack gap={2} vAlign="center">
                <StatusDot variant="success" label="Gör så här" aria-hidden />
                <Text weight="bold">Gör så här</Text>
              </HStack>
              <Markdown>{DO}</Markdown>
            </VStack>
          </Card>
          <Card padding={4}>
            <VStack gap={2}>
              <HStack gap={2} vAlign="center">
                <StatusDot variant="error" label="Undvik" aria-hidden />
                <Text weight="bold">Undvik</Text>
              </HStack>
              <Markdown>{AVOID}</Markdown>
            </VStack>
          </Card>
        </Grid>
      ),
    },
    {
      id: 'varning',
      kind: 'Notis',
      label: 'Ett gammalt besked som inte stämmer',
      node: (
        <Banner
          status="warning"
          title="Ett gammalt besked som inte stämmer"
          description="Om planen ändras: skicka ett nytt besked och säg tydligt vad som är nytt."
          collapsible={false}
        />
      ),
    },
    section('checklista', 'Bocka av före och efter evenemanget', 'Checklista'),
    {
      id: 'lista',
      kind: 'Checklista',
      label: 'Två grupper, fem punkter',
      node: (
        <VStack gap={3}>
          <HStack gap={3} vAlign="center">
            <Text type="supporting" color="secondary">
              2 av 5 avbockade
            </Text>
            <Button size="sm" variant="ghost" label="Nollställ" />
          </HStack>
          <CheckboxList label="Före evenemanget" value={['innehall', 'paverkan']} onChange={nothing} hasDividers>
            {BEFORE.map(([value, label, description]) => (
              <CheckboxListItem key={value} value={value} label={label} description={description} />
            ))}
          </CheckboxList>
          <CheckboxList label="Efter evenemanget" value={[]} onChange={nothing} hasDividers>
            {AFTER.map(([value, label, description]) => (
              <CheckboxListItem key={value} value={value} label={label} description={description} />
            ))}
          </CheckboxList>
        </VStack>
      ),
    },
    section('utskick', 'Skapa ditt utskick', 'Utskick'),
    {
      id: 'verktyg',
      kind: 'Kort',
      label: 'Informationsutskick',
      node: (
        <ItemCard
          item={{
            kind: 'Verktyg',
            from: 'Eneo',
            title: 'Informationsutskick',
            about: 'Utskick till boende och verksamheter som påverkas.',
          }}
        />
      ),
    },
    section('stod', 'Behöver du stöd?', 'Stöd'),
    {
      id: 'kontakt',
      kind: 'Kontaktperson',
      label: 'Kommunikationsansvarig för läsarens förvaltning',
      node: <Contact />,
    },
  ];
}
/** A page's blocks in its sections: every block of the kind "Avsnitt" starts one. */
function inSections(blocks: PageBlock[]): PageBlock[][] {
  const out: PageBlock[][] = [];
  for (const block of blocks) {
    if (block.kind === 'Avsnitt' || out.length === 0) out.push([]);
    out[out.length - 1]!.push(block);
  }
  return out;
}
/** A guidance page as its reader meets it, drawn from its blocks: each kind is an Astryx component. */
function Guidance() {
  const mobile = useMediaQuery('(max-width: 767px)');
  const blocks = eventBlocks();
  const parts = blocks.filter(b => b.kind === 'Avsnitt').map(b => ({ id: b.id, label: b.short ?? b.label, level: 2 }));
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        back={{ label: 'Kommunikation', href: '/entrances/communication' }}
        title="Kommunicera evenemang"
        meta="Vem du behöver nå, en tidplan och kanaler efter evenemangets storlek."
        actions={<Door />}
        label="Vägledning"
        scrollTabStop
        below={
          mobile ? (
            <HStack>
              <DropdownMenu button={{ label: 'På den här sidan', variant: 'secondary' }}>
                {parts.map(part => (
                  <DropdownMenuItem key={part.id} label={part.label} href={`#${part.id}`} />
                ))}
              </DropdownMenu>
            </HStack>
          ) : undefined
        }
        start={
          mobile ? undefined : (
            <LayoutPanel width={240} padding={5} hasDivider role="navigation" label="På den här sidan">
              <VStack gap={3}>
                <Text type="eyebrow">På den här sidan</Text>
                <Outline items={parts} activeId="kanaler" onActiveIdChange={nothing} label="På den här sidan" />
              </VStack>
            </LayoutPanel>
          )
        }
      >
        <VStack gap={8} maxWidth={860}>
          {inSections(blocks).map(group => (
            <VStack as="section" gap={4} key={group[0]!.id}>
              {group.map(block => (
                <Fragment key={block.id}>{block.node}</Fragment>
              ))}
            </VStack>
          ))}
        </VStack>
      </PageFrame>
    </Shell>
  );
}

export default function Ingang() {
  const v = variant();
  if (v === 'sida' || v === 'sidamobil') return <Guidance />;
  if (v === 'kommunikator') return <Entrance parts={COMMUNICATOR} view="communicator" />;
  return <Entrance parts={EMPLOYEE} view="employee" />;
}
