// PROPOSED (2026-12-11, "one assistant, one catalogue"): Min AI's three other pages. None of them is a conversation,
// so none has the conversations' column.
// v=uppdrag: what the assistant does later or again, each with when, what it did last, and a switch.
// v=aktivitet: what the assistant did by itself, read from the audit rows where it is the actor, with the rule that
// let it and the way to take it back. v=minne: what it remembers about the person, all of it shown and removable.
import type { ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  Heading,
  HStack,
  Icon,
  IconButton,
  Layout,
  LayoutContent,
  LayoutHeader,
  Link,
  List,
  ListItem,
  Switch,
  Table,
  Text,
  VStack,
  proportional,
  registerTable,
} from '@clew/ui';
import { TrashIcon } from '@heroicons/react/24/outline';
import { MinAi, type MinAiPage } from '../minai';
import { variant } from '../proto';

const nothing = () => {};

interface Task {
  id: string;
  title: string;
  about: string;
  when: string;
  last: string;
  next: string;
  on: boolean;
  /** Said under the title where the task waits for something of the person's. */
  waits?: string;
}
const TASKS: Task[] = [
  {
    id: 'budget',
    title: 'Budgetavvikelser varje måndag',
    about: 'Jämför utfall mot budget och säg till om en enhet går över 3 %.',
    when: 'Måndagar kl. 07.00',
    last: '7 dec. · två enheter över',
    next: '14 dec.',
    on: true,
  },
  {
    id: 'konto',
    title: 'Påminnelse: stäm av konto 1930 inför bokslutet',
    about: 'En gång.',
    when: 'Fredag 18 dec. kl. 09.00',
    last: 'Inte än',
    next: '18 dec.',
    on: true,
  },
  {
    id: 'faktura',
    title: 'Säg till när fakturan från städbolaget kommer',
    about: 'Ekonomisystemet säger till när den finns att attestera.',
    when: 'När den kommer',
    last: 'Inte än',
    next: 'Väntar på Ekonomisystemet',
    on: true,
  },
  {
    id: 'lokal',
    title: 'Sammanfatta nya lokalärenden varje fredag',
    about: 'Läser Ärenden som du.',
    when: 'Fredagar kl. 15.00',
    last: '4 dec. · sex nya ärenden',
    next: 'När du är inloggad',
    on: true,
    waits: 'Ärenden läses med din inloggning, så uppdraget körs nästa gång du är här.',
  },
  {
    id: 'semester',
    title: 'Semestersaldon i teamet, första i månaden',
    about: 'Läser Personalsystemet som du.',
    when: 'Den 1:a varje månad',
    last: '1 nov.',
    next: 'Pausat',
    on: false,
  },
];

function Tasks() {
  return (
    <Card padding={0}>
      <Table<Task>
        aria-label="Uppdrag"
        data={TASKS}
        idKey="id"
        {...registerTable}
        columns={[
          {
            key: 'title',
            header: 'Uppdrag',
            width: proportional(3, { minWidth: 320 }),
            renderCell: r => (
              <VStack gap={0.5}>
                <Link href={`/conversations/tasks/${r.id}`} color="primary" weight="semibold">
                  {r.title}
                </Link>
                <Text type="supporting" color="secondary">
                  {r.waits ?? r.about}
                </Text>
              </VStack>
            ),
          },
          { key: 'when', header: 'När', width: proportional(1.4, { minWidth: 170 }), renderCell: r => r.when },
          { key: 'last', header: 'Senast', width: proportional(1.4, { minWidth: 170 }), renderCell: r => r.last },
          {
            key: 'next',
            header: 'Nästa',
            width: proportional(1.4, { minWidth: 170 }),
            renderCell: r => (r.waits ? <Badge variant="warning" label={r.next} /> : r.next),
          },
          {
            key: 'on',
            header: 'På',
            renderCell: r => <Switch size="sm" label={`${r.title} på`} isLabelHidden value={r.on} onChange={nothing} />,
          },
        ]}
      />
    </Card>
  );
}

interface Done {
  id: string;
  at: string;
  what: string;
  detail: string;
  rule: string;
  undo?: string;
}
const DONE: Done[] = [
  {
    id: 'a',
    at: 'I dag 11.05',
    what: 'Satte en påminnelse',
    detail: 'Stäm av konto 1930 inför bokslutet, fredag 18 dec. kl. 09.00',
    rule: 'Du bad om det i ett samtal',
    undo: 'Ångra',
  },
  {
    id: 'b',
    at: '7 dec. 07.00',
    what: 'Körde uppdraget Budgetavvikelser varje måndag',
    detail: 'Läste Ekonomisystemet som du och la en rad under Behöver dig',
    rule: 'Uppdrag du har skapat',
  },
  {
    id: 'c',
    at: '4 dec. 14.12',
    what: 'Markerade en avisering som läst',
    detail: 'IT-servicedesken: beställningen av två skärmar är levererad',
    rule: 'Påslaget av en administratör för IT-servicedesken',
    undo: 'Ångra',
  },
  {
    id: 'd',
    at: '24 nov. 10.31',
    what: 'Sparade en anteckning',
    detail: 'Du vill ha belopp i tusentals kronor',
    rule: 'Du bad om det i ett samtal',
    undo: 'Ta bort',
  },
];
function Activity() {
  return (
    <Card padding={0}>
      <Table<Done>
        aria-label="Aktivitet"
        data={DONE}
        idKey="id"
        {...registerTable}
        columns={[
          { key: 'at', header: 'När', width: proportional(1, { minWidth: 130 }), renderCell: r => r.at },
          {
            key: 'what',
            header: 'Vad Min AI gjorde',
            width: proportional(3, { minWidth: 320 }),
            renderCell: r => (
              <VStack gap={0.5}>
                <Text weight="semibold">{r.what}</Text>
                <Text type="supporting" color="secondary">
                  {r.detail}
                </Text>
              </VStack>
            ),
          },
          {
            key: 'rule',
            header: 'Varför den fick',
            width: proportional(2, { minWidth: 220 }),
            renderCell: r => <Text type="supporting">{r.rule}</Text>,
          },
          {
            key: 'undo',
            header: 'Ta tillbaka',
            renderCell: r =>
              r.undo ? (
                <Button size="sm" variant="secondary" label={r.undo} aria-label={`${r.undo}: ${r.what}`} />
              ) : (
                <Text type="supporting" color="secondary">
                  Inget att ångra
                </Text>
              ),
          },
        ]}
      />
    </Card>
  );
}

const NOTES = [
  {
    id: 'a',
    text: 'Du följer Barn- och utbildningsförvaltningen i första hand.',
    from: 'Från samtalet Månadsrapport för november · 11 dec.',
  },
  { id: 'b', text: 'Du vill ha belopp i tusentals kronor.', from: 'Du bad om det i ett samtal · 24 nov.' },
  {
    id: 'c',
    text: 'Månadsrapporten ska ha utfall och helårsprognos, inte kommentarer per enhet.',
    from: 'Från samtalet Månadsrapport för oktober · 9 nov.',
  },
];
function Memory() {
  return (
    <VStack gap={4}>
      <Card padding={4}>
        <Switch
          label="Min AI får spara anteckningar om hur jag vill ha det"
          description="Avslaget sparas inget nytt. Det som redan står här finns kvar tills du tar bort det."
          value
          onChange={nothing}
        />
      </Card>
      <Card padding={2}>
        <List hasDividers aria-label="Anteckningar">
          {NOTES.map(n => (
            <ListItem
              key={n.id}
              label={n.text}
              description={n.from}
              endContent={
                <IconButton
                  variant="ghost"
                  label={`Ta bort anteckningen: ${n.text}`}
                  icon={<Icon icon={TrashIcon} size="sm" />}
                />
              }
            />
          ))}
        </List>
      </Card>
    </VStack>
  );
}

const PAGES: Record<string, { page: MinAiPage; title: string; meta: string; action?: ReactNode; body: ReactNode }> = {
  uppdrag: {
    page: 'tasks',
    title: 'Uppdrag',
    meta: 'Det Min AI gör åt dig senare eller återkommande. Du skapar ett uppdrag genom att be om det i ett samtal.',
    body: <Tasks />,
  },
  aktivitet: {
    page: 'activity',
    title: 'Aktivitet',
    meta: 'Det Min AI har gjort på egen hand. Allt annat har du själv granskat och skickat.',
    body: <Activity />,
  },
  minne: {
    page: 'memory',
    title: 'Minne',
    meta: 'Det Min AI kommer ihåg om dig. Här står allt, och inget annat finns sparat.',
    action: <Button variant="secondary" label="Ta bort alla anteckningar" />,
    body: <Memory />,
  },
};

export default function MinAiPages() {
  const p = PAGES[variant()] ?? PAGES.uppdrag!;
  return (
    <MinAi page={p.page}>
      <Layout
        height="fill"
        contentWidth={1200}
        header={
          <LayoutHeader padding={6}>
            <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
              <VStack gap={1}>
                <Heading level={1}>{p.title}</Heading>
                <Text color="secondary">{p.meta}</Text>
              </VStack>
              {p.action}
            </HStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={6} label={p.title}>
            {p.body}
          </LayoutContent>
        }
      />
    </MinAi>
  );
}
