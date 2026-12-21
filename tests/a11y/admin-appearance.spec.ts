import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import {
  SITE,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  hemLine,
  hold,
  narrow,
  open,
  phone,
  reflowProblems,
  test,
  type MockApi,
} from './support';
import { savedBranding } from './branding-fixtures';

/**
 * Utseende (D98): the installation's name, theme and logo, chosen by an administrator. The name is checked at the field
 * and is at once every tab's title and the band's name. A theme file is read and checked in the
 * page, shown in both appearances and saved, and the whole app is redrawn at once; a file that does not hold names every
 * problem and saves nothing; a logo is uploaded with the name a screen reader reads. Keyboard, structure, announcements,
 * axe and reflow, at desktop, phone and 320 px.
 */
const sundsvall = readFileSync(resolve(import.meta.dirname, '../../themes/sundsvall/theme.tokens.json'));
// Astryx's FileInput names both its button and the native input it opens; a test fills the input.
const upload = (page: Page, label: string | RegExp, name: string, mimeType: string, buffer: Buffer) =>
  page
    .getByLabel(label, { exact: true })
    .and(page.locator('input[type="file"]'))
    .setInputFiles({ name, mimeType, buffer });
/**
 * Text drawn on the page, not its copy in a live region: Astryx's field status is also said through the polite region,
 * which holds the same words for a while, so an exact-text locator alone would match both.
 */
const drawn = (page: Page, text: string) =>
  page.getByRole('main').getByText(text, { exact: true }).and(page.locator(':not([aria-live])'));
const themeFile = (page: Page, buffer: Buffer) =>
  upload(page, 'Temafil', 'tema.tokens.json', 'application/json', buffer);
const accent = (page: Page) =>
  page.getByRole('main').evaluate(element => getComputedStyle(element).getPropertyValue('--color-accent'));
// The field's label carries its required mark; the dark variant's label begins with the same word.
const logoField = /^Logotyp(?! för)/;
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="#005595"/></svg>',
);

test.describe('appearance administration', () => {
  for (const [layout, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const)
    test.describe(layout, () => {
      test.use({ viewport });
      test('the page has no axe violations and every focus stop is marked, with a preview open too', async ({
        page,
        api,
      }) => {
        api.admin = true;
        await open(page, '/admin/appearance');
        await expect(page.getByRole('heading', { level: 1, name: 'Utseende' })).toBeVisible();
        await expectNoAxeViolations(page);
        await themeFile(page, sundsvall);
        // The preview is drawn in the candidate's own colours, in both appearances: axe checks their contrast as drawn.
        await expect(page.getByRole('heading', { level: 3, name: 'Mörkt läge' })).toBeVisible();
        // The field answers the file with a status that fades in (165 ms): its contrast is what it settles at.
        await expect(drawn(page, 'Temat håller: Sundsvalls kommun, 50 färger.')).toBeVisible();
        await page.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter(a => a.effect?.getComputedTiming().iterations !== Infinity)
              .map(a => a.finished.catch(() => undefined)),
          ),
        );
        await expectNoAxeViolations(page);
        const { unmarked } = await hiddenFocusStops(page);
        expect(unmarked).toEqual([]);
      });
    });

  test.describe('desktop', () => {
    test.use({ viewport: desktop });

    test('a theme file is previewed, saved, and the whole app is redrawn without a reload', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      await expect(page).toHaveTitle(`Utseende · ${SITE}`);
      // The section is marked in the administration's own panel (D126). Astryx 0.7.17 marks the row's link as the
      // current one, where it earlier marked the row.
      await expect(
        page
          .getByRole('navigation', { name: 'Administration', exact: true })
          .getByRole('link', { name: 'Utseende', exact: true }),
      ).toHaveAttribute('aria-current', 'true');
      await expect(page.getByText('Nuvarande tema: Neutral, Clews standardtema.')).toBeVisible();
      const use = page.getByRole('button', { name: 'Använd temat' });
      // Nothing to save yet: the button says so and stays a focus stop (aria-disabled, not removed).
      await expect(use).toHaveAttribute('aria-disabled', 'true');
      expect(await accent(page)).toContain('#1b1b1b');

      await themeFile(page, sundsvall);
      await expect(page.getByRole('heading', { level: 3, name: 'Ljust läge' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: 'Mörkt läge' })).toBeVisible();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Temat håller'));
      // A preview is not a save: the page itself is still Neutral.
      expect(await accent(page)).toContain('#1b1b1b');

      await use.click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Temat är sparat'));
      await expect(page.getByText(/Nuvarande tema: Sundsvalls kommun, \d+ färger\./)).toBeVisible();
      await expect.poll(() => accent(page)).toContain('#005595');
      await expect(page.getByText(/Senast ändrat av Mikael Lund/)).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: 'Ljust läge' })).toHaveCount(0);
      // The saved theme is every page's, and the next visit starts in it.
      await page
        .getByRole('navigation', { name: 'Mina sidor', exact: true })
        .getByRole('link', { name: 'Kalender', exact: true })
        .click();
      await expect(page).toHaveURL('/calendar');
      // The calendar page is a chunk of its own: its `main` is there when the chunk has loaded.
      await expect.poll(() => accent(page)).toContain('#005595');
      await page.reload();
      await expect.poll(() => accent(page)).toContain('#005595');
    });

    test('a file that does not hold names every problem, is announced, and cannot be saved', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      await themeFile(
        page,
        Buffer.from(
          JSON.stringify({
            light: { color: { $type: 'color', error: { $value: '#ff0000' }, accent: { $value: '#7fb2d9' } } },
            dark: { color: { $type: 'color' } },
          }),
        ),
      );
      const problems = page.getByRole('list', { name: 'Fel i temat' });
      await expect(problems.getByRole('listitem')).toHaveCount(2);
      await expect(problems).toContainText('error är inte en färg som ett tema kan sätta.');
      await expect(problems).toContainText('accent saknas i mörkt läge.');
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Temat kan inte användas. 2 fel hittades.'));
      await expect(page.getByRole('button', { name: 'Använd temat' })).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByRole('heading', { level: 3, name: 'Ljust läge' })).toHaveCount(0);
      await expectNoAxeViolations(page);

      await themeFile(page, Buffer.from('{ not json'));
      await expect(problems).toContainText('Filen är inte giltig JSON.');
      expect(api.appearance.theme).toBeNull();

      // The field with the error shows its focus (2.4.7). Astryx draws a FileInput's focus as its border's colour, which
      // the error holds; Clew's theme draws an inset in the error colour (`packages/ui/src/theme.ts`). Forced colours
      // paint no shadow and every border alike, so there the theme's outline, transparent until then, is what shows.
      const field = page.locator('.astryx-file-input[data-status="error"]');
      const look = () =>
        field.evaluate(async el => {
          await Promise.all(el.getAnimations().map(a => a.finished.catch(() => undefined)));
          const s = getComputedStyle(el);
          return { shadow: s.boxShadow, outline: `${s.outlineStyle} ${s.outlineWidth}`, colour: s.outlineColor };
        });
      expect((await look()).shadow).toBe('none');
      await field.getByRole('button', { name: /^Temafil/ }).focus();
      expect((await look()).shadow).toMatch(/inset/);
      expect((await look()).colour).toBe('rgba(0, 0, 0, 0)');
      await page.emulateMedia({ forcedColors: 'active' });
      expect((await look()).outline).toBe('solid 2px');
      expect((await look()).colour).not.toBe('rgba(0, 0, 0, 0)');
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      expect((await look()).outline).not.toMatch(/^solid/);
      await page.emulateMedia({ forcedColors: 'none' });
    });

    test('two colours make a theme by keyboard, and Neutral comes back with one button', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      await page.getByRole('radio', { name: 'Två färger' }).check();
      const preview = page.getByRole('button', { name: 'Förhandsvisa' });
      await expect(preview).toHaveAttribute('aria-disabled', 'true');
      await page.getByRole('textbox', { name: 'Stark färg' }).fill('blå');
      await expect(page.getByRole('main').getByText('Skriv färgen som sex hexadecimala siffror')).toBeVisible();
      await page.getByRole('textbox', { name: 'Stark färg' }).fill('#5b1f78');
      await page.getByRole('textbox', { name: 'Ljus färg' }).fill('#d7dbf2');
      await preview.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { level: 3, name: 'Ljust läge' })).toBeVisible();
      await page.getByRole('button', { name: 'Använd temat' }).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => accent(page)).toContain('#5b1f78');
      await expect(page.getByText('Nuvarande tema: Egna färger, 9 färger.')).toBeVisible();
      expect(api.appearance.theme?.colors.accent).toEqual(['#5b1f78', '#d7dbf2']);

      await page.getByRole('button', { name: 'Återställ till Neutral' }).click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('återställt till Neutral'));
      await expect.poll(() => accent(page)).toContain('#1b1b1b');
      await expect(page.getByRole('button', { name: 'Återställ till Neutral' })).toHaveCount(0);
    });

    test('the installation’s name is written by keyboard, refused at the field when it does not hold, and is at once the tab’s title and the band’s name', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      const field = page.getByRole('textbox', { name: 'Installationens namn' });
      const save = page.getByRole('button', { name: 'Spara namnet' });
      await expect(field).toHaveValue(SITE);
      // The name it has is no change: the button says so and stays a focus stop (aria-disabled, not removed).
      await expect(save).toHaveAttribute('aria-disabled', 'true');
      // An empty name is refused where it is written: the focus goes to the field, which says why.
      await field.fill('   ');
      await save.focus();
      await page.keyboard.press('Enter');
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(drawn(page, 'Skriv ett namn.')).toBeVisible();
      expect(api.appearance.name).toBe(SITE);
      // A character that turns the text's direction is refused the same way, with the server's own words (D98 item 11).
      await field.fill('Intra‮nätet');
      await save.focus();
      await page.keyboard.press('Enter');
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(
        drawn(page, 'Namnet får inte ha osynliga tecken eller tecken som vänder textens riktning.'),
      ).toBeVisible();
      expect(api.appearance.name).toBe(SITE);

      await field.fill('Intranätet Norr');
      await save.focus();
      await page.keyboard.press('Enter');
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Installationen heter nu Intranätet Norr'));
      expect(api.appearance.name).toBe('Intranätet Norr');
      await expect(page).toHaveTitle('Utseende · Intranätet Norr');
      await expect(page.getByRole('banner').getByRole('link', { name: 'Intranätet Norr' })).toHaveAttribute(
        'href',
        '/',
      );
      await expect(page.getByText(/Senast ändrat av Mikael Lund/)).toBeVisible();
      await expectNoAxeViolations(page);

      // Back to Clew's own name; the button goes with it and the focus is put in the field.
      await page.getByRole('button', { name: 'Återställ till Clew' }).click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('återställt till Clew'));
      await expect(page).toHaveTitle('Utseende · Clew');
      await expect(field).toHaveValue('Clew');
      await expect(field).toBeFocused();
      await expect(page.getByRole('button', { name: 'Återställ till Clew' })).toHaveCount(0);
    });

    test('the theme file is there to fetch: a template before anything is saved, the saved theme after', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      // A plain link to Clew's own route, not a client-side navigation.
      await expect(page.getByRole('link', { name: 'Hämta mall för temafil' })).toHaveAttribute(
        'href',
        '/api/appearance/theme-file',
      );
      Object.assign(api, savedBranding('custom'));
      await page.reload();
      await expect(page.getByRole('link', { name: 'Hämta nuvarande temafil' })).toBeVisible();
    });

    test('a logo is saved with the name a screen reader reads, shown in the band’s heading, and removed again', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      // Without a header connector the installation's own logo stands in the band's heading, the link home (D98, D130).
      const header = page.getByRole('banner').getByRole('link', { name: SITE });
      await expect(page.getByText('Ingen logotyp är vald.')).toBeVisible();
      await expect(header.getByRole('img')).toHaveCount(0);
      const save = page.getByRole('button', { name: 'Spara logotypen' });
      await expect(save).toHaveAttribute('aria-disabled', 'true');

      await upload(page, logoField, 'kommun.gif', 'image/gif', Buffer.from('GIF89a'));
      // The field itself refuses a type it does not accept, by name, and nothing is chosen.
      await expect(page.getByRole('main').getByText('”kommun.gif” är inte en tillåten filtyp')).toBeVisible();
      await upload(page, logoField, 'kommun.svg', 'image/svg+xml', svg);
      await expect(page.getByRole('main').getByText('är inte en tillåten filtyp')).toHaveCount(0);
      // An image alone is not enough: the logo needs its name.
      await expect(save).toHaveAttribute('aria-disabled', 'true');
      await page.getByRole('textbox', { name: 'Logotypens namn' }).fill('Exempelkommunen');
      await save.click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Logotypen är sparad'));
      const logo = header.getByRole('img', { name: 'Exempelkommunen', exact: true });
      await expect(logo).toBeVisible();
      await expect(logo).toHaveAttribute('src', '/api/appearance/logo/light?v=1');
      await expect(logo).toHaveJSProperty('complete', true);
      await expect(page.getByText('Nuvarande logotyp: Exempelkommunen.')).toBeVisible();
      await expectNoAxeViolations(page);

      await page.getByRole('button', { name: 'Ta bort logotypen' }).click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Logotypen är borttagen'));
      await expect(header.getByRole('img')).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: 'Logotypens namn' })).toHaveValue('');
    });

    test('without admin.appearance the server says no and the page says so', async ({ page, api }) => {
      api.admin = true;
      api.appearanceForbidden = true;
      await open(page, '/admin/appearance');
      await expect(page.getByRole('alert').filter({ hasText: 'behörighet' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Använd temat' })).toHaveCount(0);
    });

    test('the sign-in page is drawn in the saved theme, before anyone has signed in', async ({ page, api }) => {
      Object.assign(api, savedBranding('custom'));
      api.signedIn = false;
      await page.goto('/login');
      // The sign-in page is headed by the installation's own name (WA-L6).
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE);
      await expect(page).toHaveTitle(`Logga in · ${SITE}`);
      expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--color-accent'))).toContain(
        '#5b1f78',
      );
    });
  });

  test.describe('a company of its own look (D169)', () => {
    test.use({ viewport: desktop });
    const company = (unitId: string, unitLabel: string) => ({
      unitId,
      unitLabel,
      revision: 0,
      theme: null,
      logo: null,
      updatedAt: null,
      updatedBy: null,
    });
    const two = () => [company('unit-energi', 'Energibolaget'), company('unit-kommun', 'Kommunen')];
    const picker = (page: Page) => page.getByRole('combobox', { name: 'Gäller för' });
    const ownCopy = (page: Page) => page.evaluate(() => sessionStorage.getItem('clew:appearance:own'));
    const signInAtEnergyCompany = (api: MockApi) => {
      const [energi, kommun] = two();
      api.companyAppearances = [
        { ...energi!, revision: 1, theme: savedBranding('sundsvall').appearance.theme },
        kommun!,
      ];
      api.company = 'unit-energi';
    };

    test('a directory of one tree has no choice; one of several chooses by keyboard and the address holds it', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/appearance');
      await expect(page.getByRole('textbox', { name: 'Installationens namn' })).toBeVisible();
      await expect(picker(page)).toHaveCount(0);

      api.companyAppearances = two();
      await page.reload();
      await expect(picker(page)).toContainText('Hela installationen');
      await picker(page).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('option', { name: 'Energibolaget' })).toBeVisible();
      await expectNoAxeViolations(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/admin/appearance?company=unit-energi');
      await expect(picker(page)).toBeFocused();
      await expect(picker(page)).toContainText('Energibolaget');
      // The name is the installation's alone, and what the company lacks is said to be the installation's.
      await expect(page.getByRole('textbox', { name: 'Installationens namn' })).toHaveCount(0);
      await expect(
        page.getByText('Inget eget tema. Installationens tema används: Neutral, Clews standardtema.'),
      ).toBeVisible();
      await expectNoAxeViolations(page);
      await page.goBack();
      await expect(page.getByRole('textbox', { name: 'Installationens namn' })).toBeVisible();
    });

    test("a company's theme and logo redraw the pages of its own people and nobody else's", async ({ page, api }) => {
      api.admin = true;
      api.companyAppearances = two();
      api.company = 'unit-kommun';
      await open(page, '/admin/appearance?company=unit-energi');
      await themeFile(page, sundsvall);
      await page.getByRole('button', { name: 'Använd temat' }).click();
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Temat är sparat och gäller nu för alla i Energibolaget.'));
      await expect(page.getByText(/Nuvarande tema: Sundsvalls kommun, \d+ färger\./)).toBeVisible();
      // The administrator works in the other company, so their own pages keep the installation's look.
      expect(await accent(page)).toContain('#1b1b1b');

      api.company = 'unit-energi';
      await page.reload();
      await expect.poll(() => accent(page)).toContain('#005595');
      await upload(page, logoField, 'bolaget.svg', 'image/svg+xml', svg);
      await page.getByRole('textbox', { name: 'Logotypens namn' }).fill('Energibolaget');
      await page.getByRole('button', { name: 'Spara logotypen' }).click();
      const logo = page.getByRole('banner').getByRole('img', { name: 'Energibolaget', exact: true });
      await expect(logo).toHaveAttribute('src', '/api/appearance/companies/unit-energi/logo/light?v=2');
      await expect(logo).toHaveJSProperty('complete', true);

      // Given back, the installation's applies again at once.
      await page.getByRole('button', { name: 'Använd installationens tema' }).click();
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Energibolaget har nu installationens tema.'));
      await expect.poll(() => accent(page)).toContain('#1b1b1b');
    });

    test('the sign-in page has the installation’s look, whatever company was signed in last', async ({ page, api }) => {
      signInAtEnergyCompany(api);
      await open(page, '/');
      await expect.poll(() => accent(page)).toContain('#005595');
      // A company's look is kept for this tab alone. What the browser keeps for the next visit, which may be anyone's,
      // holds none of it: a person who closes the browser without signing out leaves no trace of where they work.
      const keptIn = (where: 'localStorage' | 'sessionStorage', key: string) =>
        page.evaluate(([w, k]) => window[w as 'localStorage'].getItem(k as string), [where, key]);
      expect(await keptIn('sessionStorage', 'clew:appearance:own')).toContain('#005595');
      expect((await keptIn('localStorage', 'clew:appearance')) ?? '').not.toContain('#005595');
      // It keeps a mark that the last person's look was a company's, so their next tab waits for it.
      expect(await keptIn('localStorage', 'clew:appearance:own-seen')).toBe('1');
      // The cookie is still live on a direct visit to /login. Only the public endpoint belongs here.
      api.appearance.theme = savedBranding('custom').appearance.theme;
      const bodyAccent = () => page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--color-accent'));
      await open(page, '/login');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE);
      await expect.poll(bodyAccent).toContain('#5b1f78');
      expect(await ownCopy(page)).toBeNull();
      // The same at an address of the app, where the sign-in page stands in the page's place, and nothing is kept.
      api.signedIn = false;
      await page.goto('/calendar');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE);
      await expect.poll(bodyAccent).toContain('#5b1f78');
      expect(await keptIn('sessionStorage', 'clew:appearance:own')).toBeNull();
      // The sign-in page says nothing of who comes next, so the mark stays; a person with the installation's look ends it.
      expect(await keptIn('localStorage', 'clew:appearance:own-seen')).toBe('1');
      api.signedIn = true;
      api.company = 'unit-kommun';
      await open(page, '/');
      await expect.poll(() => keptIn('localStorage', 'clew:appearance:own-seen')).toBeNull();
      expect(await accent(page)).toContain('#5b1f78');
    });

    test('a slow first answer can still colour the page after the first frame', async ({ page, api }) => {
      signInAtEnergyCompany(api);
      const release = await hold(page, '**/api/appearance/mine');
      let requests = 0;
      page.on('request', request => {
        if (request.url().endsWith('/api/appearance/mine')) requests++;
      });
      await page.goto('/');
      await expect(hemLine(page)).toBeVisible();
      expect(await accent(page)).toContain('#1b1b1b');
      release();
      await expect.poll(() => accent(page)).toContain('#005595');
      expect(requests).toBe(1);
    });

    test('a transient 503 on a first visit is retried and the company theme is drawn without a reload', async ({
      page,
      api,
    }) => {
      signInAtEnergyCompany(api);
      await page.route('**/api/appearance/mine', route => route.fulfill({ status: 503 }), { times: 1 });
      await page.goto('/');
      await expect.poll(() => accent(page)).toContain('#005595');
      expect(await ownCopy(page)).toContain('#005595');
    });

    test('a personal response from a different session never reaches the page or the tab cache', async ({
      page,
      api,
    }) => {
      const { appearance } = savedBranding('sundsvall');
      await page.route('**/api/appearance/mine', route =>
        route.fulfill({
          json: { ...appearance, personal: true, sessionKey: 'previous', policyVersion: api.policyVersion },
        }),
      );
      await open(page, '/');
      expect(await accent(page)).toContain('#1b1b1b');
      await expect(page.getByRole('banner').getByRole('img', { name: appearance.logo!.alt })).toHaveCount(0);
      expect(await ownCopy(page)).toBeNull();
    });

    for (const change of ['sessionKey', 'policyVersion'] as const) {
      test(`a saved company look survives an outage only with the same ${change}`, async ({ page, api }) => {
        signInAtEnergyCompany(api);
        await open(page, '/');
        await expect.poll(() => accent(page)).toContain('#005595');
        await page.route('**/api/appearance/mine', route => route.fulfill({ status: 503 }));
        await open(page, '/');
        expect(await accent(page)).toContain('#005595');
        api[change] = 'replacement';
        api.company = 'unit-kommun';
        await open(page, '/');
        expect(await accent(page)).toContain('#1b1b1b');
        expect(await ownCopy(page)).toBeNull();
      });
    }

    test('a session ending restores the installation immediately and a late response cannot put the company back', async ({
      page,
      api,
    }) => {
      signInAtEnergyCompany(api);
      api.appearance.theme = savedBranding('custom').appearance.theme;
      await open(page, '/');
      const release = await hold(page, '**/api/appearance/mine');
      const response = page.waitForResponse('**/api/appearance/mine');
      await page.reload();
      await expect(hemLine(page)).toBeVisible();
      await expect.poll(() => accent(page)).toContain('#005595');
      await page.evaluate(() => window.dispatchEvent(new Event('clew-session-ended')));
      await expect(page.getByRole('link', { name: 'Logga in igen' })).toBeVisible();
      await expect.poll(() => accent(page)).toContain('#5b1f78');
      release();
      await (await response).finished();
      await page.waitForLoadState('networkidle');
      expect(await accent(page)).toContain('#5b1f78');
      expect(await ownCopy(page)).toBeNull();
    });

    test('a failed company list never offers installation-wide changes at a company address', async ({ page, api }) => {
      api.admin = true;
      api.companyAppearances = two();
      const url = '/admin/appearance?company=unit-energi';
      const list = '**/api/admin/appearance/companies';
      await page.route(list, route => route.fulfill({ status: 503, json: { error: 'Företagen kunde inte läsas.' } }));
      await page.goto(url);
      await expect(page.getByRole('alert')).toHaveText('Företagen kunde inte läsas.');
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('textbox', { name: 'Installationens namn' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Använd temat' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Spara logotypen' })).toHaveCount(0);
      await page.setViewportSize(narrow);
      await expectNoAxeViolations(page);
      expect(await reflowProblems(page)).toEqual([]);
      await page.unroute(list);
      await page.getByRole('button', { name: 'Försök igen' }).focus();
      await page.keyboard.press('Enter');
      await expect(picker(page)).toContainText('Energibolaget');
      await themeFile(page, sundsvall);
      await page.getByRole('button', { name: 'Använd temat' }).click();
      await expect(page.getByText(/Nuvarande tema: Sundsvalls kommun/)).toBeVisible();
      expect(api.companyAppearances[0]?.theme?.name).toBe('Sundsvalls kommun');
      expect(api.appearance.revision).toBe(0);
    });

    test('a company the address names and the directory does not hold is the installation’s page, at its own address', async ({
      page,
      api,
    }) => {
      api.admin = true;
      api.companyAppearances = two();
      await open(page, '/admin/appearance?company=unit-nedlagd');
      await expect(page).toHaveURL('/admin/appearance');
      await expect(picker(page)).toContainText('Hela installationen');
      await expect(page.getByRole('textbox', { name: 'Installationens namn' })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('the page of a company reflows at 320 px', async ({ page, api }) => {
      api.admin = true;
      api.companyAppearances = [company('unit-energi', 'Energi- och vattenbolaget i Exempelkommunen AB'), two()[1]!];
      await page.setViewportSize(narrow);
      await open(page, '/admin/appearance?company=unit-energi');
      await expect(picker(page)).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);
    });
  });

  test.describe('1.4.10 reflow', () => {
    test('the page reflows at 320 px, with a preview and a refusal open', async ({ page, api }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await open(page, '/admin/appearance');
      await themeFile(page, sundsvall);
      await expect(page.getByRole('heading', { level: 3, name: 'Mörkt läge' })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await themeFile(page, Buffer.from('{}'));
      await expect(page.getByRole('list', { name: 'Fel i temat' })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      // A long name refused at its field reflows too.
      await page.getByRole('textbox', { name: 'Installationens namn' }).fill('Medarbetarwebben '.repeat(4));
      await page.getByRole('button', { name: 'Spara namnet' }).click();
      await expect(drawn(page, 'Namnet får vara högst 60 tecken.')).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
  });
});
