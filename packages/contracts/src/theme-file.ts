/**
 * The installation's theme file (D98): colours for Clew's semantic roles, written in the Design Tokens Community
 * Group format (Format Module 2025.10, `.tokens.json`). An administrator uploads one; Clew reads the two groups
 * `light.color` and `dark.color`, whose token names are Astryx's colour tokens without the `--color-` prefix, and
 * nothing else in the file is drawn. Any other group is the file's own (a palette, say) and may be referenced as
 * `{palette.blue}`.
 *
 * Pure functions: the server refuses a file with these and the administration page previews one with the same code,
 * so the two can never disagree. A theme carries colour only. Typography, sizes, motion, component overrides and the
 * colours that carry a warning or an error stay Clew's (D38), which is why those tokens are not in the list.
 */

/** Astryx's semantic colour tokens a theme file may set, without the `--color-` prefix. A closed list (D98). */
export const THEME_COLOR_TOKENS = [
  'accent',
  'accent-muted',
  'on-accent',
  'text-accent',
  'icon-accent',
  'neutral',
  'background-body',
  'background-surface',
  'background-card',
  'background-popover',
  'background-muted',
  'background-inverted',
  'text-primary',
  'text-secondary',
  'text-disabled',
  'icon-primary',
  'icon-secondary',
  'icon-disabled',
  'on-dark',
  'on-light',
  'border',
  'border-emphasized',
  'skeleton',
  'track',
  'info',
  'info-muted',
  'on-info',
  'on-info-muted',
  'text-info',
  'icon-info',
  'border-info',
  'success',
  'success-muted',
  'on-success',
  'on-success-muted',
  'text-success',
  'icon-success',
  'border-success',
  ...(['blue', 'cyan', 'gray', 'green', 'orange', 'pink', 'purple', 'teal'] as const).flatMap(
    hue => [`background-${hue}`, `border-${hue}`, `icon-${hue}`, `text-${hue}`] as const,
  ),
] as const;
export type ThemeColorToken = (typeof THEME_COLOR_TOKENS)[number];
export type ThemeMode = 'light' | 'dark';
/** One colour per appearance, as six-digit lowercase hex: `[light, dark]`, the tuple Astryx's `defineTheme` takes. */
export type ThemeColorPair = readonly [light: string, dark: string];
export type ThemeColors = Readonly<Partial<Record<ThemeColorToken, ThemeColorPair>>>;
/** A theme as Clew keeps and serves it: the file's name and its colours, normalised. Never the uploaded text. */
export interface InstallationTheme {
  name: string | null;
  colors: ThemeColors;
}
/** What is wrong with a file, in the words the administration page shows. `token` and `mode` point at the place. */
export interface ThemeProblem {
  code: 'format' | 'token' | 'value' | 'contrast';
  message: string;
  token?: string;
  mode?: ThemeMode;
}
export type ThemeFileResult = { ok: true; theme: InstallationTheme } | { ok: false; problems: ThemeProblem[] };

export const THEME_FILE_MAX_BYTES = 64_000;
export const THEME_NAME_MAX = 80;
const MAX_PROBLEMS = 20;
const isToken = (name: string): name is ThemeColorToken => (THEME_COLOR_TOKENS as readonly string[]).includes(name);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const HEX = /^#[0-9a-f]{6}$/;
const MODE_LABEL: Record<ThemeMode, string> = { light: 'ljust', dark: 'mörkt' };

/** WCAG 2.2 relative luminance contrast between two six-digit sRGB hex colours. */
export function contrastRatio(first: string, second: string): number {
  const luminance = (hex: string) =>
    (
      [
        [1, 0.2126],
        [3, 0.7152],
        [5, 0.0722],
      ] as const
    ).reduce((sum, [offset, weight]) => {
      const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      return sum + linear * weight;
    }, 0);
  const a = luminance(first),
    b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * The colours of Clew's base theme (Astryx Neutral with Clew's overrides, `clewBaseTheme`) for every token a contrast
 * pair names. A file that sets one half of a pair is checked against the other half as the page will draw it.
 * `tests/unit/theme-file.test.ts` holds this table to the theme itself, so an Astryx upgrade cannot leave it behind.
 * Neutral's dark status tints are translucent (`#88bcff3d`): such a value is kept as Astryx resolves it and laid over
 * the surface before it is measured (`over`). A file's own colours are always opaque (`colorOf`).
 */
export const THEME_BASE_COLORS = {
  accent: ['#1b1b1b', '#f1f1f1'],
  'accent-muted': ['#d4d4d4', '#474747'],
  'on-accent': ['#ffffff', '#111111'],
  'text-accent': ['#1b1b1b', '#f1f1f1'],
  'icon-accent': ['#1b1b1b', '#f1f1f1'],
  'background-body': ['#f1f1f1', '#1b1b1b'],
  'background-surface': ['#ffffff', '#262626'],
  'background-card': ['#ffffff', '#1b1b1b'],
  'background-popover': ['#ffffff', '#1b1b1b'],
  'background-muted': ['#f1f1f1', '#1b1b1b'],
  'text-primary': ['#000000', '#ffffff'],
  'text-secondary': ['#474747', '#9e9e9e'],
  'icon-primary': ['#000000', '#ffffff'],
  'icon-secondary': ['#6a6a6a', '#9e9e9e'],
  info: ['#0074e2', '#6d9cfe'],
  'on-info': ['#ffffff', '#111111'],
  'info-muted': ['#b9d7ff', '#88bcff3d'],
  'on-info-muted': ['#003978', '#a1caff'],
  'text-info': ['#0067ce', '#a1caff'],
  'icon-info': ['#0067ce', '#a1caff'],
  success: ['#198100', '#64af4c'],
  'on-success': ['#ffffff', '#111111'],
  'success-muted': ['#bce0bb', '#90ca903d'],
  'on-success-muted': ['#00490b', '#90ca90'],
  'text-success': ['#2f7d33', '#90ca90'],
  'icon-success': ['#2f7d33', '#90ca90'],
  'background-blue': ['#b9d7ff', '#253c5a'],
  'text-blue': ['#003978', '#a1caff'],
  'background-green': ['#f6fbf8', '#192b19'],
  'text-green': ['#00490b', '#90ca90'],
  // The assistant's purple (D167). Neutral's light edge is as pale as its ground (`#f3bfff`, 1.5:1 on white), which
  // cannot show a control's boundary, so Clew's base draws step 60 of Neutral's purple there (`theme.ts`).
  'background-purple': ['#f7d5ff', '#4a2f51'],
  'border-purple': ['#bb5fd1', '#d885eb'],
  'icon-purple': ['#5c0e6c', '#e496f6'],
  'text-purple': ['#5c0e6c', '#eaacf8'],
  track: ['#ccd3db', '#5a5e66'],
} as const satisfies ThemeColors;
/** A token a contrast pair names, which the base table carries. */
export type ThemeContrastToken = keyof typeof THEME_BASE_COLORS;

const TEXT = 4.5,
  MARK = 3;
type ContrastPair = readonly [foreground: ThemeContrastToken, background: ThemeContrastToken, min: number];
/**
 * The grounds Clew draws on: the page, a surface, a card (Hem's boards, a work item's sections) and what opens over the
 * page (a dialog, a menu, a popover, the composer).
 */
const GROUNDS = ['background-body', 'background-surface', 'background-card', 'background-popover'] as const;
/**
 * The four and the muted ground, for what is also drawn on it: a muted card (Organisation's units, the handover links in
 * a conversation, "Visa här"), a striped table row, Astryx's Stepper, and in Kalender the week numbers, the lanes outside
 * office hours, which the now line crosses, and the "+N" link of a full day. Secondary words, links, the secondary icon
 * and the accent, which is also the focus ring around a control on a muted card, are held there too.
 */
const WITH_MUTED = [...GROUNDS, 'background-muted'] as const;
const on = (grounds: readonly ThemeContrastToken[], foreground: ThemeContrastToken, min: number): ContrastPair[] =>
  grounds.map(ground => [foreground, ground, min] as const);
/**
 * What must be readable on what (WCAG 2.2 AA: 1.4.3 for text at 4.5:1, 1.4.11 for marks, a control's edge and the
 * focus ring at 3:1), in both appearances. The base theme passes every row; a file is refused when the theme it would
 * make does not.
 */
export const THEME_CONTRAST_PAIRS: ReadonlyArray<ContrastPair> = [
  ...on(WITH_MUTED, 'text-primary', TEXT),
  ...on(WITH_MUTED, 'text-secondary', TEXT),
  // Astryx's Link is drawn in `text-accent`: on a page's lines, a card, a menu, and Kalender's "+N" on the muted ground.
  ...on(WITH_MUTED, 'text-accent', TEXT),
  // Status words: a receipt's, a notice's, a status mark's (WA-M1).
  ...on(GROUNDS, 'text-info', TEXT),
  ...on(GROUNDS, 'text-success', TEXT),
  ['on-accent', 'accent', TEXT],
  ['on-info', 'info', TEXT],
  ['on-success', 'success', TEXT],
  // Tints: a badge, a notice (Banner), a proposal in Kalender (`info-muted`), and the label of a selected Item.
  ['text-blue', 'background-blue', TEXT],
  ['text-green', 'background-green', TEXT],
  ['on-info-muted', 'info-muted', TEXT],
  ['on-success-muted', 'success-muted', TEXT],
  ['text-primary', 'accent-muted', TEXT],
  // The assistant is light purple and never a filled control (D167): its words and its sparkles mark on its purple
  // ground (its button, its round mark, its rows), and its thin purple edge, which is what shows the button's and the
  // ask pill's boundary, on every ground they stand on.
  ['text-purple', 'background-purple', TEXT],
  ['icon-purple', 'background-purple', MARK],
  ...on(GROUNDS, 'border-purple', MARK),
  // The accent is also the focus ring (`--focus-outline-color`, `theme.ts`), Astryx's accent StatusDot and Kalender's
  // now line.
  ...on(WITH_MUTED, 'accent', MARK),
  ...on(GROUNDS, 'icon-accent', MARK),
  ...on(GROUNDS, 'icon-primary', MARK),
  // Astryx's StatusDot paints its neutral variant in `icon-secondary` (a muted card's chevron too) and its success
  // variant in `icon-success`; `icon-info` is the information icon of a notice.
  ...on(WITH_MUTED, 'icon-secondary', MARK),
  ...on(GROUNDS, 'icon-info', MARK),
  ...on(GROUNDS, 'icon-success', MARK),
  // A progress bar's fill on its track: Clew draws its bars in the text colour on Astryx's track colour (D71 item 5).
  ['text-primary', 'track', MARK],
];

/**
 * Astryx draws a status icon in its status's text colour (`--color-icon-info: var(--color-text-info)`) until it is set,
 * the file's text colour where the file sets one.
 */
const FOLLOWS: Partial<Record<ThemeContrastToken, ThemeContrastToken>> = {
  'icon-info': 'text-info',
  'icon-success': 'text-success',
};
const fromFile = (colors: ThemeColors, token: ThemeContrastToken) =>
  colors[token] ?? (FOLLOWS[token] ? colors[FOLLOWS[token]] : undefined);
/** The colour the page draws for a token: the file's, else that of the colour it follows in the file, else the base's. */
export const themeColorOf = (colors: ThemeColors, token: ThemeContrastToken): ThemeColorPair =>
  fromFile(colors, token) ?? THEME_BASE_COLORS[token];
/** A translucent colour (`#rrggbbaa`) as it shows over an opaque ground, blended as the browser blends sRGB; an opaque one as it is. */
function over(color: string, ground: string): string {
  if (color.length !== 9) return color;
  const alpha = parseInt(color.slice(7), 16) / 255;
  const channel = (hex: string, offset: number) => parseInt(hex.slice(offset, offset + 2), 16);
  return (
    '#' +
    [1, 3, 5]
      .map(offset =>
        Math.round(channel(color, offset) * alpha + channel(ground, offset) * (1 - alpha))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/**
 * Every pair the theme made of these colours over the base would fail, as problems an administrator can act on. A status
 * icon the file leaves to follow its text colour is that colour's problem: the words are held at least as strictly on
 * the same grounds, so the problem is named once, on the colour the file sets, and never on an icon it does not.
 */
export function checkThemeContrast(colors: ThemeColors): ThemeProblem[] {
  const problems: ThemeProblem[] = [];
  const at = (token: ThemeContrastToken, index: 0 | 1) =>
    over(themeColorOf(colors, token)[index], themeColorOf(colors, 'background-surface')[index]);
  for (const [foreground, background, min] of THEME_CONTRAST_PAIRS) {
    const follows = colors[foreground] ? undefined : FOLLOWS[foreground];
    if (follows && THEME_CONTRAST_PAIRS.some(([f, b, m]) => f === follows && b === background && m >= min)) continue;
    for (const [index, mode] of [
      [0, 'light'],
      [1, 'dark'],
    ] as const) {
      const ratio = contrastRatio(at(foreground, index), at(background, index));
      if (ratio >= min) continue;
      problems.push({
        code: 'contrast',
        token: foreground,
        mode,
        message: `${foreground} (${at(foreground, index)}) mot ${background} (${at(background, index)}) har kontrasten ${ratio.toFixed(1).replace('.', ',')}:1 i ${MODE_LABEL[mode]} läge. Minst ${String(min).replace('.', ',')}:1 krävs.`,
      });
    }
  }
  return problems;
}

/**
 * The file Hämta mall för temafil gives while no theme is saved: the base colours for the roles a contrast pair names,
 * less a status icon, which then follows the text colour the file sets as Astryx draws it (`FOLLOWS`), and less a
 * translucent tint, which a file cannot carry.
 */
export const THEME_TEMPLATE: InstallationTheme = {
  name: 'Mall: Clews standardfärger',
  colors: Object.fromEntries(
    Object.entries(THEME_BASE_COLORS).filter(
      ([token, pair]) => !FOLLOWS[token as ThemeContrastToken] && pair.every(hex => HEX.test(hex)),
    ),
  ) as ThemeColors,
};

/** A DTCG colour value in sRGB without transparency, or a six-digit hex string as older exports write it. */
function colorOf(value: unknown): string | { problem: string } {
  if (typeof value === 'string') {
    const hex = value.trim().toLowerCase();
    return HEX.test(hex) ? hex : { problem: 'Färgen ska vara sex hexadecimala siffror, till exempel #1b1b1b.' };
  }
  if (!isObject(value)) return { problem: 'Färgen saknar värde.' };
  if (value.colorSpace !== 'srgb') return { problem: 'Bara färgrymden srgb stöds.' };
  if (value.alpha !== undefined && value.alpha !== 1) return { problem: 'Genomskinliga färger stöds inte.' };
  const components = value.components;
  if (
    !Array.isArray(components) ||
    components.length !== 3 ||
    !components.every(c => typeof c === 'number' && c >= 0 && c <= 1)
  )
    return { problem: 'Färgens components ska vara tre tal mellan 0 och 1.' };
  return (
    '#' +
    (components as number[])
      .map(c =>
        Math.round(c * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/**
 * Reads a parsed theme file. Every problem found is reported, up to twenty, so a file is corrected in one pass; the
 * contrast check runs only on a file that is otherwise sound.
 */
export function parseThemeFile(file: unknown): ThemeFileResult {
  const problems: ThemeProblem[] = [];
  const fail = (problem: ThemeProblem) => {
    if (problems.length < MAX_PROBLEMS) problems.push(problem);
  };
  if (!isObject(file)) return { ok: false, problems: [{ code: 'format', message: 'Filen är inte en temafil.' }] };
  const description = file.$description;
  if (description !== undefined && (typeof description !== 'string' || description.trim().length > THEME_NAME_MAX))
    fail({ code: 'format', message: `Filens $description ska vara en text på högst ${THEME_NAME_MAX} tecken.` });

  /** A token anywhere in the file by its path, with the `$type` it has or inherits; aliases are followed, a loop is refused. */
  function resolve(path: string, seen: string[] = []): string | { problem: string } {
    if (seen.includes(path)) return { problem: 'Referensen pekar på sig själv.' };
    if (seen.length > 8) return { problem: 'Referensen går i för många led.' };
    let node: unknown = file,
      type: unknown;
    for (const part of path.split('.')) {
      if (!isObject(node) || !Object.hasOwn(node, part) || part.startsWith('$'))
        return { problem: `Referensen {${path}} finns inte i filen.` };
      if (typeof node.$type === 'string') type = node.$type;
      node = node[part];
    }
    if (!isObject(node) || !Object.hasOwn(node, '$value')) return { problem: `{${path}} är inte en token.` };
    if (typeof node.$type === 'string') type = node.$type;
    if (type !== 'color') return { problem: `{${path}} ska ha $type color.` };
    const value = node.$value;
    const alias = typeof value === 'string' ? /^\{([^{}]+)\}$/.exec(value.trim()) : null;
    return alias ? resolve(alias[1]!, [...seen, path]) : colorOf(value);
  }

  const read: Record<ThemeMode, Map<ThemeColorToken, string>> = { light: new Map(), dark: new Map() };
  for (const mode of ['light', 'dark'] as const) {
    const group = isObject(file[mode]) ? (file[mode] as Record<string, unknown>).color : undefined;
    if (!isObject(group)) {
      fail({ code: 'format', mode, message: `Filen saknar gruppen ${mode}.color.` });
      continue;
    }
    for (const name of Object.keys(group)) {
      if (name.startsWith('$')) continue;
      if (!isToken(name)) {
        fail({ code: 'token', token: name, mode, message: `${name} är inte en färg som ett tema kan sätta.` });
        continue;
      }
      const color = resolve(`${mode}.color.${name}`);
      if (typeof color === 'string') read[mode].set(name, color);
      else fail({ code: 'value', token: name, mode, message: `${name} i ${MODE_LABEL[mode]} läge: ${color.problem}` });
    }
  }
  const colors: Partial<Record<ThemeColorToken, ThemeColorPair>> = {};
  for (const token of THEME_COLOR_TOKENS) {
    const light = read.light.get(token),
      dark = read.dark.get(token);
    if (light && dark) colors[token] = [light, dark];
    else if (light || dark)
      // Reported once per token, and not on top of a problem the same token already has in the missing mode.
      if (!problems.some(p => p.token === token))
        fail({
          code: 'token',
          token,
          mode: light ? 'dark' : 'light',
          message: `${token} saknas i ${MODE_LABEL[light ? 'dark' : 'light']} läge. En färg sätts för båda lägena.`,
        });
  }
  if (!problems.length && !Object.keys(colors).length) fail({ code: 'format', message: 'Filen sätter inga färger.' });
  if (!problems.length) for (const problem of checkThemeContrast(colors)) fail(problem);
  if (problems.length) return { ok: false, problems };
  return { ok: true, theme: { name: typeof description === 'string' ? description.trim() || null : null, colors } };
}

/** The same theme as a file again: what Hämta temafil gives, and what the examples in `themes/` are held to. */
export function themeFileOf(theme: InstallationTheme): Record<string, unknown> {
  const group = (index: 0 | 1) => ({
    color: {
      $type: 'color',
      ...Object.fromEntries(
        THEME_COLOR_TOKENS.filter(token => theme.colors[token]).map(token => {
          const hex = theme.colors[token]![index];
          const components = [1, 3, 5].map(offset =>
            Number((parseInt(hex.slice(offset, offset + 2), 16) / 255).toFixed(4)),
          );
          return [token, { $value: { colorSpace: 'srgb', components, hex } }];
        }),
      ),
    },
  });
  return { ...(theme.name ? { $description: theme.name } : {}), light: group(0), dark: group(1) };
}

/**
 * A theme from two colours, for an installation with no file of its own: the strong colour on light, the pale one on
 * dark, black and white text. The same mapping the `custom` profile of D38 drew; the result is an ordinary theme and
 * passes through `checkThemeContrast` like any file.
 */
export function themeFromAccent(accent: string, accentMuted: string, name: string | null = null): InstallationTheme {
  const strong = accent.trim().toLowerCase(),
    pale = accentMuted.trim().toLowerCase();
  return {
    name,
    colors: {
      accent: [strong, pale],
      'accent-muted': [pale, strong],
      'on-accent': ['#ffffff', '#000000'],
      'text-accent': ['#000000', '#ffffff'],
      'icon-accent': [strong, pale],
      'text-primary': ['#000000', '#ffffff'],
      'text-secondary': ['#4b4b4b', '#ececec'],
      'icon-primary': ['#000000', '#ffffff'],
      'icon-secondary': ['#4b4b4b', '#ececec'],
    },
  };
}
/**
 * The theme file as one JSON Schema document, for an editor or a pipeline outside this repository. It bounds the two
 * groups Clew reads; `parseThemeFile` is still the check that decides, since references and contrast are not a schema's
 * to express. Published as `docs/protocol/theme-file.schema.json` and held to this function by `bun run docs:check`.
 */
export function themeFileSchema(): Record<string, unknown> {
  const value = {
    oneOf: [
      { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Six-digit sRGB hex.' },
      { type: 'string', pattern: '^\\{[^{}]+\\}$', description: 'A reference to another colour token in the file.' },
      {
        type: 'object',
        required: ['colorSpace', 'components'],
        properties: {
          colorSpace: { const: 'srgb' },
          components: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 3, maxItems: 3 },
          alpha: { const: 1 },
          hex: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        },
      },
    ],
  };
  const token = { type: 'object', required: ['$value'], properties: { $value: value, $type: { const: 'color' } } };
  const mode = (label: string) => ({
    type: 'object',
    required: ['color'],
    description: `The colours of the ${label} appearance. A token set here is set in the other appearance too.`,
    properties: {
      color: {
        type: 'object',
        description: "Astryx's semantic colour tokens without the --color- prefix.",
        properties: { $type: { const: 'color' }, ...Object.fromEntries(THEME_COLOR_TOKENS.map(name => [name, token])) },
        patternProperties: { '^\\$': {} },
        additionalProperties: false,
      },
    },
  });
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Clew theme file',
    description:
      'Colours for an installation of Clew in the Design Tokens Community Group format (Format Module 2025.10). ' +
      "Clew draws light.color and dark.color; any other group is the file's own and may be referenced.",
    type: 'object',
    required: ['light', 'dark'],
    properties: {
      $description: { type: 'string', maxLength: THEME_NAME_MAX, description: "The theme's name." },
      light: mode('light'),
      dark: mode('dark'),
    },
  };
}
export const isThemeHex = (value: string) => HEX.test(value.trim().toLowerCase());

/** The logo an installation shows in its header: stored by Clew and served from its own origin (D98). */
export const LOGO_MEDIA_TYPES = ['image/png', 'image/svg+xml'] as const;
export type LogoMediaType = (typeof LOGO_MEDIA_TYPES)[number];
export const LOGO_MAX_BYTES = 256_000;
export const LOGO_ALT_MAX = 120;

/**
 * The installation's name (D98 as amended 2026-11-24): what the browser's tab titles, the sign-in page, the session's
 * notices and Clew's own header band call the place a person works in; never the model (D98 item 11). An installation
 * nobody has named is called Clew.
 */
export const SITE_NAME_DEFAULT = 'Clew';
export const SITE_NAME_MAX = 60;
/** Control characters and the line and paragraph separators: a name on more than one line. */
const LINE_BREAKING = /[\p{Cc}\p{Zl}\p{Zp}]/u;
/** Format characters: zero-width ones, which draw nothing, and the controls that turn the text's direction. */
const INVISIBLE = /\p{Cf}/u;
/** Private-use, unassigned and lone surrogate code points: nothing a page can be sure to draw. */
const UNDRAWABLE = /[\p{Co}\p{Cn}\p{Cs}]/u;
/** Three combining marks in a row, which pile up over the letters around them. */
const STACKED_MARKS = /\p{M}{3,}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** Why a name is refused, for a caller that says it in other words than the field's (`scripts/appearance-set.ts`). */
export type SiteNameProblem = 'empty' | 'lines' | 'invisible' | 'undrawable' | 'marks' | 'letters' | 'length';
const SITE_NAME_PROBLEMS: Record<SiteNameProblem, string> = {
  empty: 'Skriv ett namn.',
  lines: 'Namnet ska stå på en rad.',
  invisible: 'Namnet får inte ha osynliga tecken eller tecken som vänder textens riktning.',
  undrawable: 'Namnet har tecken som inte kan visas.',
  marks: 'Namnet får ha högst två accenter eller andra tecken på samma bokstav.',
  letters: 'Namnet behöver minst en bokstav eller siffra.',
  length: `Namnet får vara högst ${SITE_NAME_MAX} tecken.`,
};
/**
 * A name as it is saved: in Unicode's composed form (NFC), trimmed, on one line, with nothing invisible, nothing that
 * turns the text's direction and nothing a page cannot draw, at most two combining marks in a row, at least one letter
 * or digit, and 1 to `SITE_NAME_MAX` characters; otherwise why (`code`) and the problem in Swedish, for the field. The
 * server and the page run this same check, and so does every browser that reads the saved appearance (`readBranding`).
 */
export function checkSiteName(value: unknown): { name: string } | { problem: string; code: SiteNameProblem } {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  const code: SiteNameProblem | null = !name
    ? 'empty'
    : LINE_BREAKING.test(name)
      ? 'lines'
      : INVISIBLE.test(name)
        ? 'invisible'
        : UNDRAWABLE.test(name)
          ? 'undrawable'
          : STACKED_MARKS.test(name)
            ? 'marks'
            : !LETTER_OR_DIGIT.test(name)
              ? 'letters'
              : [...name].length > SITE_NAME_MAX
                ? 'length'
                : null;
  return code ? { problem: SITE_NAME_PROBLEMS[code], code } : { name };
}
