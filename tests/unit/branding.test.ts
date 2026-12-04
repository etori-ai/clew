import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { contrastRatio, parseThemeFile, themeFromAccent } from '@clew/contracts';
import { NEUTRAL_BRANDING, readBranding, type Branding } from '../../packages/ui/src/branding';
import {
  clewComponentCSS,
  createAskFieldTheme,
  createClewTheme,
  clewBandComponentCSS,
  createHeaderBandTheme,
  isDarkHeaderBand,
  resolveBandTokens,
  resolveClewTokens,
  resolveFooterTokens,
  resolveReadingTokens,
} from '../../packages/ui/src/theme';

const custom: Branding = {
  revision: 3,
  name: 'Medarbetarwebben',
  theme: themeFromAccent('#5b1f78', '#d7dbf2', 'Exempelkommunen'),
  logo: null,
};

describe('the appearance the browser draws (D98)', () => {
  test('what the server answers is read as it is, and nothing saved is Neutral without a logo (D46)', () => {
    expect(readBranding({ revision: 0, theme: null, logo: null })).toEqual(NEUTRAL_BRANDING);
    expect(NEUTRAL_BRANDING.name).toBe('Clew');
    expect(
      readBranding({
        ...custom,
        logo: { src: '/api/appearance/logo/light?v=3', darkSrc: '/api/appearance/logo/dark?v=3', alt: ' Exempel ' },
        updatedBy: 'Mikael Lund',
      }),
    ).toEqual({
      ...custom,
      logo: { src: '/api/appearance/logo/light?v=3', darkSrc: '/api/appearance/logo/dark?v=3', alt: 'Exempel' },
    });
  });

  test('a kept copy is only text in a browser: anything that is not a known colour or a same-origin logo is dropped', () => {
    expect(readBranding(null)).toEqual(NEUTRAL_BRANDING);
    expect(readBranding('{"theme":')).toEqual(NEUTRAL_BRANDING);
    const read = readBranding({
      revision: 'x',
      theme: {
        name: 7,
        colors: {
          accent: ['#005595', '#DAEFF1'],
          'on-accent': ['#fff', '#000000'],
          'text-primary': ['url(https://example.org/x)', '#ffffff'],
          error: ['#000000', '#000000'],
          __proto__: ['#000000', '#000000'],
        },
      },
      logo: { src: '/logo.svg', alt: 'Kommun' },
    });
    expect(read).toEqual({
      revision: 0,
      name: 'Clew',
      theme: { name: null, colors: { accent: ['#005595', '#daeff1'] } },
      logo: { src: '/logo.svg', alt: 'Kommun' },
    });
    for (const src of ['https://example.org/logo.svg', '//example.org/logo.svg', '/\\example.org/logo.svg', 'logo.svg'])
      expect(readBranding({ logo: { src, alt: 'Kommun' } }).logo).toBeNull();
    expect(readBranding({ logo: { src: '/logo.svg', alt: ' ' } }).logo).toBeNull();
    // A dark variant that is not on the origin is dropped; the logo itself stays.
    expect(readBranding({ logo: { src: '/a.svg', darkSrc: 'https://example.org/b.svg', alt: 'Kommun' } }).logo).toEqual(
      {
        src: '/a.svg',
        alt: 'Kommun',
      },
    );
  });

  test("the installation's name is read trimmed, and one that is not a single line of at most 60 characters is Clew", () => {
    expect(readBranding({ name: '  Medarbetarwebben ' }).name).toBe('Medarbetarwebben');
    for (const name of ['', '   ', 'Två\nrader', 'x'.repeat(61), 7, null, undefined])
      expect(readBranding({ name }).name).toBe('Clew');
    expect(readBranding({ name: 'å'.repeat(60) }).name).toBe('å'.repeat(60));
  });

  test("the shared header on another site reads the logo from the installation's own origin", () => {
    expect(
      readBranding(
        { logo: { src: '/api/appearance/logo/light?v=2', alt: 'Kommun' } },
        'https://clew.example.org/api/appearance',
      ).logo,
    ).toEqual({ src: 'https://clew.example.org/api/appearance/logo/light?v=2', alt: 'Kommun' });
  });

  test("a saved theme sets its colours as Astryx's light and dark pairs over Clew's base, the focus ring with the accent", () => {
    const neutral = createClewTheme(NEUTRAL_BRANDING);
    const theme = createClewTheme(custom);
    expect(neutral.name).toBe('clew-neutral');
    expect(theme.tokens['--color-accent']).toBe('light-dark(#5b1f78, #d7dbf2)');
    expect(theme.tokens['--color-on-accent']).toBe('light-dark(#ffffff, #000000)');
    expect(theme.tokens['--color-text-primary']).toBe('light-dark(#000000, #ffffff)');
    expect(theme.tokens['--color-text-secondary']).toBe('light-dark(#4b4b4b, #ececec)');
    expect(theme.tokens['--focus-outline-color']).toBe('light-dark(#5b1f78, #d7dbf2)');
    // What a theme file cannot set stays the base's: surfaces it left alone, status colours, behaviour.
    expect(theme.tokens['--color-background-body']).toBe(neutral.tokens['--color-background-body']);
    expect(theme.tokens['--color-error']).toBe(neutral.tokens['--color-error']);
    expect(theme.tokens['--color-warning']).toBe(neutral.tokens['--color-warning']);
    expect(neutral.components?.['chat-layout']).toEqual({ base: { scrollPaddingBottom: '240px' } });
    expect(theme.components?.['chat-layout']).toEqual(neutral.components?.['chat-layout']);
  });

  // What this holds is the theme, not the drawing: the keys, the rules Astryx generates from them and the colour's
  // contrast. That a browser paints the inset on a focused field is `tests/a11y` (keyboard, action-dialog, admin-appearance).
  test('the theme holds a focus inset for every field with a status, as its keys and as the :focus-within rules Astryx generates from them, in a colour that stands out on the field (WCAG 2.4.7)', () => {
    const fields = [
      'text-input',
      'text-area',
      'number-input',
      'date-input',
      'time-input',
      'date-time-input-date-segment',
      'date-time-input-time-segment',
      'date-range-input',
      'typeahead',
      'tokenizer',
      'file-input',
    ];
    const inset = (type: string) => ({
      ':focus-within': { boxShadow: `inset 0 0 0 2px var(--color-text-${type})` },
    });
    for (const branding of [NEUTRAL_BRANDING, custom]) {
      const theme = createClewTheme(branding);
      // The rules as the browser gets them, one space between their parts.
      const css = clewComponentCSS(branding).replace(/\s+/g, ' ');
      const rule = (selector: string, type: string) =>
        `${selector}[data-status="${type}"]:focus-within { box-shadow: inset 0 0 0 2px var(--color-text-${type}); }`;
      for (const type of ['error', 'warning', 'success']) {
        for (const field of fields) {
          expect(theme.components?.[field]?.[`status:${type}`]).toEqual(inset(type));
          expect(css).toContain(` ${rule(`.astryx-${field}`, type)}`);
        }
        // A selector draws its status only as a field: the ghost and secondary variants take no inset.
        for (const field of ['selector', 'multi-selector']) {
          expect(theme.components?.[field]?.[`variant:input+status:${type}`]).toEqual(inset(type));
          expect(theme.components?.[field]?.[`status:${type}`]).toBeUndefined();
          expect(css).toContain(` ${rule(`.astryx-${field}[data-variant="input"]`, type)}`);
          expect(css).not.toContain(`.astryx-${field}[data-status="${type}"]:focus-within`);
        }
      }
      // A FileInput's focus is a border colour alone: the transparent outline is what forced colours paint.
      expect(theme.components?.['file-input']?.base).toEqual({
        ':focus-within': { outline: '2px solid transparent', outlineOffset: '-2px' },
      });
      expect(css).toContain(
        ' .astryx-file-input:focus-within { outline: 2px solid transparent; outline-offset: -2px; }',
      );
    }
    // The inset is the indicator, so it holds 3:1 against the field's surface in both appearances (1.4.11).
    for (const mode of ['light', 'dark'] as const) {
      const tokens = resolveClewTokens(NEUTRAL_BRANDING, mode);
      for (const type of ['error', 'warning', 'success'])
        expect(
          contrastRatio(tokens[`--color-text-${type}`]!, tokens['--color-background-surface']!),
        ).toBeGreaterThanOrEqual(3);
    }
  });

  test('the same colours are the same theme, built once, whatever the revision or the name', () => {
    expect(createClewTheme({ ...custom, revision: 9, theme: { ...custom.theme!, name: 'Annat namn' } })).toBe(
      createClewTheme(custom),
    );
    expect(createClewTheme({ ...custom, theme: themeFromAccent('#005595', '#daeff1') }).name).not.toBe(
      createClewTheme(custom).name,
    );
  });

  test("the header's light band is the accent with its on-accent text, and Neutral's near-black without one (D88)", () => {
    const band = resolveBandTokens(custom, 'light');
    expect(band['--color-background-surface']).toBe('#5b1f78');
    expect(band['--color-text-primary']).toBe('#ffffff');
    expect(band['--color-on-accent']).toBe('#5b1f78');
    const plain = resolveBandTokens(NEUTRAL_BRANDING, 'light');
    expect(plain['--color-background-surface']).not.toBe('#5b1f78');
    expect(plain['--color-text-primary']).toBe('#ffffff');
    expect(createHeaderBandTheme(custom)).toBe(createHeaderBandTheme({ ...custom, revision: 4 }));
  });

  test('in the dark appearance the band is the cards’ surface with the page’s words on it, not the light band’s slab (D167)', () => {
    for (const branding of [custom, NEUTRAL_BRANDING]) {
      const band = createHeaderBandTheme(branding);
      const drawn = resolveBandTokens(branding, 'dark');
      const page = resolveClewTokens(branding, 'dark');
      for (const ground of ['body', 'surface', 'card', 'muted'])
        expect(drawn[`--color-background-${ground}`]).toBe(page['--color-background-card']);
      for (const token of ['--color-text-primary', '--color-text-accent', '--color-accent', '--focus-outline-color'])
        expect(drawn[token]).toBe(page[token]);
      expect(isDarkHeaderBand(band, 'dark')).toBe(true);
    }
  });

  test('the band’s selected place is bold over a 4 px line in the band’s words, the others quieter and still read (D167)', () => {
    for (const branding of [custom, NEUTRAL_BRANDING]) {
      const band = createHeaderBandTheme(branding);
      const item = band.components?.['top-nav-item'] as Record<string, Record<string, string>>;
      expect(item.selected).toMatchObject({
        fontWeight: 'var(--font-weight-bold)',
        boxShadow: 'inset 0 -4px 0 var(--color-text-accent)',
      });
      expect(item.base?.fontWeight).toBe('var(--font-weight-normal)');
      const [light, dark] = /^light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)$/.exec(item.base!.color!)!.slice(1);
      for (const [mode, quiet] of [
        ['light', light!],
        ['dark', dark!],
      ] as const) {
        const drawn = resolveBandTokens(branding, mode);
        expect(quiet).not.toBe(drawn['--color-text-primary']);
        expect(contrastRatio(quiet, drawn['--color-background-surface']!)).toBeGreaterThanOrEqual(4.5);
      }
    }
    // The row under the band keeps its own mark: the page's accent, 3 px.
    expect(createClewTheme(NEUTRAL_BRANDING).components?.['top-nav-item']?.selected).toMatchObject({
      boxShadow: 'inset 0 -3px 0 var(--color-accent)',
    });
  });

  test('what opens from the band is drawn as the page: a popover and a sheet take back every token the band changes, with or without a saved theme (D39)', () => {
    // The tokens `createHeaderBandTheme` changes for the band's ground and its text.
    const changed = [
      '--color-background-surface',
      '--color-text-primary',
      '--color-text-secondary',
      '--color-icon-primary',
      '--color-accent',
      '--color-on-accent',
      '--color-border',
      '--focus-outline-color',
    ];
    for (const branding of [custom, NEUTRAL_BRANDING]) {
      const css = clewBandComponentCSS(branding);
      const [light, dark] = [resolveClewTokens(branding, 'light'), resolveClewTokens(branding, 'dark')];
      for (const surface of ['popover', 'bottom-sheet']) {
        const rule = css.match(new RegExp(`\\.astryx-${surface} \\{([^}]*)\\}`))?.[1] ?? '';
        for (const token of changed) {
          const [l, d] = [light[token]!, dark[token]!];
          expect(rule).toContain(`${token}: ${l === d ? l : `light-dark(${l}, ${d})`};`);
        }
      }
    }
    // The focus ring among them: with no theme saved the page sets no ring of its own, so the band's white ring stood
    // on the surface's white ground and was not seen (2.4.7).
    expect(clewBandComponentCSS(NEUTRAL_BRANDING)).toContain('--focus-outline-color: light-dark(#1b1b1b, #f1f1f1);');
  });

  test("a theme's inverted background is the band's ground, with the white or black text that reads on it (D130)", () => {
    const colors = custom.theme!.colors;
    const light = (inverted: [string, string]) =>
      resolveBandTokens(
        { ...custom, theme: { ...custom.theme!, colors: { ...colors, 'background-inverted': inverted } } },
        'light',
      );
    const dark = light(['#003c69', '#eaf1f8']);
    expect(dark['--color-background-surface']).toBe('#003c69');
    expect(dark['--color-text-primary']).toBe('#ffffff');
    const pale = light(['#eaf1f8', '#003c69']);
    expect(pale['--color-background-surface']).toBe('#eaf1f8');
    expect(pale['--color-text-primary']).toBe('#000000');
  });

  test("the form is the base theme's and no theme file changes it: the type, the corners and a card's shadow (D130)", () => {
    for (const theme of [createClewTheme(NEUTRAL_BRANDING), createClewTheme(custom)]) {
      expect(theme.tokens['--font-family-heading']).toContain('Raleway Variable');
      expect(theme.tokens['--font-family-body']).toMatch(/^Arial/);
      expect(theme.tokens['--text-heading-1-weight']).toBe('800');
      expect(theme.components?.button?.base).toMatchObject({ fontWeight: 'var(--text-heading-1-weight)' });
      expect(theme.tokens['--radius-container']).toBe('1rem');
      expect(theme.components?.card?.base).toMatchObject({ boxShadow: 'var(--shadow-low)' });
    }
  });

  test('the question keeps the assistant’s purple for focus where it contrasts with the card', () => {
    expect(createAskFieldTheme(NEUTRAL_BRANDING).tokens['--focus-outline-color']).toBe('light-dark(#5c0e6c, #e496f6)');
    const branding = readBranding({
      revision: 1,
      theme: { colors: { 'icon-purple': ['#ffffff', '#9dceff'] } },
    });
    expect(createAskFieldTheme(branding).tokens['--focus-outline-color']).toBe('light-dark(#1b1b1b, #9dceff)');
  });

  test('the assistant is light purple and never filled: its button, its mark, the ask pill’s edge, its rows and its badge; info is information again (D167)', () => {
    const theme = createClewTheme(NEUTRAL_BRANDING);
    const button = theme.components?.button as Record<string, Record<string, string>>;
    expect(button['variant:ai']).toMatchObject({
      backgroundColor: 'var(--color-background-purple)',
      color: 'var(--color-text-purple)',
      border: 'var(--border-width) solid var(--color-border-purple)',
    });
    const card = theme.components?.card as Record<string, Record<string, string>>;
    expect(card['variant:ai-mark']).toMatchObject({
      backgroundColor: 'var(--color-background-purple)',
      color: 'var(--color-icon-purple)',
      boxShadow: 'inset 0 0 0 1px var(--color-border-purple)',
    });
    expect(card['variant:ask']?.boxShadow).toContain('var(--color-border-purple)');
    expect(card['variant:row-ai']?.boxShadow).toBe('inset 4px 0 0 var(--color-border-purple)');
    expect(card['variant:row-info']?.boxShadow).toBe('inset 4px 0 0 var(--color-info)');
    // Kalender's "Förslag, inte bokat" is a proposal the assistant made: its badge is the purple family, not info.
    const badge = theme.components?.badge as Record<string, Record<string, string>>;
    expect(badge['variant:ai']).toEqual({
      backgroundColor: 'var(--color-background-purple)',
      color: 'var(--color-text-purple)',
      boxShadow: 'inset 0 0 0 1px var(--color-border-purple)',
    });
    const css = clewComponentCSS(NEUTRAL_BRANDING);
    for (const variant of ['ai', 'ai-mark', 'ask', 'row-ai'])
      expect(css.match(new RegExp(`\\[data-variant="${variant}"\\] \\{([^}]*)\\}`))?.[1]).not.toMatch(
        /--color-(on-)?info/,
      );
    // A category has no colour: Clew adds no mark of its own to Astryx's badges, the house included.
    expect((theme.components?.badge as Record<string, unknown>)['variant:house']).toBeUndefined();
  });

  test('a previously saved tint stays legible in each appearance and keeps the installation’s readable ink', () => {
    const branding = readBranding({
      revision: 2,
      theme: {
        colors: {
          'text-blue': ['#eeeeee', '#eeeeee'],
          'background-blue': ['#eeeeee', '#222222'],
          'text-green': ['#003311', '#112211'],
          'background-green': ['#f5fff5', '#112211'],
        },
      },
    });
    const light = resolveClewTokens(branding, 'light');
    const dark = resolveClewTokens(branding, 'dark');
    expect(light['--color-text-green']).toBe('#003311');
    expect(dark['--color-text-blue']).toBe('#eeeeee');
    for (const tokens of [light, dark]) {
      for (const hue of ['blue', 'green']) {
        const ratio = contrastRatio(tokens[`--color-text-${hue}`]!, tokens[`--color-background-${hue}`]!);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  const examples = (): Branding[] => {
    const all: Branding[] = [NEUTRAL_BRANDING, custom];
    for (const name of ['startsidan-prototype', 'sundsvall', 'clew', 'design-proposal']) {
      const file = parseThemeFile(
        JSON.parse(readFileSync(new URL(`../../themes/${name}/theme.tokens.json`, import.meta.url), 'utf8')),
      );
      if (!file.ok) throw new Error(`${name}: ${file.problems.map(p => p.message).join(' ')}`);
      all.push({ revision: 1, name: 'Clew', theme: file.theme, logo: null });
    }
    return all;
  };

  test('the assistant’s words and edge read in every example theme and both appearances, at rest, under hover and pressed (D167)', () => {
    // A colour Astryx resolves with an alpha (an overlay) laid over the ground it stands on.
    const over = (top: string, ground: string) => {
      if (top.length !== 9) return top.slice(0, 7);
      const alpha = parseInt(top.slice(7, 9), 16) / 255;
      const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
      return `#${[1, 3, 5]
        .map(at =>
          Math.round(channel(top, at) * alpha + channel(ground, at) * (1 - alpha))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`;
    };
    for (const branding of examples())
      for (const mode of ['light', 'dark'] as const) {
        const tokens = resolveClewTokens(branding, mode);
        const where = `${branding.theme?.name ?? 'Neutral'}, ${mode}`;
        const ground = tokens['--color-background-purple']!.slice(0, 7);
        for (const state of [
          ground,
          over(tokens['--color-overlay-hover']!, ground),
          over(tokens['--color-overlay-pressed']!, ground),
        ])
          expect(contrastRatio(tokens['--color-text-purple']!, state), where).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens['--color-icon-purple']!, ground), where).toBeGreaterThanOrEqual(3);
        for (const page of ['body', 'surface', 'card'])
          expect(
            contrastRatio(tokens['--color-border-purple']!, tokens[`--color-background-${page}`]!.slice(0, 7)),
            where,
          ).toBeGreaterThanOrEqual(3);
      }
  });

  test('the footer is the band in the light appearance and darker than the page in the dark one, its words, links and focus read on it in every example theme (D167 items 1 and 9)', () => {
    const luminance = (hex: string) => contrastRatio(hex, '#000000');
    for (const branding of examples()) {
      const name = branding.theme?.name ?? 'Neutral';
      const [light, band] = [resolveFooterTokens(branding, 'light'), resolveBandTokens(branding, 'light')];
      for (const token of ['--color-background-surface', '--color-text-primary', '--color-text-accent'])
        expect(light[token], `${token} in ${name}`).toBe(band[token]);
      const [dark, page] = [resolveFooterTokens(branding, 'dark'), resolveClewTokens(branding, 'dark')];
      const ground = dark['--color-background-surface']!;
      // Darker than the page, unless the page is black already: then as dark, with the line over it.
      const body = page['--color-background-body']!;
      if (luminance(body) > 1) expect(luminance(ground), `the dark footer in ${name}`).toBeLessThan(luminance(body));
      else expect(ground.toLowerCase()).toBe(body.toLowerCase());
      for (const mode of ['light', 'dark'] as const) {
        const tokens = resolveFooterTokens(branding, mode);
        const on = tokens['--color-background-surface']!;
        for (const token of ['--color-text-primary', '--color-text-secondary', '--color-text-accent'])
          expect(
            contrastRatio(tokens[token]!, on),
            `${token} on the footer in ${name}, ${mode}`,
          ).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens['--focus-outline-color']!, on), `focus in ${name}, ${mode}`).toBeGreaterThanOrEqual(
          3,
        );
      }
    }
  });

  test('a page for reading stands on the cards’ colour, which the theme file holds every word and mark to (D167 item 8)', () => {
    for (const branding of examples())
      for (const mode of ['light', 'dark'] as const) {
        const [reading, page] = [resolveReadingTokens(branding, mode), resolveClewTokens(branding, mode)];
        expect(reading['--color-background-surface']).toBe(page['--color-background-card']);
        for (const token of ['--color-text-primary', '--color-text-secondary', '--color-text-accent'])
          expect(
            contrastRatio(reading[token]!, reading['--color-background-surface']!),
            `${token} in ${branding.theme?.name ?? 'Neutral'}, ${mode}`,
          ).toBeGreaterThanOrEqual(4.5);
      }
    expect(resolveReadingTokens(NEUTRAL_BRANDING, 'light')['--color-background-surface']?.toLowerCase()).toMatch(
      /^#fff(fff)?$/,
    );
  });

  test('a status badge is a tint with its own words, readable in every example theme and both appearances (D130)', () => {
    // The hue each status variant is drawn in (`theme.ts`): its text on its ground, at text contrast (1.4.3).
    const hues = { error: 'red', warning: 'yellow', success: 'green', info: 'blue' };
    const badge = createClewTheme(NEUTRAL_BRANDING).components?.badge as Record<string, Record<string, string>>;
    for (const [variant, hue] of Object.entries(hues)) {
      expect(badge[`variant:${variant}`]).toMatchObject({
        backgroundColor: `var(--color-background-${hue})`,
        color: `var(--color-text-${hue})`,
      });
      for (const branding of examples())
        for (const mode of ['light', 'dark'] as const) {
          const tokens = resolveClewTokens(branding, mode);
          const ratio = contrastRatio(tokens[`--color-text-${hue}`]!, tokens[`--color-background-${hue}`]!);
          expect(ratio, `${variant} in ${branding.theme?.name ?? 'Neutral'}, ${mode}`).toBeGreaterThanOrEqual(4.5);
        }
    }
  });
});
