// PROPOSED: a second audience entrance, for managers, with ASSUMED content (the product
// owner had no material for it, 2026-12-01). It tests the interface the communication guide was read off: most of
// this entrance is items of connected systems, some of which show their figure, and its apps take other things than
// a form. What waits for the manager is not here: it is in Att göra.
// v=a: the entrance. v=mobil: on a phone.
import {
  Button,
  Card,
  ClickableCard,
  FigureRow,
  Grid,
  Heading,
  HStack,
  KeyFigure,
  PersonAvatar,
  SegmentedControl,
  SegmentedControlItem,
  StackItem,
  Text,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import { PageFrame } from '../frame';
import { Door, Shell } from '../proto';
import { Kind } from '../admin';

const nothing = () => {};
type ItemKind = 'Vägledning' | 'Verktyg' | 'Assistent' | 'Flöde' | 'Länk';
interface Item {
  kind: ItemKind;
  /** The connected system a tool, an assistant or a flow comes from. */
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

const PARTS: Part[] = [
  {
    title: 'Verktyg',
    about: 'Det du gör som chef, samlat från flera system.',
    items: [
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Granska avtal',
        about: 'Ladda upp ett avtal och få det granskat mot kommunens checklista.',
      },
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Förbered medarbetarsamtal',
        about: 'Underlag för samtalet med den medarbetare du väljer.',
      },
      {
        kind: 'Verktyg',
        from: 'Eneo',
        title: 'Tjänsteanteckning',
        about: 'En anteckning enligt mallen, som Word-fil.',
      },
      {
        kind: 'Verktyg',
        from: 'IT-tjänster',
        title: 'Beställ till ny medarbetare',
        about: 'Dator, telefon och behörigheter inför första dagen.',
      },
      {
        kind: 'Verktyg',
        from: 'Avvikelsesystemet',
        title: 'Rapportera tillbud',
        about: 'Anmäl en händelse eller en risk i arbetsmiljön.',
      },
      {
        kind: 'Flöde',
        from: 'Eneo',
        title: 'Protokoll från inspelat möte',
        about: 'Ladda upp inspelningen. Protokollet kommer till Att göra när det är klart.',
      },
      {
        kind: 'Assistent',
        from: 'Eneo',
        title: 'HR-assistenten',
        about: 'Svarar på frågor om avtal, ledighet och arbetsrätt.',
      },
    ],
  },
  {
    title: 'Vägledning',
    about: 'Så gör du, steg för steg.',
    items: [
      g('Rehabilitering steg för steg', 'Från första sjukdagen till avslut, med vad du ska göra när.'),
      g('Rekrytera', 'Behov, annons, urval, intervju och beslut.'),
      g('Lönesamtal och lönesättning', 'Förbered, genomför och meddela ny lön.'),
      g('Ditt arbetsmiljöansvar', 'Vad som är delegerat till dig och vad du ska följa upp.'),
      g('Introducera en ny medarbetare', 'Före första dagen, första veckan och första halvåret.'),
      {
        kind: 'Länk',
        from: 'Kompetensplattformen',
        title: 'Ny som chef',
        about: 'Kommunens introduktionsutbildning för nya chefer.',
      },
    ],
  },
];

function ItemCard({ item }: { item: Item }) {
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

/** Items of connected systems that show their figure: each is the way to the view it comes from. */
function Figures() {
  return (
    <VStack as="section" gap={3}>
      <Title title="Din enhet" about="Skönsmons skola, 34 medarbetare." />
      <FigureRow>
        <KeyFigure
          name="Sjukfrånvaro 6,2 procent"
          label="Sjukfrånvaro"
          value="6,2 %"
          tone="warning"
          line="Över målet 5,0 %"
          foot="Beslutsstödet · oktober"
          href="#"
        />
        <KeyFigure
          name="Utfall mot budget 98 procent"
          label="Utfall mot budget"
          value="98 %"
          tone="success"
          line="Inom budget"
          foot="Ekonomisystemet · oktober"
          href="#"
        />
        <KeyFigure
          name="Vikariepass utan vikarie 3"
          label="Pass utan vikarie"
          value="3"
          tone="warning"
          line="Vecka 50"
          foot="Bemanningssystemet"
          href="#"
        />
        <KeyFigure
          name="Öppna tillbud 2"
          label="Öppna tillbud"
          value="2"
          line="Äldsta från 14 november"
          foot="Avvikelsesystemet"
          href="#"
        />
      </FigureRow>
    </VStack>
  );
}

/** The person the directory gives for the reader's own administration. */
function Contact() {
  return (
    <Card padding={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <PersonAvatar name="Amir Hosseini" size="lg" />
        <StackItem size="fill">
          <VStack gap={0}>
            <Text weight="bold">Amir Hosseini</Text>
            <Text type="supporting" color="secondary">
              HR-partner, Barn- och utbildningsförvaltningen
            </Text>
          </VStack>
        </StackItem>
        <Button variant="secondary" label="Visa kontaktuppgifter" href="#" />
      </HStack>
    </Card>
  );
}

export default function Chef() {
  const mobile = useMediaQuery('(max-width: 767px)');
  const views = (
    <SegmentedControl
      label="Visa som"
      value="manager"
      onChange={nothing}
      {...(mobile ? { layout: 'fill' as const } : {})}
    >
      <SegmentedControlItem value="manager" label="Chef" />
      <SegmentedControlItem value="new" label="Ny som chef" />
    </SegmentedControl>
  );
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        cards
        title="Chef"
        meta="Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef."
        actions={
          <HStack gap={3} vAlign="center" wrap="wrap">
            {!mobile && views}
            <Door />
          </HStack>
        }
        below={mobile ? views : undefined}
      >
        <VStack gap={8}>
          <Figures />
          {PARTS.map(part => (
            <VStack as="section" gap={3} key={part.title}>
              <Title title={part.title} about={part.about} />
              <Grid columns={{ minWidth: 340 }} gap={3}>
                {part.items.map(item => (
                  <ItemCard key={item.title} item={item} />
                ))}
              </Grid>
            </VStack>
          ))}
          <VStack as="section" gap={3}>
            <Title title="Ta hjälp av HR" about="HR-partner för din förvaltning." />
            <Contact />
          </VStack>
        </VStack>
      </PageFrame>
    </Shell>
  );
}
