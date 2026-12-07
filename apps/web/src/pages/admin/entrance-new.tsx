import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectorAudience, SessionUser } from '@clew/contracts';
import {
  ENTRANCE_BODY_MAX,
  ENTRANCE_NAME_MAX,
  ENTRANCE_SLUG_MAX,
  type EntranceCreateInputType,
  type EntranceDocument,
} from '@clew/contracts/entrances';
import {
  Button,
  CompletionFeedback,
  EmptyState,
  FileInput,
  FormLayout,
  Heading,
  HStack,
  Text,
  TextInput,
  READING_COLUMN,
  VStack,
  useToast,
} from '@clew/ui';
import { api, ApiError } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { usePageTitle } from '../../page-title';
import { useHeldCapabilities } from '../../capabilities';
import { DOT } from '../../dot';
import { AdminShell } from './shell';
import { AudienceEditor } from './audience';
import { ENTRANCES_PATH, entranceHref } from './entrance-address';
import { slugOf } from './entrance-draft';
import { NOBODY, refusalField, sameEditors, slugProblem, type NewEntranceField } from './entrance-making';
import { EditorsFields } from './entrance-editors';
import { forgetSaving } from './entrance-save';

/** The file field's label: what its trigger, the control that takes the focus, is named by. */
const FILE_LABEL = 'Från en exporterad fil';
const WAITING_FOR_FILE = 'Filen läses in. Skapa ingången när den är läst.';
/** Board 7's words for who reads the entrance and who keeps it; the fields are the app's audience fields. */
const READERS_WORDS = {
  all: 'Alla kan öppna ingången när den är publicerad.',
  selected: 'Välj roller, enheter eller grupper. Andra ser ingångens namn under Ingångar men kan inte öppna den.',
};
const EDITORS_WORDS = {
  label: 'Redaktörer',
  selected: 'En enhet, en grupp eller en roll. De fyller ingången, skriver dess sidor och publicerar.',
};
/** Gives the focus to the file field, whose trigger is named by its label (Astryx's `FileInput` takes no ref). */
function focusFile() {
  document.querySelector<HTMLElement>(`button[aria-label^="${FILE_LABEL}"]`)?.focus();
}

/**
 * Making an entrance (D165; the canvas's board 7), for whoever holds `admin.entrances`: a page of its own at
 * `/admin/entrances/new`, which "Ny ingång" leads to. It asks what the entrance is called and its address (offered from
 * the name until the administrator writes one of their own, and fixed once it is made), who reads it (the audience
 * fields of Anslutna system), who keeps it (optional: nobody chosen is an administrator alone), and optionally an
 * entrance exported from here or from another installation, read in the browser, whose name and readers are offered
 * until the administrator writes their own. "Skapa och börja redigera" makes it in one request (`POST
 * /api/admin/entrances` with `audience` and `editors`; without a file the server gives it one view named as the
 * entrance) and leads to its workspace in place of this page, so Back from there is the list. What the browser can say
 * before sending is said at its field and the focus goes there; a refusal of the server is said at the field it
 * concerns, or under the buttons. "Avbryt" leads back to Ingångar and makes nothing.
 */
export function AdminEntranceNewPage({ user }: { user: SessionUser }) {
  usePageTitle('Ny ingång');
  const may = useHeldCapabilities().includes('admin.entrances');
  const back = { label: 'Ingångar', href: ENTRANCES_PATH };
  if (!may)
    return (
      <AdminShell user={user} section="ingangar" title={null} thing={{ back }}>
        <EmptyState
          headingLevel={1}
          title="Du kan inte skapa en ingång"
          description="En ingång skapas av den som har behörigheten Administrera ingångar, som också väljer ingångens redaktörer."
          actions={<Button label="Till Ingångar" href={ENTRANCES_PATH} />}
        />
      </AdminShell>
    );
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title="Ny ingång"
      thing={{ back, meta: 'Ingången skapas som ett utkast. Ingen läser den förrän den är publicerad.' }}
    >
      <NewEntranceForm />
    </AdminShell>
  );
}

function NewEntranceForm() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const units = useQuery(adminQueries.units);
  const groups = useQuery(adminQueries.groups);
  const nameField = useRef<HTMLInputElement>(null);
  const slugField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  // The address follows the name until the administrator writes one of their own.
  const own = useRef(false);
  const [audience, setAudience] = useState<ConnectorAudience>({ mode: 'all' });
  // Who reads it follows a file taken in until the administrator chooses themselves.
  const audienceChosen = useRef(false);
  const [editors, setEditors] = useState<ConnectorAudience>(NOBODY);
  // The name the chosen file offered, while the person has not written their own: it goes with the file.
  const offered = useRef<string | null>(null);
  const [pressed, setPressed] = useState(false);
  // An exported entrance taken in: the file chosen, its document as read, and why it could not be read.
  const [file, setFile] = useState<File | null>(null);
  const [imported, setImported] = useState<EntranceDocument | null>(null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  // Said at the file when the button is pressed while the file is still being read.
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  // The server's refusal, at the field it concerns or (`field` null) under the buttons.
  const [refusal, setRefusal] = useState<{ field: NewEntranceField | null; message: string } | null>(null);
  // A mutation, so the change stream's notice for the write waits for its answer (`changeNotices`), as for every write.
  const create = useMutation({ mutationFn: (input: EntranceCreateInputType) => api.admin.createEntrance(input) });
  const refusedAt = (field: NewEntranceField) => (refusal?.field === field ? refusal.message : undefined);
  /**
   * A file chosen, or the file taken away. Whatever was taken in from a file before goes first, the name it offered
   * with it, so the button never makes an empty entrance named after a file no longer chosen. A file too large is the
   * page's to say (no `maxSize` on the field, which would take the file away and say it only in its own line).
   */
  const choose = async (chosen: File | File[] | null) => {
    const one = Array.isArray(chosen) ? (chosen[0] ?? null) : chosen;
    setFile(one);
    setImported(null);
    setUnreadable(null);
    setRefusal(null);
    const before = offered.current;
    const fromFile = before !== null && name === before;
    const free = fromFile || !name.trim();
    if (fromFile) {
      setName('');
      if (!own.current) setSlug('');
    }
    offered.current = null;
    if (!audienceChosen.current) setAudience({ mode: 'all' });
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
      // The name, the address and who reads it are offered from the file until the person writes their own.
      if (free) {
        const named = taken.name.slice(0, ENTRANCE_NAME_MAX);
        offered.current = named;
        setName(named);
        if (!own.current) setSlug(slugOf(named));
      }
      if (!audienceChosen.current && taken.audience) setAudience(taken.audience);
    } catch {
      setUnreadable('Filen går inte att läsa som en exporterad ingång. Välj en fil som Exportera har gett.');
    } finally {
      setReading(false);
      setWaitingFor(null);
    }
  };
  const views = imported?.views?.length ?? 0;
  const pages = imported?.pages?.length ?? 0;
  const fileProblem = unreadable ?? (reading ? waitingFor : null) ?? refusedAt('file');
  const fileStatus = fileProblem
    ? { type: 'error' as const, message: fileProblem }
    : imported
      ? {
          type: 'success' as const,
          message: `${views === 1 ? '1 vy' : `${views} vyer`} och ${pages === 1 ? '1 sida' : `${pages} sidor`} tas in.`,
        }
      : undefined;
  const nameProblem = (pressed && !name.trim() ? 'Ge ingången ett namn.' : undefined) ?? refusedAt('name');
  const addressProblem = (pressed ? slugProblem(slug) : null) ?? refusedAt('slug');
  const submit = () => {
    setPressed(true);
    setRefusal(null);
    // What the browser can say is said at its field, and the focus goes to the first of them.
    if (!name.trim()) return nameField.current?.focus();
    if (slugProblem(slug)) return slugField.current?.focus();
    // A file chosen that cannot be taken in stops the button: it never makes an empty entrance in the file's place.
    // Why is said at the file, which takes the focus: its own problem, or that it is still being read.
    if (reading || unreadable || (file && !imported)) {
      if (reading) setWaitingFor(WAITING_FOR_FILE);
      return focusFile();
    }
    if (create.isPending) return;
    const input: EntranceCreateInputType = {
      slug,
      name: name.trim(),
      audience,
      // Nobody chosen is left out: then only an administrator changes it, as the server makes it.
      ...(sameEditors(editors, NOBODY) ? {} : { editors }),
      ...(imported ? { document: imported } : {}),
    };
    create.mutate(input, {
      onSuccess: made => {
        void client.invalidateQueries({ queryKey: keys.admin.entrances });
        // A new entrance at an address another had in this session starts from its own draft alone.
        forgetSaving(client, made.slug);
        client.setQueryData(keys.admin.entrance(made.slug), made);
        toast({
          body: (
            <CompletionFeedback>
              {imported
                ? `Ingången ${made.draft.name} är skapad från filen.`
                : `Ingången ${made.draft.name} är skapad.`}
            </CompletionFeedback>
          ),
          uniqueID: 'entrance:' + made.slug,
        });
        // In place of this page, so Back from the new entrance returns to the list and not to a form already sent.
        navigate(entranceHref(made.slug), { replace: true });
      },
      onError: error => {
        const message = errorMessage(error, 'Ingången kunde inte skapas. Försök igen.');
        const field = error instanceof ApiError && error.status === 400 ? refusalField(message, !!imported) : null;
        setRefusal({ field, message });
        if (field === 'name') nameField.current?.focus();
        if (field === 'slug') slugField.current?.focus();
      },
    });
  };
  return (
    <VStack gap={8} maxWidth={READING_COLUMN}>
      <VStack as="section" gap={4}>
        <Heading level={2}>{`1${DOT}Vad den heter`}</Heading>
        <FormLayout>
          <TextInput
            ref={nameField}
            label="Namn"
            description="Ingångens rubrik."
            value={name}
            onChange={value => {
              const next = value.slice(0, ENTRANCE_NAME_MAX);
              setName(next);
              if (refusal?.field === 'name') setRefusal(null);
              if (!own.current) setSlug(slugOf(next));
            }}
            isRequired
            autoComplete="off"
            status={nameProblem ? { type: 'error', message: nameProblem } : undefined}
          />
          <TextInput
            ref={slugField}
            label="Adress"
            description={`Sidan nås på /entrances/${slug || '…'}. Adressen går inte att ändra senare.`}
            value={slug}
            onChange={value => {
              own.current = true;
              if (refusal?.field === 'slug') setRefusal(null);
              setSlug(value.slice(0, ENTRANCE_SLUG_MAX));
            }}
            isRequired
            autoComplete="off"
            autoCapitalize="none"
            hasAutoCorrect={false}
            hasSpellCheck={false}
            status={addressProblem ? { type: 'error', message: addressProblem } : undefined}
          />
        </FormLayout>
      </VStack>
      <VStack as="section" gap={4}>
        <Heading level={2}>{`2${DOT}Vem den är för`}</Heading>
        <AudienceEditor
          of="entrance"
          value={audience}
          onChange={next => {
            audienceChosen.current = true;
            if (refusal?.field === 'audience') setRefusal(null);
            setAudience(next);
          }}
          units={units}
          groups={groups}
          words={READERS_WORDS}
        />
        {refusedAt('audience') && (
          <Text as="p" role="alert" color="accent">
            {refusedAt('audience')}
          </Text>
        )}
      </VStack>
      <VStack as="section" gap={4}>
        <Heading level={2}>{`3${DOT}Vem som håller den`}</Heading>
        <EditorsFields
          value={editors}
          onChange={next => {
            if (refusal?.field === 'editors') setRefusal(null);
            setEditors(next);
          }}
          units={units}
          groups={groups}
          words={EDITORS_WORDS}
        />
        {refusedAt('editors') && (
          <Text as="p" role="alert" color="accent">
            {refusedAt('editors')}
          </Text>
        )}
        <FormLayout>
          <FileInput
            label={FILE_LABEL}
            description="Valfritt. En ingång som exporterats härifrån eller från en annan installation."
            value={file}
            onChange={chosen => void choose(chosen)}
            accept=".json,application/json"
            placeholder="Välj fil"
            isOptional
            isLoading={reading}
            status={fileStatus}
          />
        </FormLayout>
      </VStack>
      <VStack gap={3}>
        {refusal && refusal.field === null && (
          <Text as="p" role="alert" color="accent">
            {refusal.message}
          </Text>
        )}
        <HStack gap={2} wrap="wrap">
          {/* While a chosen file is read the button says that it waits for it. */}
          <Button
            variant="primary"
            label={reading ? 'Väntar på filen …' : 'Skapa och börja redigera'}
            isLoading={create.isPending || reading}
            onClick={submit}
          />
          <Button variant="ghost" label="Avbryt" href={ENTRANCES_PATH} />
        </HStack>
      </VStack>
    </VStack>
  );
}
