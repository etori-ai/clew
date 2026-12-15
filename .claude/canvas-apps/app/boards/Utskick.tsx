// PROPOSED: an "app" in Clew, drawn from the real components. The mailing of the
// communication guide (kommunikation.sundsvall.dev/informationsutskick) as a page of a new page type on Astryx's
// `form-two-column` template: the form Clew draws from the app's field schema, and beside it the document the
// underlying function returns, shown in Clew's own document reader (`DocumentSurface`, D79).
// v=a: filled in. v=block: the same page scrolled to the repeated blocks. v=saknas: "Skapa PDF" pressed too early.
// v=ai: filled in by the assistant, its pane beside the page.
import { useEffect, useState, type ReactNode } from 'react';
import {
  Banner,
  Button,
  Card,
  CheckboxInput,
  DateInput,
  DocumentSurface,
  EmptyState,
  FileInput,
  FormLayout,
  Grid,
  Heading,
  HStack,
  Icon,
  IconButton,
  LayoutPanel,
  SegmentedControl,
  SegmentedControlItem,
  StackItem,
  Text,
  TextArea,
  TextInput,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import {
  ArrowDownIcon,
  ArrowDownTrayIcon,
  ArrowUpIcon,
  DocumentIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import type { DocumentDescriptor } from '@clew/contracts';
import { PageFrame } from '../frame';
import { AskPane, Door, Shell, variant } from '../proto';

interface Block {
  heading: string;
  text: string;
  list?: boolean;
}
interface Mailing {
  name: string;
  date: string;
  picture: boolean;
  alt: string;
  caption: string;
  credit: string;
  heading: string;
  lead: string;
  blocks: Block[];
  sender: string;
  url: string;
  contact: string;
  role: string;
  phone: string;
}
const BLOCKS: Block[] = [
  {
    heading: 'Vad händer?',
    text: 'Musikfest i centrum arrangeras på Storgatan och Stora torget, med två scener och servering längs gatan.',
  },
  { heading: 'Varför?', text: 'Gatan stängs för att besökare, artister och personal ska kunna röra sig säkert.' },
  {
    heading: 'När?',
    text: 'Lördag 12 september klockan 10–23. Scenerna byggs från klockan 7 och musiken slutar klockan 22.',
  },
  {
    heading: 'Hur påverkas jag?',
    list: true,
    text: 'Du kan inte köra in på eller ut från Storgatan under dagen.\nParkera på Esplanaden eller i parkeringshuset Nybrogatan.\nBuss 1 och 4 stannar på en tillfällig hållplats vid Köpmangatan.\nDet kan höras musik fram till klockan 22.',
  },
  {
    heading: 'Vem är ansvarig?',
    text: 'Kultur- och fritidsförvaltningen arrangerar festen tillsammans med stadens näringsidkare.',
  },
];
const FILLED: Mailing = {
  name: 'Musikfest i centrum',
  date: '2026-09-01',
  picture: true,
  alt: 'Karta över centrum där Storgatan är markerad som avstängd mellan Esplanaden och Nybrogatan.',
  caption: 'Storgatan är avstängd mellan Esplanaden och Nybrogatan. P: parkering under dagen. H: tillfällig hållplats.',
  credit: 'Karta: Stadsbyggnadskontoret',
  heading: 'Lördag 12 september stängs Storgatan för en musikfest',
  lead: 'Mellan klockan 10 och 23 är Storgatan avstängd för trafik mellan Esplanaden och Nybrogatan. Du som bor eller har verksamhet längs gatan kommer fram till fots hela dagen.',
  blocks: BLOCKS,
  sender: 'Kultur- och fritidsförvaltningen',
  url: 'www.sundsvall.se/musikfest',
  contact: 'Karin Lindqvist',
  role: 'Evenemangssamordnare',
  phone: '070-174 06 15',
};
/** What the assistant could fill in from what the person wrote: no picture, and nobody to ask. */
const BY_ASSISTANT: Mailing = {
  ...FILLED,
  picture: false,
  alt: '',
  caption: '',
  credit: '',
  contact: '',
  role: '',
  phone: '',
};
const EMPTY: Mailing = {
  ...FILLED,
  name: '',
  picture: false,
  alt: '',
  caption: '',
  credit: '',
  heading: '',
  lead: '',
  sender: '',
  url: '',
  contact: '',
  role: '',
  phone: '',
  blocks: BLOCKS.map(b => ({ ...b, text: '' })),
};
const nothing = () => {};
const missing = (what: string) => ({ type: 'error' as const, message: `Fyll i ${what}.` });

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack as="section" gap={4}>
      <Heading level={2}>{title}</Heading>
      {children}
    </VStack>
  );
}

/** One of the repeated blocks: the schema's repeated group, drawn as a card with its own moves. */
function BlockCard({ block, first, last }: { block: Block; first: boolean; last: boolean }) {
  const named = block.heading || 'blocket';
  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <FormLayout>
          <HStack gap={2} vAlign="end">
            <StackItem size="fill">
              <TextInput label="Rubrik" value={block.heading} onChange={nothing} />
            </StackItem>
            <IconButton
              variant="ghost"
              label={`Flytta upp ${named}`}
              tooltip="Flytta upp"
              icon={<Icon icon={ArrowUpIcon} />}
              isDisabled={first}
            />
            <IconButton
              variant="ghost"
              label={`Flytta ned ${named}`}
              tooltip="Flytta ned"
              icon={<Icon icon={ArrowDownIcon} />}
              isDisabled={last}
            />
            <IconButton variant="ghost" label={`Ta bort ${named}`} tooltip="Ta bort" icon={<Icon icon={TrashIcon} />} />
          </HStack>
          <TextArea label="Text" rows={block.list ? 4 : 2} value={block.text} onChange={nothing} />
          <CheckboxInput
            label="Punktlista"
            description="Varje rad blir en punkt."
            value={!!block.list}
            onChange={nothing}
          />
        </FormLayout>
      </VStack>
    </Card>
  );
}

function Form({ m, pressed }: { m: Mailing; pressed: boolean }) {
  const need = (value: string, what: string) => (pressed && !value ? { status: missing(what) } : {});
  return (
    <VStack gap={8} maxWidth={760}>
      <Part title="Överst">
        <FormLayout defaultOptionality="required">
          <Grid columns={{ minWidth: 300 }} gap={4}>
            <TextInput
              label="Evenemangets eller händelsens namn"
              value={m.name}
              onChange={nothing}
              {...need(m.name, 'namnet')}
            />
            <DateInput label="Utskickets datum" value={m.date as never} onChange={nothing} format="date" />
          </Grid>
        </FormLayout>
      </Part>
      <Part title="Bild eller karta">
        <FormLayout defaultOptionality="required">
          <FileInput
            label="Bild"
            isOptional
            accept="image/png,image/jpeg"
            description="Visa var det händer, gärna med en karta."
            placeholder="Välj en bild"
            value={m.picture ? new File(['.'], 'karta-storgatan.png', { type: 'image/png' }) : null}
            onChange={nothing}
          />
          <TextArea
            label="Beskrivning av bilden"
            description="Läses upp av skärmläsare för den som inte ser bilden. Skriv vad bilden visar och varför den finns med."
            isOptional={!m.picture}
            rows={2}
            value={m.alt}
            onChange={nothing}
          />
          <TextInput label="Bildtext" isOptional value={m.caption} onChange={nothing} />
          <TextInput label="Fotograf eller upphov" isOptional value={m.credit} onChange={nothing} />
        </FormLayout>
      </Part>
      <Part title="Rubrik och ingress">
        <FormLayout defaultOptionality="required">
          <TextInput
            label="Rubrik"
            description="Vad, var och när."
            value={m.heading}
            onChange={nothing}
            {...need(m.heading, 'rubriken')}
          />
          <TextArea
            label="Ingress"
            description="Två till tre meningar."
            rows={3}
            value={m.lead}
            onChange={nothing}
            {...need(m.lead, 'ingressen')}
          />
        </FormLayout>
      </Part>
      <Part title="Textblock">
        <VStack gap={3}>
          {m.blocks.map((b, i) => (
            <BlockCard key={b.heading} block={b} first={i === 0} last={i === m.blocks.length - 1} />
          ))}
          <HStack>
            <Button variant="secondary" label="Lägg till block" icon={<Icon icon={PlusIcon} />} />
          </HStack>
        </VStack>
      </Part>
      <Part title="Avsändare och kontakt">
        <FormLayout defaultOptionality="required">
          <Grid columns={{ minWidth: 300 }} gap={4}>
            <TextInput label="Avsändare" value={m.sender} onChange={nothing} {...need(m.sender, 'avsändaren')} />
            <TextInput label="Webbadress med mer information" type="url" isOptional value={m.url} onChange={nothing} />
            <TextInput
              label="Kontaktperson"
              description="En namngiven person som kan svara på frågor."
              value={m.contact}
              onChange={nothing}
              {...need(m.contact, 'kontaktpersonen')}
            />
            <TextInput label="Roll" isOptional value={m.role} onChange={nothing} />
            <TextInput
              label="Telefon"
              type="tel"
              value={m.phone}
              onChange={nothing}
              {...need(m.phone, 'telefonnumret')}
            />
          </Grid>
        </FormLayout>
      </Part>
    </VStack>
  );
}

const DOCUMENT: DocumentDescriptor = {
  id: 'utskick',
  revision: '1',
  title: 'Informationsutskick: Musikfest i centrum',
  filename: 'informationsutskick-musikfest-i-centrum.pdf',
  mediaType: 'application/pdf',
  size: 180890,
  sha256: '0'.repeat(64),
  required: false,
};
/** The document the function returned, in Clew's own reader. */
function Preview({ file }: { file: string | null }) {
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  useEffect(() => {
    if (!file) return;
    document.body.dataset.wantsDoc = '1';
    void fetch(file)
      .then(r => r.arrayBuffer())
      .then(setBytes);
  }, [file]);
  return (
    <VStack gap={4}>
      <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={2}>Förhandsvisning</Heading>
        {file && (
          <Text type="supporting" color="secondary">
            A4, ryms på en sida
          </Text>
        )}
      </HStack>
      {file ? (
        bytes && (
          <Card variant="muted" padding={4}>
            <DocumentSurface bytes={bytes} document={DOCUMENT} onReady={() => (document.body.dataset.doc = '1')} />
          </Card>
        )
      ) : (
        <EmptyState
          icon={<Icon icon={DocumentIcon} />}
          title="Ingen förhandsvisning än"
          description="Den visas när utskicket har en rubrik och en ingress."
        />
      )}
      <Text type="supporting" color="secondary">
        Utskicket sparas inte. PDF:en skapas när du trycker på Skapa PDF och hämtas direkt.
      </Text>
    </VStack>
  );
}

const PREVIEW_WIDTH = 540;

export default function Utskick() {
  const v = variant();
  const mobile = useMediaQuery('(max-width: 767px)');
  const m = v === 'saknas' ? EMPTY : v === 'ai' ? BY_ASSISTANT : FILLED;
  const file = v === 'saknas' ? null : v === 'ai' ? '/utskick-ai.pdf' : '/utskick.pdf';
  useEffect(() => {
    if (v !== 'block') return;
    const timer = setTimeout(() => {
      const at = [...document.querySelectorAll('h2')].find(h => h.textContent === 'Textblock');
      at?.scrollIntoView({ block: 'start' });
    }, 500);
    return () => clearTimeout(timer);
  }, [v]);
  const notice =
    v === 'saknas' ? (
      <Banner
        status="error"
        title="Fem uppgifter saknas"
        description="Namn, rubrik, ingress, kontaktperson och telefon behövs innan PDF:en kan skapas."
        collapsible={false}
      />
    ) : v === 'ai' ? (
      <Banner
        status="info"
        title="Assistenten har fyllt i utskicket"
        description="Bild, kontaktperson och telefon är tomma. Läs igenom texten innan du skapar PDF:en."
        collapsible={false}
        endContent={<Button variant="secondary" label="Ångra ifyllningen" />}
      />
    ) : undefined;
  const show = mobile ? (
    <SegmentedControl label="Visa" value="form" onChange={nothing} layout="fill">
      <SegmentedControlItem value="form" label="Formulär" />
      <SegmentedControlItem value="preview" label="Förhandsvisning" />
    </SegmentedControl>
  ) : undefined;
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        back={{ label: 'Kommunikation', href: '/entrances/communication' }}
        title="Informationsutskick"
        meta="Utskick till boende och verksamheter som påverkas, enligt kommunens mall."
        actions={
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button variant="ghost" label="Börja om" />
            <Button variant="primary" label="Skapa PDF" icon={<Icon icon={ArrowDownTrayIcon} color="inherit" />} />
            <Door />
          </HStack>
        }
        below={
          notice || show ? (
            <VStack gap={4}>
              {notice}
              {show}
            </VStack>
          ) : undefined
        }
        label="Formulär"
        scrollTabStop
        end={
          mobile ? undefined : (
            <LayoutPanel
              width={v === 'ai' ? 460 : PREVIEW_WIDTH}
              padding={6}
              hasDivider
              isScrollable
              role="complementary"
              label="Förhandsvisning"
            >
              <Preview file={file} />
            </LayoutPanel>
          )
        }
        aside={
          v === 'ai' ? (
            <AskPane
              about="Informationsutskick"
              subject="utskicket"
              placeholder="Be om en ändring eller fråga om utskicket"
              reach={{ reads: ['Det som står i formuläret'], prepares: ['Fälten i utskicket'] }}
              turns={[
                {
                  asked:
                    'Vi stänger Storgatan mellan Esplanaden och Nybrogatan lördag 12 september kl 10–23 för Musikfest i centrum. Buss 1 och 4 får en tillfällig hållplats vid Köpmangatan. Kultur- och fritid arrangerar.',
                  answer:
                    'Jag har fyllt i namn, rubrik, ingress, fem textblock och avsändare utifrån det du skrev.\n\nDet här står tomt, eftersom det inte framgår:\n\n- Bild eller karta\n- Kontaktperson, roll och telefon\n\nDu skapar PDF:en själv när texten stämmer.',
                },
              ]}
            />
          ) : undefined
        }
      >
        <Form m={m} pressed={v === 'saknas'} />
      </PageFrame>
    </Shell>
  );
}
