import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import {
  ENTRANCE_BODY_MAX,
  ENTRANCE_NAME_MAX,
  ENTRANCE_SLUG_MAX,
  type EntranceAdminRow,
  type EntranceDocument,
} from '@clew/contracts/entrances';
import {
  Button,
  Card,
  Dialog,
  DialogHeader,
  EmptyState,
  FileInput,
  FormLayout,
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
  TextInput,
  Timestamp,
  VStack,
  pixel,
  proportional,
  useMediaQuery,
} from '@clew/ui';
import { api } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { useAdminAction } from '../../mutations';
import { usePageTitle } from '../../page-title';
import { mobileQuery } from '../../media';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { DOT } from '../../dot';
import { AdminShell } from './shell';
import { isSlug, slugOf } from './entrance-draft';
import { ENTRANCES_PATH, NEW, NEW_ENTRANCE_PARAM, entranceHref, entrancesHref } from './entrance-address';
import { countsWords, editorsWords, entrancesMeta, stateOf } from './entrance-words';

/**
 * Administration › Ingångar (D165, board 14): one row per entrance the person keeps, every one for whoever holds
 * `admin.entrances`. The name is the link to the entrance; the row says its views, what it holds, who keeps it and
 * whether it is published, and whether its draft has changes not yet published. "Ny ingång" (only for
 * `admin.entrances`) asks for a name and the address name its page is reached at, which is fixed once it is made, and
 * may take in an entrance exported from this installation or another (D165, answer 8): the file is read in the browser
 * and the server holds it to every rule of a draft, saying what it refuses; what it points at that this installation
 * does not have is kept and marked on the entrance's page. The dialog lies over the list at `?entrance=new` (D83 rule
 * 8), opened by the button, a link.
 */
interface Row extends Record<string, unknown> {
  id: string;
  e: EntranceAdminRow;
}

export function AdminEntrancesPage({ user }: { user: SessionUser }) {
  usePageTitle('Ingångar');
  const mobile = useMediaQuery(mobileQuery);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const list = useQuery(adminQueries.entrances);
  // Null until the list is read, and while a failed read has nothing to show: the page then says why and offers to try
  // again, never that the person keeps nothing.
  const rows = list.data?.entrances ?? null;
  const names = list.data?.names ?? { units: {}, groups: {} };
  const mayCreate = !!list.data?.mayCreate;
  const error = list.isError && list.data === undefined ? errorMessage(list.error, 'Listan kunde inte läsas.') : null;
  const creating = mayCreate && params.get(NEW_ENTRANCE_PARAM) === NEW;
  // Closing replaces the dialog's address, so Back never opens the dialog again (D83 rule 8).
  const close = () => navigate(ENTRANCES_PATH, { replace: true });
  const create = (
    <Button
      variant="primary"
      label="Ny ingång"
      icon={<Icon icon={PlusIcon} color="inherit" />}
      href={entrancesHref(true)}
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
  const about = (e: EntranceAdminRow) => (
    <>
      {e.line && (
        <Text type="supporting" color="secondary">
          {e.line}
        </Text>
      )}
      <Text type="supporting" color="secondary">{`/entrances/${e.slug}`}</Text>
    </>
  );
  const views = (e: EntranceAdminRow) => (e.views.length ? e.views.join(', ') : 'Ingen vy ännu');
  const columns = [
    {
      key: 'name',
      header: 'Ingång',
      width: proportional(3, { minWidth: 220 }),
      renderCell: (r: Row) => (
        <VStack gap={0}>
          {name(r.e)}
          {about(r.e)}
        </VStack>
      ),
    },
    {
      key: 'views',
      header: 'Vyer',
      width: proportional(2, { minWidth: 140 }),
      renderCell: (r: Row) => <Text>{views(r.e)}</Text>,
    },
    {
      key: 'holds',
      header: 'Innehåll',
      width: proportional(2, { minWidth: 140 }),
      renderCell: (r: Row) => <Text>{countsWords(r.e.counts)}</Text>,
    },
    {
      key: 'editors',
      header: 'Redaktörer',
      width: proportional(2, { minWidth: 160 }),
      renderCell: (r: Row) => <Text>{editorsWords(r.e.editors, names)}</Text>,
    },
    { key: 'state', header: 'Läge', width: proportional(2, { minWidth: 130 }), renderCell: (r: Row) => state(r.e) },
    {
      key: 'changed',
      header: 'Ändrad',
      width: pixel(120),
      renderCell: (r: Row) => (
        <Text>
          <Timestamp value={r.e.updatedAt} format="auto" />
        </Text>
      ),
    },
  ];
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title="Ingångar"
      meta={rows === null || rows.length === 0 ? undefined : entrancesMeta(rows)}
      action={mayCreate ? create : undefined}
      pending={list.isPending}
    >
      {error && (
        <VStack gap={2}>
          {/* The alert says what happened and what to do, and the button does it, as on Anslutna system's pages. */}
          <Text as="p" role="alert" color="accent">
            {error}
          </Text>
          <HStack>
            <Button
              size="sm"
              variant="secondary"
              label="Försök igen"
              isLoading={list.isFetching}
              onClick={() => void list.refetch()}
            />
          </HStack>
        </VStack>
      )}
      {rows !== null && (
        <Card padding={0}>
          {rows.length === 0 ? (
            <Section variant="transparent" padding={6}>
              {mayCreate ? (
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
                      {e.line && <Text type="supporting">{e.line}</Text>}
                      <Text type="supporting">
                        {stateOf(e).label}
                        {DOT}
                        {views(e)}
                      </Text>
                      <Text type="supporting">
                        {countsWords(e.counts)}
                        {DOT}
                        {editorsWords(e.editors, names)}
                      </Text>
                    </VStack>
                  }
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
      <NewEntranceDialog isOpen={creating} onClose={close} />
    </AdminShell>
  );
}

/** "Ny ingång": its name, and its address name, offered from the name until the editor writes one of their own. */
function NewEntranceDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const own = useRef(false);
  // The name the chosen file offered, while the person has not written their own: it goes with the file.
  const offered = useRef<string | null>(null);
  const [pressed, setPressed] = useState(false);
  // An exported entrance taken in: the file chosen, its document as read, and why it could not be read.
  const [file, setFile] = useState<File | null>(null);
  const [imported, setImported] = useState<EntranceDocument | null>(null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const { run, busy, error, reset } = useAdminAction({ invalidate: [keys.admin.entrances] });
  useEffect(() => {
    if (isOpen) return;
    setName('');
    setSlug('');
    own.current = false;
    offered.current = null;
    setPressed(false);
    setFile(null);
    setImported(null);
    setUnreadable(null);
    reset();
  }, [isOpen, reset]);
  /**
   * A file chosen, or the file taken away. Whatever was taken in from a file before goes first, the name it offered
   * with it, so the button never makes an empty entrance named after a file no longer chosen. A file too large is the
   * dialog's to say (no `maxSize` on the field, which would take the file away and say it only in its own line).
   */
  const choose = async (chosen: File | File[] | null) => {
    const one = Array.isArray(chosen) ? (chosen[0] ?? null) : chosen;
    setFile(one);
    setImported(null);
    setUnreadable(null);
    reset();
    const before = offered.current;
    const fromFile = before !== null && name === before;
    const free = fromFile || !name.trim();
    if (fromFile) {
      setName('');
      if (!own.current) setSlug('');
    }
    offered.current = null;
    if (!one) return;
    if (one.size > ENTRANCE_BODY_MAX) {
      setUnreadable(`Filen är för stor: en exporterad ingång är högst ${ENTRANCE_BODY_MAX / 1_000_000} MB.`);
      return;
    }
    setReading(true);
    try {
      const read: unknown = JSON.parse(await one.text());
      // The browser only reads the file; the server holds the document to every rule of a draft and says what it refuses.
      if (
        !read ||
        typeof read !== 'object' ||
        Array.isArray(read) ||
        typeof (read as { name?: unknown }).name !== 'string'
      )
        throw new Error('not an entrance');
      const taken = read as EntranceDocument;
      setImported(taken);
      // The name and the address are offered from the file until the person writes their own.
      if (free) {
        const named = taken.name.slice(0, ENTRANCE_NAME_MAX);
        offered.current = named;
        setName(named);
        if (!own.current) setSlug(slugOf(named));
      }
    } catch {
      setUnreadable('Filen går inte att läsa som en exporterad ingång. Välj en fil som Exportera har gett.');
    } finally {
      setReading(false);
    }
  };
  const views = imported?.views?.length ?? 0;
  const pages = imported?.pages?.length ?? 0;
  const fileStatus = unreadable
    ? { type: 'error' as const, message: unreadable }
    : imported
      ? {
          type: 'success' as const,
          message: `${views === 1 ? '1 vy' : `${views} vyer`} och ${pages === 1 ? '1 sida' : `${pages} sidor`} tas in.`,
        }
      : undefined;
  const nameProblem = pressed && !name.trim() ? 'Ge ingången ett namn.' : undefined;
  const slugProblem =
    pressed && !isSlug(slug)
      ? 'Små bokstäver a–z, siffror och bindestreck, och inget bindestreck först eller sist.'
      : undefined;
  const submit = () => {
    setPressed(true);
    // A file chosen that cannot be taken in stops the button: it never makes an empty entrance in the file's place.
    if (!name.trim() || !isSlug(slug) || (file && !imported) || unreadable || reading) return;
    void run(async () => {
      const made = await api.admin.createEntrance({
        slug,
        name: name.trim(),
        ...(imported ? { document: imported } : {}),
      });
      // In place of the dialog's address, so Back from the new entrance returns to the list and not to the dialog.
      navigate(entranceHref(made.slug), { replace: true });
      return imported ? `Ingången ${made.draft.name} är skapad från filen.` : `Ingången ${made.draft.name} är skapad.`;
    });
  };
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={520}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title="Ny ingång"
            subtitle={
              imported
                ? 'Ingången skapas som ett utkast ur filen. Det i den som den här installationen inte har visas inte förrän det har bytts ut.'
                : 'Ingången skapas som ett utkast utan vyer. Ingen läser den förrän den är publicerad.'
            }
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={error}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label="Skapa ingången" isLoading={busy} onClick={submit} />}
      >
        <FormLayout>
          <TextInput
            label="Namn"
            description="Ingångens rubrik, till exempel Kommunikation."
            value={name}
            onChange={value => {
              const next = value.slice(0, ENTRANCE_NAME_MAX);
              setName(next);
              if (!own.current) setSlug(slugOf(next));
            }}
            isRequired
            autoComplete="off"
            status={nameProblem ? { type: 'error', message: nameProblem } : undefined}
          />
          <TextInput
            label="Adress"
            description={`Sidan nås på /entrances/${slug || '…'}. Adressen går inte att ändra när ingången är skapad.`}
            value={slug}
            onChange={value => {
              own.current = true;
              setSlug(value.slice(0, ENTRANCE_SLUG_MAX));
            }}
            isRequired
            autoComplete="off"
            autoCapitalize="none"
            hasAutoCorrect={false}
            hasSpellCheck={false}
            status={slugProblem ? { type: 'error', message: slugProblem } : undefined}
          />
          <FileInput
            label="Från en exporterad fil"
            description="En ingång som har exporterats med Exportera, härifrån eller från en annan installation. Namnet och adressen ovan gäller."
            value={file}
            onChange={chosen => void choose(chosen)}
            accept=".json,application/json"
            placeholder="Välj en fil"
            isOptional
            isLoading={reading}
            status={fileStatus}
          />
        </FormLayout>
      </DialogFrame>
    </Dialog>
  );
}
