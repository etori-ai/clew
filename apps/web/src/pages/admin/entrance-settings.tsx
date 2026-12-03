import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectorAudience } from '@clew/contracts';
import {
  ENTRANCE_LINE_MAX,
  ENTRANCE_NAME_MAX,
  ENTRANCE_VIEW_NAME_MAX,
  ENTRANCE_VIEWS_MAX,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceNames,
  type EntranceView,
} from '@clew/contracts/entrances';
import {
  AlertDialog,
  BoardCard,
  Button,
  CompletionFeedback,
  Dialog,
  DialogHeader,
  FormLayout,
  HStack,
  Icon,
  IconButton,
  Link,
  List,
  ListItem,
  PlusIcon,
  Switch,
  Text,
  TextInput,
  TrashIcon,
  VStack,
  createReorderable,
  useAnnounce,
  useToast,
} from '@clew/ui';
import { api } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { useAdminAction } from '../../mutations';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { AudienceEditor } from './audience';
import { EDITORS_OPEN, EDITORS_PARAM, NEW, VIEW_PARAM, settingsHref } from './entrance-address';
import {
  addView,
  browserBytes,
  changeView,
  keysOf,
  mayAddView,
  moveView,
  newKey,
  removeView,
  viewOf,
  withDetails,
} from './entrance-draft';
import { STOPPED, type EntranceDraft } from './entrance-save';
import { PART_WORD, audienceParts, opensFirstWords, viewHoldsWords, withoutPart } from './entrance-words';
import { useFocusLater, useSaidWhenSaved } from './entrance-parts';

/**
 * Inställningar, an entrance's second tab (D165, board 16): the entrance itself (its name, the line under it, its
 * address, fixed since it was made, and who may read it), its views in order with whom each opens first for (added,
 * renamed, moved by its handle and removed), and, for whoever holds `admin.entrances`, its editors and whether
 * publishing is kept to an administrator (slice 1f). The assistant with the entrance's knowledge and where the entrance
 * is reached from are later steps and not drawn. Audiences are chosen with the editor Anslutna system has.
 */
const NEW_VIEW_ID = 'entrance-new-view';
const ADD_EDITORS_ID = 'entrance-add-editors';
const viewElementId = (key: string) => `entrance-view-${key}`;
const editorElementId = (kind: string, id: string) => `entrance-editor-${kind}-${id}`;
const sameAudience = (a: ConnectorAudience, b: ConnectorAudience) => JSON.stringify(a) === JSON.stringify(b);

export function EntranceSettings({
  slug,
  draft,
  view,
  doc,
}: {
  slug: string;
  draft: EntranceDraft;
  view: EntranceAdminView;
  doc: EntranceDocument;
}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const units = useQuery(adminQueries.units);
  const groups = useQuery(adminQueries.groups);
  const focusLater = useFocusLater();
  const said = useSaidWhenSaved(slug);
  const announce = useAnnounce();
  const [removing, setRemoving] = useState<EntranceView | null>(null);
  const { change } = draft;
  // While a conflict stops the page, what changes the draft is disabled the way Astryx disables, and says why.
  const stopped = !!draft.conflict;
  const why = stopped ? STOPPED : undefined;
  // The server names the units and groups the saved audiences hold; one chosen since is named from the editor's lists.
  const names: EntranceNames = useMemo(
    () => ({
      units: { ...Object.fromEntries((units.data?.units ?? []).map(u => [u.id, u.label])), ...view.names.units },
      groups: { ...Object.fromEntries((groups.data?.groups ?? []).map(g => [g.id, g.label])), ...view.names.groups },
    }),
    [units.data, groups.data, view.names],
  );
  const reorderable = useMemo(
    () =>
      createReorderable({
        onReorder: ({ key, to }) => {
          if (!change(d => moveView(d, String(key), to))) announce(STOPPED, 'assertive');
        },
        isReorderable: () => !stopped,
      }),
    [change, stopped, announce],
  );
  // Closing replaces the dialog's address, so Back never opens it again (D83 rule 8).
  const close = () => navigate(settingsHref(slug), { replace: true });
  const viewParam = params.get(VIEW_PARAM);
  const editingView = viewParam && viewParam !== NEW ? viewOf(doc, viewParam) : undefined;
  const addingView = viewParam === NEW;
  const editorsOpen = view.mayManage && params.get(EDITORS_PARAM) === EDITORS_OPEN;
  // An address that names a view the draft no longer has loses that part, in place of the address before (D83 rule 8).
  const viewGone = !!viewParam && viewParam !== NEW && !editingView;
  useEffect(() => {
    if (!viewGone) return;
    setParams(
      current => {
        const next = new URLSearchParams(current);
        next.delete(VIEW_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [viewGone, setParams]);
  const dropView = (target: EntranceView) => {
    const index = doc.views.findIndex(v => v.key === target.key);
    const next = doc.views[index + 1] ?? doc.views[index - 1];
    const answer = change(d => removeView(d, target.key));
    if (!answer) return announce(STOPPED, 'assertive');
    focusLater(next ? viewElementId(next.key) : NEW_VIEW_ID);
    said(`Vyn ${target.name} är borttagen ur utkastet.`, answer);
  };
  return (
    <>
      <DetailsCard slug={slug} draft={draft} doc={doc} units={units} groups={groups} />
      <BoardCard
        id="entrance-views"
        title="Vyer"
        list={doc.views.length > 0}
        action={
          <Button
            id={NEW_VIEW_ID}
            size="sm"
            variant="secondary"
            label="Ny vy"
            icon={<Icon icon={PlusIcon} size="sm" />}
            href={settingsHref(slug, { view: NEW })}
            isDisabled={stopped}
            tooltip={why}
          />
        }
      >
        {doc.views.length ? (
          <List hasDividers aria-label="Vyer" reorderable={reorderable}>
            {doc.views.map(v => (
              <ListItem
                key={v.key}
                itemKey={v.key}
                aria-label={v.name}
                label={
                  <Link
                    id={viewElementId(v.key)}
                    href={settingsHref(slug, { view: v.key })}
                    color="primary"
                    weight="semibold"
                  >
                    {v.name}
                  </Link>
                }
                description={<Text type="supporting">{`${opensFirstWords(v, names)} ${viewHoldsWords(v)}.`}</Text>}
                endContent={
                  <IconButton
                    variant="ghost"
                    size="sm"
                    label={`Ta bort ${v.name}`}
                    tooltip={why ?? 'Ta bort'}
                    icon={<Icon icon={TrashIcon} size="sm" />}
                    isDisabled={stopped}
                    // A view that holds sections is asked for first: what is in it goes with it.
                    onClick={() => (v.sections.length ? setRemoving(v) : dropView(v))}
                  />
                }
              />
            ))}
          </List>
        ) : (
          <Text type="supporting" color="secondary">
            Ingången har ingen vy ännu. Den behöver minst en för att kunna publiceras.
          </Text>
        )}
      </BoardCard>
      {view.mayManage && <EditorsCard slug={slug} view={view} names={names} />}
      <ViewDialog
        isOpen={addingView || !!editingView}
        target={editingView ?? null}
        isFull={addingView && !mayAddView(doc)}
        units={units}
        groups={groups}
        onClose={close}
        onSave={fields => {
          if (editingView) {
            if (!change(d => changeView(d, editingView.key, fields))) return false;
          } else {
            const key = newKey('view', keysOf(doc), browserBytes);
            const answer = change(d => addView(d, { key, ...fields }));
            if (!answer) return false;
            said(`Vyn ${fields.name.trim()} är tillagd.`, answer);
          }
          close();
          return true;
        }}
      />
      {view.mayManage && (
        <EditorsDialog slug={slug} isOpen={editorsOpen} view={view} units={units} groups={groups} onClose={close} />
      )}
      <AlertDialog
        isOpen={!!removing}
        onOpenChange={open => {
          if (!open) setRemoving(null);
        }}
        title={removing ? `Ta bort ${removing.name}` : 'Ta bort vyn'}
        description={
          removing
            ? removing.sections.length === 1
              ? 'Vyn tas bort ur utkastet med sitt avsnitt och allt i det.'
              : `Vyn tas bort ur utkastet med sina ${removing.sections.length} avsnitt och allt i dem.`
            : ''
        }
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removing) dropView(removing);
          setRemoving(null);
        }}
      />
    </>
  );
}

type Reads = Pick<Parameters<typeof AudienceEditor>[0], 'units' | 'groups'>;

/**
 * "Ingången": its name, the line under it, its address and who may read it, saved together with "Spara". The fields
 * follow the draft until the editor changes one, and then hold what they wrote until it is saved or taken back.
 */
function DetailsCard({
  slug,
  draft,
  doc,
  units,
  groups,
}: { slug: string; draft: EntranceDraft; doc: EntranceDocument } & Reads) {
  const toast = useToast();
  const [form, setForm] = useState<{ name: string; line: string; audience: ConnectorAudience } | null>(null);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const values = form ?? { name: doc.name, line: doc.line ?? '', audience: doc.audience };
  const edit = (patch: Partial<typeof values>) => setForm({ ...values, ...patch });
  const unchanged =
    values.name === doc.name && values.line === (doc.line ?? '') && sameAudience(values.audience, doc.audience);
  // While a conflict stops the page the form keeps what was written, and Spara says why it waits.
  const stopped = !!draft.conflict;
  const problem = pressed && !values.name.trim() ? 'Ge ingången ett namn.' : undefined;
  const submit = async () => {
    setPressed(true);
    if (!values.name.trim() || unchanged) return;
    setBusy(true);
    const saved = await draft.save(d => withDetails(d, values));
    setBusy(false);
    if (!saved) return;
    setForm(null);
    setPressed(false);
    toast({
      body: <CompletionFeedback>Ingången är sparad i utkastet.</CompletionFeedback>,
      uniqueID: 'entrance:' + slug,
    });
  };
  return (
    <BoardCard id="entrance-details" title="Ingången">
      <VStack gap={4}>
        <FormLayout>
          <TextInput
            label="Namn"
            value={values.name}
            onChange={value => edit({ name: value.slice(0, ENTRANCE_NAME_MAX) })}
            isRequired
            autoComplete="off"
            status={problem ? { type: 'error', message: problem } : undefined}
          />
          <TextInput
            label="Beskrivning"
            description="Raden under ingångens namn."
            value={values.line}
            onChange={value => edit({ line: value.slice(0, ENTRANCE_LINE_MAX) })}
            isOptional
            autoComplete="off"
          />
          <TextInput
            label="Adress"
            description="Efter /entrances/. Adressen bestämdes när ingången skapades och går inte att ändra."
            value={slug}
            isReadOnly
          />
        </FormLayout>
        <AudienceEditor
          of="entrance"
          value={values.audience}
          onChange={audience => edit({ audience })}
          units={units}
          groups={groups}
        />
        <HStack gap={2} wrap="wrap">
          <Button
            variant="primary"
            label="Spara"
            isLoading={busy}
            isDisabled={unchanged || stopped}
            tooltip={stopped ? STOPPED : unchanged ? 'Ändra något först.' : undefined}
            onClick={() => void submit()}
          />
          <Button
            variant="ghost"
            label="Ångra ändringar"
            isDisabled={unchanged}
            onClick={() => {
              setForm(null);
              setPressed(false);
            }}
          />
        </HStack>
      </VStack>
    </BoardCard>
  );
}

/** A view's name and whom it opens first for, for a new view or one that is there. */
function ViewDialog({
  isOpen,
  target,
  isFull,
  units,
  groups,
  onSave,
  onClose,
}: {
  isOpen: boolean;
  target: EntranceView | null;
  isFull: boolean;
  onSave: (fields: { name: string; opensFirstFor: ConnectorAudience }) => boolean;
  onClose: () => void;
} & Reads) {
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<ConnectorAudience>({ mode: 'all' });
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setName(target?.name ?? '');
    setAudience(target?.opensFirstFor ?? { mode: 'all' });
    setPressed(false);
    setRefused(false);
  }, [isOpen, target?.key]);
  const problem = pressed && !name.trim() ? 'Ge vyn ett namn.' : undefined;
  const full = isFull ? `En ingång har högst ${ENTRANCE_VIEWS_MAX} vyer.` : null;
  const submit = () => {
    setPressed(true);
    if (!name.trim() || full) return;
    // Refused where it is made: the dialog stays, with what was written and why.
    setRefused(!onSave({ name, opensFirstFor: audience }));
  };
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title={target ? 'Ändra vyn' : 'Ny vy'}
            subtitle="En vy är det en yrkesgrupp ser först. Alla som får läsa ingången kan välja de andra vyerna."
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused ? STOPPED : full}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label={target ? 'Spara' : 'Lägg till'} onClick={submit} />}
      >
        <VStack gap={4}>
          <FormLayout>
            <TextInput
              label="Namn"
              description="Vyns namn, till exempel Kommunikatör. Läsaren ser vyn som visas först för hen."
              value={name}
              onChange={value => setName(value.slice(0, ENTRANCE_VIEW_NAME_MAX))}
              isRequired
              autoComplete="off"
              status={problem ? { type: 'error', message: problem } : undefined}
            />
          </FormLayout>
          <AudienceEditor of="view" value={audience} onChange={setAudience} units={units} groups={groups} />
        </VStack>
      </DialogFrame>
    </Dialog>
  );
}

/**
 * "Redaktörer" (D165 item 6, slice 1f), for whoever holds `admin.entrances`: the roles, units and groups that keep the
 * entrance, each removed by its own button, "Lägg till" for the editor that chooses them, and whether publishing is
 * kept to an administrator, applied at once.
 */
function EditorsCard({ slug, view, names }: { slug: string; view: EntranceAdminView; names: EntranceNames }) {
  const client = useQueryClient();
  const focusLater = useFocusLater();
  const action = useAdminAction({ invalidate: [keys.admin.entranceList], toastId: 'entrance:' + slug });
  const parts = audienceParts(view.editors, names);
  const may = view.publishKept ? 'Får ändra utkastet. En administratör publicerar.' : 'Får ändra och publicera.';
  const put = (editors: ConnectorAudience, publishKept: boolean, done: string) =>
    action.run(async () => {
      const answer = await api.admin.entranceEditors(slug, { editors, publishKept });
      client.setQueryData(keys.admin.entrance(slug), answer);
      return done;
    });
  const all = view.editors.mode === 'all';
  return (
    <BoardCard
      id="entrance-editors"
      title="Redaktörer"
      list={all || parts.length > 0}
      action={
        <Button
          id={ADD_EDITORS_ID}
          size="sm"
          variant="secondary"
          label="Lägg till"
          icon={<Icon icon={PlusIcon} size="sm" />}
          href={settingsHref(slug, { editors: true })}
        />
      }
      // Under the heading, on its line: it is about every editor, so it stands over the list.
      tools={
        <VStack gap={3}>
          <Switch
            label="Bara en administratör publicerar"
            description="Redaktörerna ändrar utkastet, och den som har behörigheten Administrera ingångar publicerar det."
            value={view.publishKept}
            isDisabled={action.busy}
            changeAction={on =>
              put(
                view.editors,
                on,
                on ? 'Bara en administratör publicerar ingången.' : 'Redaktörerna publicerar ingången själva.',
              )
            }
          />
          {action.error && (
            <Text as="p" role="alert" color="accent">
              {action.error}
            </Text>
          )}
        </VStack>
      }
    >
      <>
        {all || parts.length ? (
          <List hasDividers aria-label="Redaktörer">
            {all ? (
              <ListItem
                label="Alla som är inloggade"
                description={<Text type="supporting">{may}</Text>}
                endContent={
                  <Button
                    size="sm"
                    variant="ghost"
                    label="Ta bort"
                    aria-label="Ta bort Alla som är inloggade"
                    isDisabled={action.busy}
                    onClick={() => {
                      focusLater(ADD_EDITORS_ID);
                      void put(
                        { mode: 'selected', roles: [], units: [], groups: [] },
                        view.publishKept,
                        'Redaktörerna är sparade.',
                      );
                    }}
                  />
                }
              />
            ) : (
              parts.map((part, index) => {
                const next = parts[index + 1] ?? parts[index - 1];
                return (
                  <ListItem
                    key={`${part.kind}:${part.id}`}
                    label={<Text>{part.name}</Text>}
                    description={<Text type="supporting">{`${PART_WORD[part.kind]}. ${may}`}</Text>}
                    endContent={
                      <Button
                        id={editorElementId(part.kind, part.id)}
                        size="sm"
                        variant="ghost"
                        label="Ta bort"
                        aria-label={`Ta bort ${part.name}`}
                        isDisabled={action.busy}
                        onClick={() => {
                          focusLater(next ? editorElementId(next.kind, next.id) : ADD_EDITORS_ID);
                          void put(
                            withoutPart(view.editors, part),
                            view.publishKept,
                            `${part.name} är inte längre redaktör.`,
                          );
                        }}
                      />
                    }
                  />
                );
              })
            )}
          </List>
        ) : (
          <Text type="supporting" color="secondary">
            Inga redaktörer. Bara den som har behörigheten Administrera ingångar ändrar ingången.
          </Text>
        )}
      </>
    </BoardCard>
  );
}

/** "Lägg till" under Redaktörer: the roles, units and groups that keep the entrance, chosen with the audience editor. */
function EditorsDialog({
  slug,
  isOpen,
  view,
  units,
  groups,
  onClose,
}: { slug: string; isOpen: boolean; view: EntranceAdminView; onClose: () => void } & Reads) {
  const client = useQueryClient();
  const [editors, setEditors] = useState<ConnectorAudience>(view.editors);
  const { run, busy, error, reset } = useAdminAction({
    invalidate: [keys.admin.entranceList],
    toastId: 'entrance:' + slug,
  });
  useEffect(() => {
    if (!isOpen) return;
    // Editors are always chosen: an entrance kept by everyone from before opens as nobody chosen yet.
    setEditors(view.editors.mode === 'all' ? { mode: 'selected', roles: [], units: [], groups: [] } : view.editors);
    reset();
  }, [isOpen]);
  const save = () =>
    run(async () => {
      const answer = await api.admin.entranceEditors(slug, { editors, publishKept: view.publishKept });
      client.setQueryData(keys.admin.entrance(slug), answer);
      onClose();
      return 'Redaktörerna är sparade.';
    });
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title="Redaktörer"
            subtitle="Redaktörerna är de som ändrar ingången. De ser bara det de själv får använda när de lägger till något."
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={error}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={
          <Button
            variant="primary"
            label="Spara"
            isLoading={busy}
            isDisabled={sameAudience(editors, view.editors)}
            onClick={() => void save()}
          />
        }
      >
        <AudienceEditor of="editors" value={editors} onChange={setEditors} units={units} groups={groups} />
      </DialogFrame>
    </Dialog>
  );
}
