import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ModelSummary, ProviderSummary, SessionUser } from '@clew/contracts';
import {
  Badge,
  Banner,
  BoardCard,
  Button,
  Card,
  EmptyState,
  HStack,
  Link,
  List,
  ListItem,
  ProviderMark,
  StatusDot,
  Switch,
  Table,
  Text,
  VStack,
  pixel,
  proportional,
  registerTable,
  useMediaQuery,
  useToast,
} from '@clew/ui';
import { api } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { usePageTitle } from '../../page-title';
import { AddModelDialog, AddProviderDialog, PERSONAL_DATA_NOTICE } from './add-model';
import { audienceLabel, modelStatusOf, providerStatusOf } from './labels';
import { AdminShell } from './shell';
import { mobileQuery } from '../../media';
import { DOT } from '../../dot';

/**
 * "Modeller" (D24): every provider with the models under it. A provider is a card as a register's is (D130,
 * `BoardCard`): its mark and its name, which leads to its page, how many models it has and how many of them are on,
 * "Lägg till modell" at the end of that line, its health and its address under it, and its models as the register's
 * table (List rows on a phone) with the audience, the default, the tools switch's state and an on/off switch. Astryx
 * has no grouped table, so the grouping is one card per provider. Above the list, what a model reads and who answers
 * for it (D122 item 1), as the add dialogs say it too.
 */
interface Row extends Record<string, unknown> {
  id: string;
  m: ModelSummary;
}
const EMPTY = { providers: [] as ProviderSummary[], models: [] as ModelSummary[] };
/** "3 modeller, 2 på" after a provider's name: the number is the card's count, these are its words. */
const countWords = (p: ProviderSummary) =>
  `${p.models === 1 ? 'modell' : 'modeller'}${p.enabledModels < p.models ? `, ${p.enabledModels} på` : ''}`;

export function AdminModelsPage({ user }: { user: SessionUser }) {
  const mobile = useMediaQuery(mobileQuery);
  const client = useQueryClient();
  const toast = useToast();
  const list = useQuery(adminQueries.models);
  const [addingProvider, setAddingProvider] = useState(false);
  const [addingModelTo, setAddingModelTo] = useState<ProviderSummary | null>(null);
  usePageTitle('Modeller');
  const data = list.data ?? (list.isError ? EMPTY : null);
  const error = list.isError && list.data === undefined ? errorMessage(list.error, 'Listan kunde inte läsas.') : null;
  // The one mutation on this page: a model on or off, live from the next question, announced through the toast (D33).
  const flip = async (m: ModelSummary, on: boolean) => {
    try {
      await api.admin.updateModel(m.id, { state: on ? 'enabled' : 'disabled' });
      toast({ body: `${m.title} ${on ? 'är på' : 'är avstängd'}.`, uniqueID: 'model:' + m.id });
    } catch (e) {
      toast({ body: errorMessage(e, 'Något gick fel.'), isAutoHide: false, uniqueID: 'model:' + m.id });
    }
    await client.invalidateQueries({ queryKey: keys.admin.all });
  };
  const status = (m: ModelSummary) => {
    const s = modelStatusOf(m);
    return (
      <HStack gap={1} vAlign="center">
        <StatusDot variant={s.tone} label={s.label} aria-hidden />
        <Text>{s.label}</Text>
      </HStack>
    );
  };
  const toggle = (m: ModelSummary) => (
    <Switch
      size="sm"
      label={`${m.title} på`}
      isLabelHidden
      value={m.state === 'enabled'}
      changeAction={on => flip(m, on)}
    />
  );
  // The columns' floors are kept low (656 px in all, read in the browser on 2026-12-10), since the table stands inside
  // the card's inset: it fits beside the administration's panel in a 1024 px window, and scrolls in its own region
  // below that, as the other registers of the administration do.
  const columns = [
    {
      key: 'model',
      header: <Text type="eyebrow">Modell</Text>,
      width: proportional(2, { minWidth: 190 }),
      renderCell: (r: Row) => (
        <VStack gap={0} hAlign="start">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Link href={`/admin/models/${r.m.id}`} color="primary" weight="semibold">
              {r.m.title}
            </Link>
            {r.m.isDefault && <Badge variant="neutral" label="Standard" />}
          </HStack>
          <Text type="code" color="secondary">
            {r.m.model}
          </Text>
          {r.m.description && <Text type="supporting">{r.m.description}</Text>}
        </VStack>
      ),
    },
    {
      key: 'audience',
      header: <Text type="eyebrow">Vem kan välja den</Text>,
      width: proportional(1, { minWidth: 110 }),
      renderCell: (r: Row) => <Text>{audienceLabel(r.m.audience)}</Text>,
    },
    {
      key: 'tools',
      header: <Text type="eyebrow">Verktyg</Text>,
      width: pixel(100),
      renderCell: (r: Row) => <Text>{r.m.tools ? 'Ja' : 'Nej'}</Text>,
    },
    {
      key: 'status',
      header: <Text type="eyebrow">Status</Text>,
      width: pixel(150),
      renderCell: (r: Row) => status(r.m),
    },
    { key: 'on', header: <Text type="eyebrow">På</Text>, width: pixel(64), renderCell: (r: Row) => toggle(r.m) },
  ];
  const providers = data?.providers ?? [];
  const models = data?.models ?? [];
  const fallback = models.find(m => m.isDefault && m.state === 'enabled') ?? models.find(m => m.state === 'enabled');
  return (
    <AdminShell
      user={user}
      section="modeller"
      title="Modeller"
      action={<Button variant="primary" label="Lägg till leverantör" onClick={() => setAddingProvider(true)} />}
      meta={
        <VStack gap={0.5}>
          <Text as="p" type="supporting" color="secondary">
            Modellerna som svarar i frågerutan. Du avgör vilka som är på, vem som kan välja dem och vilken som är
            standard.
          </Text>
          {data && models.length > 0 && (
            <Text type="supporting" color="secondary">
              {fallback
                ? `Den som inte valt själv får ${fallback.title}${fallback.isDefault ? ' (standard)' : ', eftersom ingen modell är standard'}.`
                : 'Ingen modell är på: rutan hittar bara exakta saker.'}
            </Text>
          )}
        </VStack>
      }
      pending={list.isPending}
    >
      {error && (
        <Text as="p" role="alert" color="accent">
          {error}
        </Text>
      )}
      <Banner status="info" {...PERSONAL_DATA_NOTICE} />
      {data === null && (
        <Text type="supporting" role="status">
          Läser modellerna …
        </Text>
      )}
      {data && providers.length === 0 && (
        <Card>
          <EmptyState
            isCompact
            title="Inga modeller ännu"
            description="Lägg till en leverantör, adressen till en tjänst som följer OpenAI:s API, så kan du välja bland dess modeller. Utan modell hittar rutan bara exakta saker."
            actions={<Button label="Lägg till leverantör" onClick={() => setAddingProvider(true)} />}
          />
        </Card>
      )}
      {providers.map(p => {
        const mine = models.filter(m => m.providerId === p.id);
        const s = providerStatusOf(p);
        return (
          <BoardCard
            key={p.id}
            id={`provider-${p.id}`}
            title={p.title}
            href={`/admin/models/providers/${p.id}`}
            headingIcon={<ProviderMark address={p.baseUrl} />}
            count={p.models}
            countLabel={countWords(p)}
            showCountLabel
            action={
              <Button size="sm" variant="secondary" label="Lägg till modell" onClick={() => setAddingModelTo(p)} />
            }
            tools={
              <HStack gap={1} vAlign="center">
                <StatusDot variant={s.tone} label={s.label} aria-hidden />
                <Text type="supporting">
                  {s.label}
                  {DOT}
                  {p.baseUrl}
                </Text>
              </HStack>
            }
            list={mobile && mine.length > 0}
          >
            {mine.length === 0 && <Text type="supporting">Inga modeller under {p.title} ännu.</Text>}
            {mine.length > 0 &&
              (mobile ? (
                <List aria-label={`Modeller hos ${p.title}`} hasDividers>
                  {mine.map(m => (
                    <ListItem
                      key={m.id}
                      href={`/admin/models/${m.id}`}
                      label={
                        <HStack gap={2} vAlign="center">
                          <Text weight="semibold">{m.title}</Text>
                          {m.isDefault && <Badge variant="neutral" label="Standard" />}
                        </HStack>
                      }
                      description={
                        <VStack gap={0} hAlign="start">
                          <Text type="code" color="secondary">
                            {m.model}
                          </Text>
                          <Text type="supporting">
                            {modelStatusOf(m).label}
                            {DOT}
                            {audienceLabel(m.audience)}
                          </Text>
                        </VStack>
                      }
                      endContent={toggle(m)}
                    />
                  ))}
                </List>
              ) : (
                <Table<Row> data={mine.map(m => ({ id: m.id, m }))} idKey="id" columns={columns} {...registerTable} />
              ))}
          </BoardCard>
        );
      })}
      <AddProviderDialog
        isOpen={addingProvider}
        onClose={() => {
          setAddingProvider(false);
          void client.invalidateQueries({ queryKey: keys.admin.all });
        }}
      />
      <AddModelDialog provider={addingModelTo} onClose={() => setAddingModelTo(null)} />
    </AdminShell>
  );
}
