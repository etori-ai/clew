// PROPOSED (2026-12-11, "one assistant, one catalogue"): what an administrator decides about the assistant for one
// connected system, on the connection's own page (`apps/web/src/pages/admin/connector.tsx`, the tab Funktioner).
// Two things are new. "Svar får räknas på": what the system answers may be handed to the workbench for a question
// the person asks. "Utför själv": an action the connection has declared as one that can be undone may be carried
// out by the assistant without the person pressing; every other action stays a person's own decision.
import {
  Badge,
  Button,
  Card,
  HStack,
  InfoTip,
  StatusDot,
  Switch,
  Tab,
  TabList,
  Table,
  Text,
  Toolbar,
  VStack,
  proportional,
} from '@clew/ui';
import { PageFrame } from '../frame';
import { SectionsPanel } from '../admin';
import { Shell } from '../proto';

const nothing = () => {};

interface Row {
  id: string;
  title: string;
  name: string;
  kind: 'Läsning' | 'Åtgärd';
  roles: string;
  on: boolean;
  /** Offered to the assistant: a read it may make, an action it may fill in. */
  offered: boolean;
  /** An action only: whether the connection says it can be undone, and whether the administrator lets the assistant do it. */
  alone?: { undoable: boolean; on: boolean };
}
const ROWS: Row[] = [
  {
    id: 'a',
    title: 'Mina beställningar',
    name: 'servicedesk.requests',
    kind: 'Läsning',
    roles: 'Alla',
    on: true,
    offered: true,
  },
  {
    id: 'b',
    title: 'Utrustning registrerad på mig',
    name: 'servicedesk.equipment',
    kind: 'Läsning',
    roles: 'Alla',
    on: true,
    offered: true,
  },
  {
    id: 'c',
    title: 'Markera en avisering som läst',
    name: 'servicedesk.notice.read',
    kind: 'Åtgärd',
    roles: 'Alla',
    on: true,
    offered: true,
    alone: { undoable: true, on: true },
  },
  {
    id: 'd',
    title: 'Lägg en bevakning på ett ärende',
    name: 'servicedesk.errand.watch',
    kind: 'Åtgärd',
    roles: 'Alla',
    on: true,
    offered: true,
    alone: { undoable: true, on: false },
  },
  {
    id: 'e',
    title: 'Beställ utrustning',
    name: 'servicedesk.order',
    kind: 'Åtgärd',
    roles: 'Alla',
    on: true,
    offered: true,
    alone: { undoable: false, on: false },
  },
  {
    id: 'f',
    title: 'Godkänn en beställning',
    name: 'servicedesk.order.approve',
    kind: 'Åtgärd',
    roles: 'Chef',
    on: true,
    offered: true,
    alone: { undoable: false, on: false },
  },
];
const TABS = [
  { id: 'oversikt', label: 'Översikt' },
  { id: 'formagor', label: 'Funktioner' },
  { id: 'omraden', label: 'Områden' },
  { id: 'publik', label: 'Vem ser det' },
  { id: 'historik', label: 'Historik' },
];

function Alone({ row }: { row: Row }) {
  if (!row.alone)
    return (
      <Text type="supporting" color="secondary">
        Gäller åtgärder
      </Text>
    );
  if (!row.alone.undoable)
    return (
      <HStack gap={1} vAlign="center">
        <Switch
          size="sm"
          label={`Assistenten utför själv: ${row.title}`}
          isLabelHidden
          value={false}
          isDisabled
          disabledMessage="Systemet har inte sagt att åtgärden går att ångra."
          onChange={nothing}
        />
        <Text type="supporting" color="secondary">
          Kan inte ångras
        </Text>
      </HStack>
    );
  return (
    <Switch
      size="sm"
      label={`Assistenten utför själv: ${row.title}`}
      isLabelHidden
      value={row.alone.on}
      onChange={nothing}
    />
  );
}

export default function AdminAI() {
  return (
    <Shell current={'tools' as never} corner={false} minAi unit="Digitaliseringsavdelningen">
      <PageFrame
        back={{ label: 'Anslutna system', href: '/admin/connectors' }}
        title="IT-servicedesken"
        status={
          <HStack gap={2} vAlign="center">
            <StatusDot variant="success" label="Svarar" />
            <Text type="supporting">Svarar</Text>
          </HStack>
        }
        meta="Beställningar, utrustning och ärenden hos IT. Sex funktioner, alla på."
        actions={<Button variant="secondary" label="Kontrollera anslutningen" />}
        tabs={
          <TabList value="formagor" onChange={nothing} hasDivider>
            {TABS.map(t => (
              <Tab key={t.id} value={t.id} label={t.label} />
            ))}
          </TabList>
        }
        start={<SectionsPanel current="Anslutna system" />}
        scrollTabStop
      >
        <VStack gap={3}>
          <Toolbar
            label="Funktioner"
            size="sm"
            startContent={
              <HStack gap={6} vAlign="center" wrap="wrap">
                <Switch size="sm" label="Erbjud assistenten" value onChange={nothing} />
                <HStack gap={1} vAlign="center">
                  <Switch size="sm" label="Svar får räknas på" value onChange={nothing} />
                  <InfoTip
                    label="Vad det betyder att svar får räknas på"
                    content="När en person frågar får det systemet svarar läggas på räknebordet tillsammans med personens egna filer. Det tas bort inom ett dygn och sparas inte i Clew."
                  />
                </HStack>
              </HStack>
            }
            endContent={<Button variant="secondary" size="sm" label="Stäng av alla åtgärder" />}
          />
          <Card padding={0}>
            <Table<Row>
              aria-label="Funktioner"
              data={ROWS}
              idKey="id"
              density="balanced"
              hasHover
              columns={[
                {
                  key: 'title',
                  header: 'Funktion',
                  width: proportional(1.5, { minWidth: 240 }),
                  renderCell: r => (
                    <VStack gap={0}>
                      <Text>{r.title}</Text>
                      <Text type="code" color="secondary">
                        {r.name}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'kind',
                  header: 'Typ',
                  renderCell: r => (
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight={r.kind === 'Åtgärd' ? 'semibold' : undefined}>{r.kind}</Text>
                      {r.alone?.undoable && <Badge variant="neutral" label="Kan ångras" />}
                    </HStack>
                  ),
                },
                {
                  key: 'roles',
                  header: 'Roller enligt systemet',
                  renderCell: r => <Text type="supporting">{r.roles}</Text>,
                },
                {
                  key: 'on',
                  header: 'På',
                  renderCell: r => (
                    <Switch size="sm" label={`${r.title} på`} isLabelHidden value={r.on} onChange={nothing} />
                  ),
                },
                {
                  key: 'tool',
                  header: 'Assistenten läser eller fyller i',
                  renderCell: r => (
                    <Switch
                      size="sm"
                      label={`${r.title} till assistenten`}
                      isLabelHidden
                      value={r.offered}
                      onChange={nothing}
                    />
                  ),
                },
                {
                  key: 'alone',
                  header: 'Assistenten utför själv',
                  width: proportional(1.2, { minWidth: 190 }),
                  renderCell: r => <Alone row={r} />,
                },
              ]}
            />
          </Card>
          <Text type="supporting" color="secondary">
            Det assistenten utför själv står i personens Aktivitet i Min AI, med Ångra, och i granskningsloggen med
            regeln som tillät det.
          </Text>
        </VStack>
      </PageFrame>
    </Shell>
  );
}
