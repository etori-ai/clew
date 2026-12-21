import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  LOGO_ALT_MAX,
  LOGO_MAX_BYTES,
  LOGO_MEDIA_TYPES,
  SITE_NAME_DEFAULT,
  SITE_NAME_MAX,
  THEME_FILE_MAX_BYTES,
  checkSiteName,
  checkThemeContrast,
  isThemeHex,
  parseThemeFile,
  themeFileOf,
  themeFromAccent,
  type AppearanceAdminView,
  type AppearanceLogoInputType,
  type CompanyAppearanceView,
  type InstallationTheme,
  type LogoMediaType,
  type SessionUser,
  type ThemeProblem,
} from '@clew/contracts';
import {
  Badge,
  Banner,
  Button,
  Card,
  FileInput,
  Grid,
  HStack,
  Heading,
  List,
  ListItem,
  ProgressBar,
  Section,
  Selector,
  SegmentedControl,
  SegmentedControlItem,
  Text,
  TextInput,
  Theme,
  Timestamp,
  Toolbar,
  VStack,
  useAnnounce,
} from '@clew/ui';
import { createClewTheme, createHeaderBandTheme } from '@clew/ui/theme';
import { api, companyAppearancePath } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { useAdminAction } from '../../mutations';
import { usePageTitle } from '../../page-title';
import { refreshBranding } from '../../branding';
import { AsyncContent, ContentSkeleton } from '../../components/shell/loading';
import { AdminShell } from './shell';

/**
 * "Utseende" (D98): the installation's name, its theme and the logo in the header, chosen here and stored in Clew's
 * database. The name is what the installation calls itself in every tab's title, on the sign-in page and in sentences.
 * A theme is a file of colours in the Design Tokens format, or two colours this page makes the same kind of theme from;
 * either is read and checked in the browser with the code the server refuses a file with (`parseThemeFile`), shown in
 * both appearances, and saved only when it holds. A save redraws the whole app at once. Only Astryx: the preview is a
 * nested `Theme`, and the logo is seen where it is used, in the header, since Astryx has no general image component.
 *
 * Where the directory has several companies the page first asks whose look is changed (D169): the whole installation's,
 * or one company's, which has a theme and a logo of its own or takes the installation's. The same two cards serve both
 * through a `Target`; the name is the installation's alone.
 */
/** Whose theme and logo the cards change: how it is saved and what the cards say of it. */
type Target = {
  setTheme: (file: unknown) => Promise<unknown>;
  clearTheme: () => Promise<unknown>;
  setLogo: (input: AppearanceLogoInputType) => Promise<unknown>;
  clearLogo: () => Promise<unknown>;
  themeFile: string;
  /** The company, with what it is drawn with where it has nothing of its own; absent for the installation. */
  company?: { label: string; inherits: AppearanceAdminView };
};
type Own = Pick<AppearanceAdminView, 'theme' | 'logo'>;
const INSTALLATION: Target = {
  setTheme: file => api.admin.setTheme(file),
  clearTheme: () => api.admin.clearTheme(),
  setLogo: input => api.admin.setLogo(input),
  clearLogo: () => api.admin.clearLogo(),
  themeFile: '/api/appearance/theme-file',
};
const companyTarget = (view: CompanyAppearanceView, inherits: AppearanceAdminView): Target => ({
  setTheme: file => api.admin.setCompanyTheme(view.unitId, file),
  clearTheme: () => api.admin.clearCompanyTheme(view.unitId),
  setLogo: input => api.admin.setCompanyLogo(view.unitId, input),
  clearLogo: () => api.admin.clearCompanyLogo(view.unitId),
  themeFile: companyAppearancePath(view.unitId) + '/theme-file',
  company: { label: view.unitLabel, inherits },
});
const themeWords = (theme: InstallationTheme | null) =>
  theme ? `${theme.name ?? 'Eget tema'}, ${Object.keys(theme.colors).length} färger` : 'Neutral, Clews standardtema';
/** The selector's values: the whole installation, and a company by its unit id behind a prefix, so none is taken for it. */
const WHOLE = 'installation';
const COMPANY = 'unit:';
type Candidate = { theme: InstallationTheme } | { problems: ThemeProblem[] } | null;
type Source = 'file' | 'colors';
const kB = (bytes: number) => Math.round(bytes / 1000);
/** The image's type as the browser reports it, or by its extension where a system reports none for an SVG. */
function logoTypeOf(file: File): LogoMediaType | null {
  if ((LOGO_MEDIA_TYPES as readonly string[]).includes(file.type)) return file.type as LogoMediaType;
  if (file.type) return null;
  return /\.svg$/i.test(file.name) ? 'image/svg+xml' : /\.png$/i.test(file.name) ? 'image/png' : null;
}
async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const one = (value: File | File[] | null) => (Array.isArray(value) ? (value[0] ?? null) : value);

/**
 * The same sample in one appearance: the header's band, then a card with both text colours, a progress bar as the
 * product draws its bars, and the two status colours a theme may set. The band is the nested theme the shell itself
 * uses, so the accent is seen with the text that stands on it. Cards alone: a `Section` here bleeds over the padding
 * of the card the previews stand in.
 */
function Preview({ theme, mode, label }: { theme: InstallationTheme; mode: 'light' | 'dark'; label: string }) {
  const branding = { revision: 0, name: SITE_NAME_DEFAULT, theme, logo: null };
  return (
    <Theme theme={createClewTheme(branding)} mode={mode}>
      <VStack gap={2}>
        <Theme theme={createHeaderBandTheme(branding)} mode={mode}>
          <Card padding={3}>
            <Text weight="semibold">Sidhuvudet</Text>
          </Card>
        </Theme>
        <Card>
          <VStack gap={3}>
            <Heading level={3}>{label}</Heading>
            <Text>Så här ser löpande text ut på en yta.</Text>
            <Text type="supporting">Stödtext i sekundär färg.</Text>
            <ProgressBar label="Förlopp" value={60} variant="neutral" />
            <HStack gap={2} wrap="wrap">
              <Badge variant="info" label="Information" />
              <Badge variant="success" label="Klart" />
              <Badge variant="neutral" label="Neutral" />
            </HStack>
          </VStack>
        </Card>
      </VStack>
    </Theme>
  );
}

/**
 * The installation's name (D98 as amended 2026-11-24): one line, checked here with the server's own `checkSiteName`
 * once a save is tried, so a person typing is not told off for an empty field before they have written anything.
 */
function NameCard({ data, onSaved }: { data: AppearanceAdminView; onSaved: () => void }) {
  const [name, setName] = useState(data.name);
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const action = useAdminAction({ invalidate: [keys.admin.appearance], toastId: 'appearance:name' });
  const checked = checkSiteName(name);
  const problem = 'problem' in checked ? checked.problem : null;
  const unchanged = 'name' in checked && checked.name === data.name;
  const save = () => {
    setTried(true);
    // A refused name is said at the field, and the focus goes there so it is read with its message.
    if (problem) return field.current?.focus();
    if (unchanged) return;
    return action.run(async () => {
      const view = await api.admin.setName(name);
      onSaved();
      setName(view.name);
      setTried(false);
      return `Namnet är sparat. Installationen heter nu ${view.name}.`;
    });
  };
  const reset = () =>
    action.run(async () => {
      const view = await api.admin.clearName();
      onSaved();
      setName(view.name);
      setTried(false);
      // The button goes with the name it took back; the focus goes to the field, which now holds the default.
      field.current?.focus();
      return `Namnet är återställt till ${view.name}.`;
    });
  return (
    <Card padding={0}>
      <Toolbar
        label="Namn"
        size="sm"
        dividers={['bottom']}
        startContent={
          <VStack gap={0}>
            <Text weight="semibold">Namn</Text>
            <Text type="supporting">
              Det installationen heter för den som använder den: i flikens titel, på inloggningssidan och där Clew
              nämner sig själv. Ger ett anslutet system sidhuvudet ett eget namn visas det i sidhuvudet i stället.
            </Text>
          </VStack>
        }
      />
      <Section variant="transparent" padding={4}>
        <VStack gap={4}>
          <TextInput
            ref={field}
            label="Installationens namn"
            value={name}
            onChange={setName}
            description={`Ett namn på en rad, högst ${SITE_NAME_MAX} tecken, till exempel Medarbetarwebben. Utan ett eget namn heter installationen ${SITE_NAME_DEFAULT}.`}
            isRequired
            autoComplete="off"
            status={tried && problem ? { type: 'error', message: problem } : undefined}
          />
          {action.error && <Banner status="error" container="card" collapsible={false} title={action.error} />}
          <HStack gap={2} wrap="wrap">
            <Button
              label="Spara namnet"
              onClick={() => void save()}
              isDisabled={unchanged}
              tooltip={unchanged ? 'Skriv ett annat namn först.' : undefined}
              isLoading={action.busy}
            />
            {data.name !== SITE_NAME_DEFAULT && (
              <Button variant="secondary" label={`Återställ till ${SITE_NAME_DEFAULT}`} onClick={() => void reset()} />
            )}
          </HStack>
        </VStack>
      </Section>
    </Card>
  );
}

function ThemeCard({ data, target, onSaved }: { data: Own; target: Target; onSaved: () => void }) {
  const { company } = target;
  const announce = useAnnounce();
  const [source, setSource] = useState<Source>('file');
  const [file, setFile] = useState<File | null>(null);
  const [accent, setAccent] = useState('');
  const [muted, setMuted] = useState('');
  const [candidate, setCandidate] = useState<Candidate>(null);
  const action = useAdminAction({ invalidate: [keys.admin.appearance], toastId: 'appearance:theme' });
  const offer = (next: Candidate) => {
    setCandidate(next);
    action.reset();
    if (next && 'problems' in next)
      announce(`Temat kan inte användas. ${next.problems.length} fel hittades.`, 'assertive');
    else if (next) announce('Temat håller. Förhandsvisningen visas.');
  };
  const choose = async (value: File | File[] | null) => {
    const chosen = one(value);
    setFile(chosen);
    if (!chosen) return offer(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await chosen.text());
    } catch {
      return offer({ problems: [{ code: 'format', message: 'Filen är inte giltig JSON.' }] });
    }
    const result = parseThemeFile(parsed);
    offer(result.ok ? { theme: result.theme } : { problems: result.problems });
  };
  const colorsReady = isThemeHex(accent) && isThemeHex(muted);
  const fromColors = () => {
    const theme = themeFromAccent(accent, muted, 'Egna färger');
    const problems = checkThemeContrast(theme.colors);
    offer(problems.length ? { problems } : { theme });
  };
  const hexStatus = (value: string) =>
    value.trim() && !isThemeHex(value)
      ? ({ type: 'error', message: 'Skriv färgen som sex hexadecimala siffror, till exempel #1b1b1b.' } as const)
      : undefined;
  const ready = candidate && 'theme' in candidate ? candidate.theme : null;
  // The field says what became of the file it holds: a chosen file is never left as a bare name.
  const fileStatus = !file
    ? undefined
    : ready
      ? ({
          type: 'success',
          message: `Temat håller: ${ready.name ?? 'Eget tema'}, ${Object.keys(ready.colors).length} färger.`,
        } as const)
      : candidate
        ? ({ type: 'error', message: 'Temat kan inte användas. Felen står under fältet.' } as const)
        : undefined;
  const save = () =>
    ready &&
    action.run(async () => {
      await target.setTheme(themeFileOf(ready));
      onSaved();
      setFile(null);
      setCandidate(null);
      return company
        ? `Temat är sparat och gäller nu för alla i ${company.label}.`
        : 'Temat är sparat och gäller nu för alla.';
    });
  const reset = () =>
    action.run(async () => {
      await target.clearTheme();
      onSaved();
      return company ? `${company.label} har nu installationens tema.` : 'Temat är återställt till Neutral.';
    });
  return (
    <Card padding={0}>
      <Toolbar
        label="Tema"
        size="sm"
        dividers={['bottom']}
        startContent={
          <VStack gap={0}>
            <Text weight="semibold">Tema</Text>
            <Text type="supporting">
              {company
                ? `Färgerna som Clew ritas i för dem som arbetar i ${company.label}.`
                : 'Färgerna som hela Clew ritas i, för alla som använder installationen.'}{' '}
              Typsnitt, storlekar och färgerna för varning och fel är alltid Clews egna.
            </Text>
          </VStack>
        }
      />
      <Section variant="transparent" padding={4}>
        <VStack gap={4}>
          <Text>
            {company && !data.theme
              ? `Inget eget tema. Installationens tema används: ${themeWords(company.inherits.theme)}.`
              : `Nuvarande tema: ${themeWords(data.theme)}.`}
          </Text>
          <SegmentedControl
            label="Så anges temat"
            value={source}
            onChange={v => {
              setSource(v as Source);
              offer(null);
              setFile(null);
            }}
          >
            <SegmentedControlItem value="file" label="Temafil" />
            <SegmentedControlItem value="colors" label="Två färger" />
          </SegmentedControl>
          {source === 'file' ? (
            <FileInput
              label="Temafil"
              value={file}
              onChange={v => void choose(v)}
              accept=".json,.tokens,application/json"
              maxSize={THEME_FILE_MAX_BYTES}
              placeholder="Välj en temafil"
              status={fileStatus}
              description={`En fil i Design Tokens-format (.tokens.json) med grupperna light.color och dark.color. Högst ${kB(THEME_FILE_MAX_BYTES)} kB. Hämta mallen nedan för att se vilka färger som kan sättas.`}
            />
          ) : (
            <VStack gap={3}>
              <Grid columns={{ minWidth: 280, max: 2 }} gap={3}>
                <TextInput
                  label="Stark färg"
                  value={accent}
                  onChange={setAccent}
                  description="Organisationens huvudfärg, till exempel #1b1b1b. Vit text ska gå att läsa på den."
                  placeholder="#1b1b1b"
                  autoComplete="off"
                  hasAutoCorrect={false}
                  autoCapitalize="none"
                  status={hexStatus(accent)}
                />
                <TextInput
                  label="Ljus färg"
                  value={muted}
                  onChange={setMuted}
                  description="En ljus ton av samma färg, till exempel #f1f1f1. Den bär accenten i mörkt läge."
                  placeholder="#f1f1f1"
                  autoComplete="off"
                  hasAutoCorrect={false}
                  autoCapitalize="none"
                  status={hexStatus(muted)}
                />
              </Grid>
              <HStack>
                <Button
                  variant="secondary"
                  label="Förhandsvisa"
                  onClick={fromColors}
                  isDisabled={!colorsReady}
                  tooltip={colorsReady ? undefined : 'Skriv båda färgerna först.'}
                />
              </HStack>
            </VStack>
          )}
          {candidate && 'problems' in candidate && (
            <Banner
              status="error"
              container="card"
              collapsible={false}
              title="Temat kan inte användas"
              description="Rätta det som står nedan och välj temat igen. Inget har sparats."
            >
              <List aria-label="Fel i temat" hasDividers>
                {candidate.problems.map((p, i) => (
                  <ListItem key={i} label={p.message} />
                ))}
              </List>
            </Banner>
          )}
          {ready && (
            <VStack gap={2}>
              <Heading level={2}>Förhandsvisning</Heading>
              <Grid columns={{ minWidth: 280, max: 2 }} gap={3}>
                <Preview theme={ready} mode="light" label="Ljust läge" />
                <Preview theme={ready} mode="dark" label="Mörkt läge" />
              </Grid>
            </VStack>
          )}
          {action.error && <Banner status="error" container="card" collapsible={false} title={action.error} />}
          <HStack gap={2} wrap="wrap">
            <Button
              label="Använd temat"
              onClick={() => void save()}
              isDisabled={!ready}
              tooltip={ready ? undefined : 'Välj en temafil eller två färger som håller först.'}
              isLoading={action.busy}
            />
            <Button
              variant="secondary"
              label={(data.theme ?? company?.inherits.theme) ? 'Hämta nuvarande temafil' : 'Hämta mall för temafil'}
              href={target.themeFile}
            />
            {data.theme && (
              <Button
                variant="secondary"
                label={company ? 'Använd installationens tema' : 'Återställ till Neutral'}
                onClick={() => void reset()}
              />
            )}
          </HStack>
        </VStack>
      </Section>
    </Card>
  );
}

function LogoCard({ data, target, onSaved }: { data: Own; target: Target; onSaved: () => void }) {
  const { company } = target;
  const [light, setLight] = useState<File | null>(null);
  const [dark, setDark] = useState<File | null>(null);
  const [alt, setAlt] = useState(data.logo?.alt ?? '');
  const action = useAdminAction({ invalidate: [keys.admin.appearance], toastId: 'appearance:logo' });
  // As on the theme field: a chosen image is answered, with what it is and that it is not saved yet.
  const typeStatus = (file: File | null) => {
    if (!file) return undefined;
    const type = logoTypeOf(file);
    if (!type) return { type: 'error', message: 'Bilden ska vara PNG eller SVG.' } as const;
    const size = `${type === 'image/png' ? 'PNG' : 'SVG'}, ${Math.max(1, kB(file.size))} kB`;
    return { type: 'success', message: `${size}. Sparas när du väljer Spara logotypen.` } as const;
  };
  const image = async (file: File) => ({ mediaType: logoTypeOf(file)!, data: await base64Of(file) });
  const valid = (!light || logoTypeOf(light) !== null) && (!dark || logoTypeOf(dark) !== null);
  const ready =
    valid && alt.trim().length > 0 && alt.trim().length <= LOGO_ALT_MAX && (light !== null || data.logo !== null);
  const save = () =>
    action.run(async () => {
      const input: AppearanceLogoInputType = {
        alt: alt.trim(),
        ...(light ? { light: await image(light) } : {}),
        ...(dark ? { dark: await image(dark) } : {}),
      };
      await target.setLogo(input);
      onSaved();
      setLight(null);
      setDark(null);
      return company
        ? `Logotypen är sparad och visas nu i sidhuvudet för alla i ${company.label}.`
        : 'Logotypen är sparad och visas nu i sidhuvudet.';
    });
  const remove = () =>
    action.run(async () => {
      await target.clearLogo();
      onSaved();
      setAlt('');
      return company ? `${company.label} har nu installationens logotyp.` : 'Logotypen är borttagen.';
    });
  const removeDark = () =>
    data.logo &&
    action.run(async () => {
      await target.setLogo({ alt: data.logo!.alt, dark: null });
      onSaved();
      return 'Varianten för mörkt läge är borttagen.';
    });
  const description = `PNG eller SVG, högst ${kB(LOGO_MAX_BYTES)} kB. Använd originalfilen från den grafiska profilen.`;
  return (
    <Card padding={0}>
      <Toolbar
        label="Logotyp"
        size="sm"
        dividers={['bottom']}
        startContent={
          <VStack gap={0}>
            <Text weight="semibold">Logotyp</Text>
            <Text type="supporting">
              {company
                ? `Visas i sidhuvudet för dem som arbetar i ${company.label}. Inloggningssidan har installationens logotyp.`
                : 'Visas i sidhuvudet på varje sida, även på inloggningssidan.'}{' '}
              Ger ett anslutet system sidhuvudet en egen logotyp visas den i stället.
            </Text>
          </VStack>
        }
      />
      <Section variant="transparent" padding={4}>
        <VStack gap={4}>
          <Text>
            {data.logo
              ? `Nuvarande logotyp: ${data.logo.alt}${data.logo.darkSrc ? ', med en variant för mörkt läge' : ''}.`
              : company
                ? `Ingen egen logotyp. ${company.inherits.logo ? `Installationens logotyp används: ${company.inherits.logo.alt}.` : 'Installationen har ingen logotyp.'}`
                : 'Ingen logotyp är vald.'}
          </Text>
          <Grid columns={{ minWidth: 280, max: 2 }} gap={3}>
            <FileInput
              label="Logotyp"
              value={light}
              onChange={v => setLight(one(v))}
              accept=".png,.svg,image/png,image/svg+xml"
              maxSize={LOGO_MAX_BYTES}
              placeholder="Välj en bild"
              description={description}
              isRequired={!data.logo}
              status={typeStatus(light)}
            />
            <FileInput
              label="Logotyp för mörkt läge"
              value={dark}
              onChange={v => setDark(one(v))}
              accept=".png,.svg,image/png,image/svg+xml"
              maxSize={LOGO_MAX_BYTES}
              placeholder="Välj en bild"
              description="En ljus variant som syns mot mörk bakgrund. Utan den visas logotypen på en ljus platta i mörkt läge."
              isOptional
              status={typeStatus(dark)}
            />
          </Grid>
          <TextInput
            label="Logotypens namn"
            value={alt}
            onChange={setAlt}
            description="Läses upp av skärmläsare i stället för bilden, till exempel organisationens namn."
            isRequired
            status={
              alt.trim().length > LOGO_ALT_MAX
                ? { type: 'error', message: `Namnet får vara högst ${LOGO_ALT_MAX} tecken.` }
                : undefined
            }
          />
          {action.error && <Banner status="error" container="card" collapsible={false} title={action.error} />}
          <HStack gap={2} wrap="wrap">
            <Button
              label="Spara logotypen"
              onClick={() => void save()}
              isDisabled={!ready}
              tooltip={ready ? undefined : 'Välj en bild i PNG eller SVG och ge logotypen ett namn först.'}
              isLoading={action.busy}
            />
            {data.logo?.darkSrc && (
              <Button variant="secondary" label="Ta bort varianten för mörkt läge" onClick={() => void removeDark()} />
            )}
            {data.logo && (
              <Button
                variant="secondary"
                label={company ? 'Använd installationens logotyp' : 'Ta bort logotypen'}
                onClick={() => void remove()}
              />
            )}
          </HStack>
        </VStack>
      </Section>
    </Card>
  );
}

export function AdminAppearancePage({ user }: { user: SessionUser }) {
  const [search, setSearch] = useSearchParams();
  const query = useQuery(adminQueries.appearance);
  const companies = useQuery(adminQueries.appearanceCompanies);
  const listed = companies.data ?? [];
  // Only an address without a company may offer installation-wide writes. A failed list cannot resolve a company.
  const asked = search.get('company') || null;
  const installation = asked === null;
  const chosen = asked !== null && listed.some(c => c.unitId === asked) ? asked : null;
  const unknown = !installation && companies.isSuccess && !companies.isFetching && chosen === null;
  useEffect(() => {
    if (!unknown) return;
    const next = new URLSearchParams(search);
    next.delete('company');
    setSearch(next, { replace: true });
  }, [unknown, search, setSearch]);
  const own = useQuery({ ...adminQueries.companyAppearance(chosen ?? ''), enabled: chosen !== null });
  usePageTitle('Utseende');
  const shared = query.data;
  const company = chosen === null ? undefined : own.data;
  const unresolved = !installation && chosen === null;
  const failed = [query, companies, ...(chosen === null ? [] : [own])].find(q => q.isError && (!q.data || unresolved));
  const error = failed ? errorMessage(failed.error, 'Utseendet kunde inte läsas.') : null;
  // One company alone is the installation. It is offered while it still has something of its own, so that can go.
  const offered = listed.length > 1 || listed.some(c => c.theme || c.logo) || chosen !== null;
  // The cards read what was saved again (`useAdminAction`); the app is redrawn in what its own reader now has, which is
  // not always what was saved: an administrator's company may have its own look, or be another than the one changed.
  const onSaved = () => void refreshBranding();
  const saved = installation ? shared : company;
  return (
    <AdminShell
      user={user}
      section="utseende"
      title="Utseende"
      meta={
        saved && (
          <Text type="supporting" color="secondary">
            {company
              ? `Temat och logotypen gäller alla i ${company.unitLabel} och ändras direkt, utan omstart.`
              : 'Namnet, temat och logotypen gäller hela installationen och ändras direkt, utan omstart.'}
            {saved.updatedAt && saved.updatedBy ? (
              <>
                {' '}
                Senast ändrat av {saved.updatedBy} <Timestamp value={saved.updatedAt} format="date_time" />.
              </>
            ) : null}
          </Text>
        )
      }
      pending={query.isPending || companies.isPending || (unresolved && companies.isFetching)}
    >
      {error && (
        <Text as="p" role="alert" color="accent">
          {error}
        </Text>
      )}
      {unresolved && companies.isError && (
        <Button variant="secondary" label="Försök igen" onClick={() => void companies.refetch()} />
      )}
      {offered && !unresolved && (
        <Selector
          label="Gäller för"
          description="Ett företag utan eget tema eller egen logotyp har installationens. Den som arbetar i flera företag har utseendet från sin huvudanställning."
          presentation="adaptive"
          options={[
            { value: WHOLE, label: 'Hela installationen' },
            ...listed.map(c => ({
              value: COMPANY + c.unitId,
              label: c.unitLabel,
              ...(c.theme || c.logo
                ? {
                    description:
                      c.theme && c.logo ? 'Eget tema och egen logotyp' : c.theme ? 'Eget tema' : 'Egen logotyp',
                  }
                : {}),
            })),
          ]}
          value={chosen === null ? WHOLE : COMPANY + chosen}
          // A company's name may be longer than a phone is wide: it wraps in the field instead of being cut off.
          renderValue={option => <Text wordBreak="break-word">{option.label ?? option.value}</Text>}
          onChange={value => {
            const next = new URLSearchParams(search);
            if (value.startsWith(COMPANY)) next.set('company', value.slice(COMPANY.length));
            else next.delete('company');
            setSearch(next);
          }}
        />
      )}
      {shared && installation && (
        <>
          <NameCard data={shared} onSaved={onSaved} />
          <ThemeCard data={shared} target={INSTALLATION} onSaved={onSaved} />
          <LogoCard key={shared.logo?.alt ?? ''} data={shared} target={INSTALLATION} onSaved={onSaved} />
        </>
      )}
      {/* The choice stays while a company's look is read, so the focus stays on it; the cards' place says it is read. */}
      {chosen !== null && (
        <AsyncContent
          pending={own.isPending}
          fallback={<ContentSkeleton label="Hämtar företagets utseende …" heading={false} />}
          gap={5}
        >
          {shared && company && (
            <>
              <ThemeCard
                key={'theme:' + company.unitId}
                data={company}
                target={companyTarget(company, shared)}
                onSaved={onSaved}
              />
              <LogoCard
                key={'logo:' + company.unitId + ':' + (company.logo?.alt ?? '')}
                data={company}
                target={companyTarget(company, shared)}
                onSaved={onSaved}
              />
            </>
          )}
        </AsyncContent>
      )}
    </AdminShell>
  );
}
