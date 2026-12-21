import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import type { EntranceAdminRow, EntranceNames } from '@clew/contracts/entrances';
import {
  AlertDialog,
  Button,
  Card,
  DropdownMenu,
  EmptyState,
  HStack,
  Icon,
  Link,
  List,
  ListItem,
  PlusIcon,
  Section,
  StatusDot,
  Table,
  Text,
  Timestamp,
  VisuallyHidden,
  VStack,
  pixel,
  proportional,
  useMediaQuery,
} from '@clew/ui';
import { api, ApiError } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { useAdminAction } from '../../mutations';
import { usePageTitle } from '../../page-title';
import { mobileQuery } from '../../media';
import { DOT } from '../../dot';
import { AdminShell } from './shell';
import { ENTRANCES_PATH, entranceHref, exportHref } from './entrance-address';
import { editorsWords, entrancesMeta, readersWords, stateOf } from './entrance-words';
import { EditorsDialog } from './entrance-editors';
import { forgetSaving } from './entrance-save';
import { EDITORS_PARAM, NEW_ENTRANCE_PATH, editorsHref, holdsWords } from './entrance-making';

/** The address the list had for making an entrance before it was a page of its own (`?entrance=new`). */
const MADE_HERE = 'entrance';

/**
 * Administration › Ingångar (D178; the canvas's board 9): one row per entrance the person keeps, every one for whoever
 * holds `admin.entrances`. The name is the link to the workspace where the entrance is edited, with what it holds under
 * it; then who reads it, who keeps it, whether it is published and when it changed. "Hantera" at the row's end holds what only an
 * administrator does with an entrance, "Ändra redaktörer" (a dialog with the editors and whether an administrator
 * publishes, at `?editors=<slug>`) and "Ta bort" (behind a confirmation, which has no address), and "Exportera", the
 * draft as a file, for whoever keeps it. "Ny ingång" (only for `admin.entrances`) leads to the page an entrance is made
 * on. An editor without the capability sees the entrances they keep, and of "Hantera" only what they may use.
 */
interface Row extends Record<string, unknown> {
  id: string;
  e: EntranceAdminRow;
}

export function AdminEntrancesPage({ user }: { user: SessionUser }) {
  usePageTitle('Ingångar');
  const mobile = useMediaQuery(mobileQuery);
  const navigate = useNavigate();
  const client = useQueryClient();
  const [params] = useSearchParams();
  const list = useQuery(adminQueries.entrances);
  // Null until the list is read, and while a failed read has nothing to show: the page then says why and offers to try
  // again, never that the person keeps nothing.
  const rows = list.data?.entrances ?? null;
  const names: EntranceNames = list.data?.names ?? { units: {}, groups: {} };
  // Whoever may make an entrance holds `admin.entrances`: they also change its editors and remove it.
  const manages = !!list.data?.mayCreate;
  const error = list.isError && list.data === undefined ? errorMessage(list.error, 'Listan kunde inte läsas.') : null;
  const title = useRef<HTMLHeadingElement>(null);
  // Each row's "Hantera", which the focus goes back to when its dialog closes.
  const menus = useRef(new Map<string, HTMLButtonElement | null>());
  const editingSlug = params.get(EDITORS_PARAM);
  const editing = manages ? (rows?.find(r => r.slug === editingSlug) ?? null) : null;
  const [removing, setRemoving] = useState<EntranceAdminRow | null>(null);
  const removal = useAdminAction({ invalidate: [keys.admin.entrances] });
  // An address naming an entrance whose editors cannot be changed here (gone, or not the person's to change) loses that
  // part once the list is read, in place of the address before (D83 rule 8).
  const editorsGone = !!editingSlug && rows !== null && !editing;
  useEffect(() => {
    if (editorsGone) navigate(ENTRANCES_PATH, { replace: true });
  }, [editorsGone]);
  // Where the focus goes once a dialog has closed, as Astryx asks: in an effect once it is no longer open, after its
  // own return of the focus. The editors' dialog gives it to its row's "Hantera", also when the address opened it; a
  // removal takes the row and its menu with it, so the list's heading takes it.
  const focusAfter = useRef<(() => void) | null>(null);
  const open = !!editing || !!removing;
  useEffect(() => {
    if (open || !focusAfter.current) return;
    const focus = focusAfter.current;
    focusAfter.current = null;
    focus();
  }, [open]);
  if (params.get(MADE_HERE) === 'new') return <Navigate to={NEW_ENTRANCE_PATH} replace />;
  // Closing replaces the dialog's address, so Back never opens it again (D83 rule 8), and gives the focus to the row's
  // "Hantera", also when the address opened it.
  const closeEditors = () => {
    const slug = editingSlug;
    if (slug) focusAfter.current = () => menus.current.get(slug)?.focus();
    navigate(ENTRANCES_PATH, { replace: true });
  };
  const remove = () =>
    removal.run(async () => {
      const target = removing;
      if (!target) return;
      const removed = () => {
        focusAfter.current = () => title.current?.focus();
        setRemoving(null);
        // The old draft and its held changes must not be drawn over a replacement at this address.
        client.removeQueries({ queryKey: keys.admin.entrance(target.slug) });
        forgetSaving(client, target.slug);
      };
      try {
        await api.admin.removeEntrance(target.slug, target.id);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
          removed();
          await client.invalidateQueries({ queryKey: keys.admin.entrances });
        }
        throw error;
      }
      removed();
      return `${target.name} är borttagen.`;
    });
  const create = (
    <Button
      variant="primary"
      label="Ny ingång"
      icon={<Icon icon={PlusIcon} color="inherit" />}
      href={NEW_ENTRANCE_PATH}
    />
  );
  const state = (e: EntranceAdminRow) => {
    const s = stateOf(e);
    // The dot stands beside its own word, so it is decoration and the state is heard once.
    return (
      <HStack gap={2} vAlign="center">
        <StatusDot variant={s.tone} label={s.label} aria-hidden />
        <Text>{s.label}</Text>
      </HStack>
    );
  };
  const name = (e: EntranceAdminRow) => (
    <Link href={entranceHref(e.slug)} color="primary" weight="semibold">
      {e.name}
    </Link>
  );
  const manage = (e: EntranceAdminRow) => (
    <DropdownMenu
      presentation="adaptive"
      button={{
        label: `Hantera ${e.name}`,
        children: 'Hantera',
        variant: 'ghost',
        size: 'sm',
        ref: (el: HTMLButtonElement | null) => {
          menus.current.set(e.slug, el);
        },
      }}
      items={[
        ...(manages
          ? [{ id: 'editors', label: `Ändra redaktörer för ${e.name}`, onClick: () => navigate(editorsHref(e.slug)) }]
          : []),
        // The draft as a file: the server's answer is a download, so the page stays where it is.
        { id: 'export', label: 'Exportera', href: exportHref(e.slug) },
        ...(manages
          ? [{ id: 'remove', label: 'Ta bort', variant: 'destructive' as const, onClick: () => setRemoving(e) }]
          : []),
      ]}
    />
  );
  const columns = [
    {
      key: 'name',
      header: 'Ingång',
      width: proportional(3, { minWidth: 200 }),
      renderCell: (r: Row) => (
        <VStack gap={0}>
          {name(r.e)}
          <Text type="supporting" color="secondary">
            {holdsWords(r.e)}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'readers',
      header: 'Läsare',
      width: proportional(2, { minWidth: 140 }),
      renderCell: (r: Row) => <Text>{readersWords(r.e.audience, names)}</Text>,
    },
    {
      key: 'editors',
      header: 'Redaktörer',
      width: proportional(2, { minWidth: 140 }),
      renderCell: (r: Row) => <Text>{editorsWords(r.e.editors, names)}</Text>,
    },
    { key: 'state', header: 'Läge', width: pixel(180), renderCell: (r: Row) => state(r.e) },
    {
      key: 'changed',
      header: 'Ändrad',
      width: pixel(110),
      renderCell: (r: Row) => (
        <Text>
          <Timestamp value={r.e.updatedAt} format="auto" />
        </Text>
      ),
    },
    {
      key: 'manage',
      header: <VisuallyHidden>Åtgärder</VisuallyHidden>,
      width: pixel(130),
      renderCell: (r: Row) => manage(r.e),
    },
  ];
  const failure = error ?? removal.error;
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title="Ingångar"
      titleRef={title}
      meta={rows === null || rows.length === 0 ? undefined : entrancesMeta(rows)}
      action={manages ? create : undefined}
      pending={list.isPending}
    >
      {failure && (
        <VStack gap={2}>
          {/* The alert says what happened and what to do, and the button does it, as on Anslutna system's pages. */}
          <Text as="p" role="alert" color="accent">
            {failure}
          </Text>
          {error && (
            <HStack>
              <Button
                size="sm"
                variant="secondary"
                label="Försök igen"
                isLoading={list.isFetching}
                onClick={() => void list.refetch()}
              />
            </HStack>
          )}
        </VStack>
      )}
      {rows !== null && (
        <Card padding={0}>
          {rows.length === 0 ? (
            <Section variant="transparent" padding={6}>
              {manages ? (
                <EmptyState
                  isCompact
                  headingLevel={2}
                  title="Inga ingångar ännu"
                  description="En ingång är en sida för en yrkesgrupp, med det den behöver från de anslutna systemen."
                  actions={create}
                />
              ) : (
                <EmptyState
                  isCompact
                  headingLevel={2}
                  title="Du är inte redaktör för någon ingång"
                  description="En ingång skapas av den som har behörigheten Administrera ingångar, som också väljer ingångens redaktörer."
                />
              )}
            </Section>
          ) : mobile ? (
            <List aria-label="Ingångar" hasDividers>
              {rows.map(e => (
                <ListItem
                  key={e.id}
                  label={name(e)}
                  description={
                    <VStack gap={0}>
                      <Text type="supporting">{holdsWords(e)}</Text>
                      <Text type="supporting">{`Läsare: ${readersWords(e.audience, names)}`}</Text>
                      <Text type="supporting">
                        {stateOf(e).label}
                        {DOT}
                        {`Redaktörer: ${editorsWords(e.editors, names)}`}
                      </Text>
                    </VStack>
                  }
                  endContent={manage(e)}
                />
              ))}
            </List>
          ) : (
            <Table<Row>
              aria-label="Ingångar"
              data={rows.map(e => ({ id: e.id, e }))}
              idKey="id"
              columns={columns}
              density="balanced"
              hasHover
            />
          )}
        </Card>
      )}
      {manages && <EditorsDialog entrance={editing} onClose={closeEditors} />}
      {manages && (
        <AlertDialog
          isOpen={!!removing}
          onOpenChange={open => {
            if (!open) setRemoving(null);
          }}
          title={removing ? `Ta bort ${removing.name}` : 'Ta bort ingången'}
          description={
            removing
              ? `Ingången tas bort, både utkastet och det som är publicerat. Den som öppnar /entrances/${removing.slug} får samma svar som för en adress som inte finns.`
              : ''
          }
          actionLabel="Ta bort"
          cancelLabel="Avbryt"
          isActionLoading={removal.busy}
          onAction={() => void remove()}
        />
      )}
    </AdminShell>
  );
}
