// PROPOSED: an app that is not a form. "Granska avtal": a file in, instructions (a skill of
// a connected system, never written in Clew), the functions that read the file and write the report, the
// organisation's checklist as reference material, and findings out beside the contract. The same page type as the
// mailing: what the app takes in and gives in the column, the document in the end panel, in Clew's own reader.
// v=a: a contract chosen, before the review. v=fynd: the findings beside the contract. v=ai: a question about the open
// contract, in the pane beside the page. v=mobil: the findings on a phone.
import { useEffect, useState, type ReactNode } from 'react';
import {
  Badge,
  Banner,
  Button,
  Card,
  DocumentSurface,
  FileInput,
  FormLayout,
  Heading,
  HStack,
  Icon,
  LayoutPanel,
  List,
  ListItem,
  MetadataList,
  MetadataListItem,
  RadioList,
  RadioListItem,
  SegmentedControl,
  SegmentedControlItem,
  Text,
  TextArea,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import type { DocumentDescriptor } from '@clew/contracts';
import { PageFrame } from '../frame';
import { AskPane, Door, Shell, variant } from '../proto';
import { Kind } from '../admin';

const nothing = () => {};
const FILE = 'avtal-lokalvard-forskolor.pdf';
const CONTRACT: DocumentDescriptor = {
  id: 'avtal',
  revision: '1',
  title: 'Avtal om lokalvård i kommunens förskolor',
  filename: FILE,
  mediaType: 'application/pdf',
  size: 96212,
  sha256: '0'.repeat(64),
  required: false,
};

/** The contract the person chose, in Clew's own reader, at the page a finding points to. */
function Contract({ page }: { page: number }) {
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  useEffect(() => {
    document.body.dataset.wantsDoc = '1';
    void fetch('/avtal.pdf')
      .then(r => r.arrayBuffer())
      .then(setBytes);
  }, []);
  return (
    <VStack gap={4}>
      <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={2}>Avtalet</Heading>
        <Text type="supporting" color="secondary">
          {FILE}, 4 sidor
        </Text>
      </HStack>
      {bytes && (
        <Card variant="muted" padding={4}>
          <DocumentSurface
            bytes={bytes}
            document={CONTRACT}
            position={{ page }}
            onReady={() => (document.body.dataset.doc = '1')}
          />
        </Card>
      )}
      <Text type="supporting" color="secondary">
        Varken avtalet eller granskningen sparas.
      </Text>
    </VStack>
  );
}

/** What the app takes in: a file, a choice among the organisation's checklists, and a free line. */
export function Start({
  note = 'Vi vill kunna avsluta avtalet om förskolor läggs ned.',
  level = 2,
  labelWidth = 180,
}: { note?: string; level?: 2 | 3; labelWidth?: number } = {}) {
  return (
    <VStack gap={8} maxWidth={760}>
      <VStack as="section" gap={4}>
        <Heading level={level}>Det som ska granskas</Heading>
        <FormLayout defaultOptionality="required">
          <FileInput
            label="Avtal"
            accept="application/pdf,.docx"
            description="PDF eller Word, högst 20 MB."
            placeholder="Välj en fil"
            value={new File(['.'], FILE, { type: 'application/pdf' })}
            onChange={nothing}
          />
          <RadioList label="Granska mot" value="avtal" onChange={nothing}>
            <RadioListItem
              value="avtal"
              label="Checklista för avtal, version 3"
              description="Upphandlingsenheten. 12 punkter."
            />
            <RadioListItem
              value="bitrade"
              label="Checklista för personuppgiftsbiträdesavtal, version 2"
              description="Dataskyddsombudet. 9 punkter."
            />
          </RadioList>
          <TextArea label="Något särskilt att titta efter" isOptional rows={2} value={note} onChange={nothing} />
        </FormLayout>
      </VStack>
      <VStack as="section" gap={4}>
        <Heading level={level}>Så går granskningen till</Heading>
        <MetadataList columns="single" label={{ position: 'start', width: labelWidth }}>
          <MetadataListItem label="Läses av">Kommunens AI-tjänst</MetadataListItem>
          <MetadataListItem label="Jämförs med">Checklistan du väljer, punkt för punkt</MetadataListItem>
          <MetadataListItem label="Du får">Fynden bredvid avtalet, och en rapport om du vill ha en</MetadataListItem>
          <MetadataListItem label="Sparas">Varken avtalet eller granskningen</MetadataListItem>
        </MetadataList>
      </VStack>
    </VStack>
  );
}

interface Finding {
  where: string;
  page: number;
  title: string;
  point: string;
  quote?: string;
}
const TO_FIX: Finding[] = [
  {
    where: '§ 7 Avtalstid och förlängning',
    page: 3,
    title: 'Avtalet förlängs automatiskt',
    point: 'Punkt 4. Ett avtal ska inte förlängas utan att kommunen fattar ett eget beslut om det.',
    quote:
      'Avtalet förlängs därefter automatiskt med tolv månader i taget om det inte sägs upp senast nio månader före avtalstidens utgång.',
  },
  {
    where: '§ 10 Ansvar',
    page: 3,
    title: 'Ansvaret är begränsat till ett prisbasbelopp',
    point: 'Punkt 8. Ansvarsbegränsningen ska stå i proportion till avtalets värde.',
    quote: 'Leverantörens sammanlagda ansvar är begränsat till ett prisbasbelopp per skadetillfälle.',
  },
  {
    where: '§ 11 Personuppgifter',
    page: 4,
    title: 'Personuppgiftsbiträdesavtal saknas',
    point: 'Punkt 10. När leverantören kan ta del av personuppgifter ska ett biträdesavtal vara bilaga.',
  },
];
const TO_CHECK: Finding[] = [
  {
    where: '§ 8 Pris och prisjustering',
    page: 3,
    title: 'Prisjustering efter index utan tak',
    point: 'Punkt 6. Jämför indexet och taket med upphandlingsdokumenten.',
  },
  {
    where: '§ 12 Uppsägning',
    page: 4,
    title: 'Nio månaders uppsägningstid, inget om nedlagda förskolor',
    point: 'Det du bad om: avtalet säger inget om att avsluta det för en förskola som läggs ned.',
  },
];
const FINE: [string, string][] = [
  ['Parter och organisationsnummer', 'Sida 1'],
  ['Omfattning och bilagor', '§ 2, sida 1'],
  ['Avtalshandlingarnas ordning', '§ 3, sida 1'],
  ['Krav på personal', '§ 5, sida 2'],
  ['Uppföljning och vite', '§ 6, sida 2'],
  ['Betalningsvillkor', '§ 9, sida 3'],
  ['Tillämplig lag och tvist', '§ 13, sida 4'],
];

function FindingCard({ finding }: { finding: Finding }) {
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <VStack gap={1}>
          <Kind>{`${finding.where} · sida ${finding.page}`}</Kind>
          <Text weight="bold">{finding.title}</Text>
          <Text type="supporting" color="secondary">
            {finding.point}
          </Text>
        </VStack>
        {finding.quote && (
          <Card variant="muted" padding={3}>
            <Text>{`”${finding.quote}”`}</Text>
          </Card>
        )}
        <HStack>
          <Button size="sm" variant="secondary" label={`Visa sida ${finding.page} i avtalet`} />
        </HStack>
      </VStack>
    </Card>
  );
}
function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <VStack as="section" gap={3}>
      <HStack gap={2} vAlign="center">
        <Heading level={2}>{title}</Heading>
        <Badge label={String(count)} />
      </HStack>
      {children}
    </VStack>
  );
}
/** What the app gives: the findings, each with where it stands, what the checklist says and the words it is about. */
function Findings() {
  return (
    <VStack gap={8} maxWidth={760}>
      <Group title="Behöver åtgärdas" count={TO_FIX.length}>
        {TO_FIX.map(f => (
          <FindingCard key={f.title} finding={f} />
        ))}
      </Group>
      <Group title="Kontrollera" count={TO_CHECK.length}>
        {TO_CHECK.map(f => (
          <FindingCard key={f.title} finding={f} />
        ))}
      </Group>
      <Group title="Utan anmärkning" count={FINE.length}>
        <Card padding={2}>
          <List>
            {FINE.map(([label, where]) => (
              <ListItem key={label} label={label} description={where} />
            ))}
          </List>
        </Card>
      </Group>
    </VStack>
  );
}

export default function Granska() {
  const v = variant();
  const mobile = useMediaQuery('(max-width: 767px)');
  const start = v === 'a';
  const notice = start ? undefined : (
    <Banner
      status="info"
      title="Granskningen är gjord av AI"
      description="Den jämför avtalet med checklistan punkt för punkt. Läs fynden mot avtalet; granskningen ersätter inte en juridisk bedömning."
      collapsible={false}
    />
  );
  const show =
    mobile && !start ? (
      <SegmentedControl label="Visa" value="findings" onChange={nothing} layout="fill">
        <SegmentedControlItem value="findings" label="Fynd" />
        <SegmentedControlItem value="contract" label="Avtalet" />
      </SegmentedControl>
    ) : undefined;
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        back={{ label: 'Chef', href: '/entrances/managers' }}
        title="Granska avtal"
        meta={
          start
            ? 'Ladda upp ett avtal och få det granskat mot kommunens checklista.'
            : `${FILE} · granskat mot Checklista för avtal, version 3`
        }
        actions={
          <HStack gap={2} vAlign="center" wrap="wrap">
            {start ? (
              <Button variant="primary" label="Granska" />
            ) : (
              <>
                <Button variant="ghost" label="Granska ett annat avtal" />
                <Button
                  variant="primary"
                  label="Hämta rapporten"
                  icon={<Icon icon={ArrowDownTrayIcon} color="inherit" />}
                />
              </>
            )}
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
        label={start ? 'Det som ska granskas' : 'Fynd'}
        scrollTabStop
        end={
          mobile ? undefined : (
            <LayoutPanel
              width={v === 'ai' ? 460 : 540}
              padding={6}
              hasDivider
              isScrollable
              role="complementary"
              label="Avtalet"
            >
              <Contract page={start ? 1 : 3} />
            </LayoutPanel>
          )
        }
        aside={
          v === 'ai' ? (
            <AskPane
              about="Granska avtal"
              subject="avtalet"
              placeholder="Fråga om avtalet eller om ett fynd"
              reach={{ reads: ['Avtalet som står öppet', 'Fynden och checklistan'] }}
              turns={[
                {
                  asked: 'Vad händer om vi vill avsluta avtalet redan efter första året?',
                  answer:
                    'Då behöver ni säga upp det senast den 31 mars 2027.\n\n- Avtalet gäller till och med den 31 december 2028 (§ 7, sida 3).\n- Vardera parten kan säga upp det med nio månaders uppsägningstid (§ 12, sida 4).\n\nAvtalet säger inget om att avsluta det för en enskild förskola. Det är ett av fynden under Kontrollera.',
                },
              ]}
            />
          ) : undefined
        }
      >
        {start ? <Start /> : <Findings />}
      </PageFrame>
    </Shell>
  );
}
