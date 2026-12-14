import {
  SITE,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  focused,
  hiddenFocusStops,
  narrow,
  open,
  phone,
  reflowProblems,
  test,
} from './support';
import { checkReport, connectorDetail } from './data';

/**
 * A connector that declares the settings an administrator fills in (D167): an address and a key that belongs to it. The
 * mock keeps what was saved and answers a save as the connector would: the key `fel` is refused at its field, any other
 * is applied; without a key nothing is handed over.
 */
async function withSettings(page: import('@playwright/test').Page, base: import('@clew/contracts').ConnectorSummary) {
  const state = { version: base.version, url: null as string | null, key: false, at: '2026-11-04T07:00:00.000Z' };
  const sent: unknown[] = [];
  let health: import('@clew/contracts').ConnectorHealth = { status: 'settings-missing', at: state.at };
  const detail = (): import('@clew/contracts').ConnectorDetail => ({
    ...connectorDetail({ ...base, version: state.version, health }),
    settings: [
      {
        key: 'source.url',
        kind: 'url',
        label: 'Källans adress',
        description: 'Adressen till källans API.',
        required: true,
        value: state.url,
        set: !!state.url,
        changedAt: state.url ? state.at : null,
      },
      {
        key: 'source.key',
        kind: 'secret',
        label: 'Källans nyckel',
        required: true,
        value: null,
        set: state.key,
        changedAt: state.key ? state.at : null,
      },
    ],
  });
  await page.route(`**/api/admin/connectors/${base.id}`, route =>
    route.request().method() === 'GET' ? route.fulfill({ json: detail() }) : route.fallback(),
  );
  await page.route(`**/api/admin/connectors/${base.id}/settings`, route => {
    const body = route.request().postDataJSON() as { version: number; values: Record<string, string | null> };
    sent.push(body);
    if ('source.url' in body.values) state.url = body.values['source.url'] ?? null;
    const key = body.values['source.key'];
    if (key) state.key = true;
    if (Object.keys(body.values).length) state.version += 1;
    const refused = key === 'fel';
    const outcome =
      !state.url || !state.key
        ? { state: 'missing', problems: [] }
        : refused
          ? { state: 'refused', problems: [{ key: 'source.key', message: 'Källan godtar inte nyckeln.' }] }
          : { state: 'applied', problems: [] };
    health =
      outcome.state === 'applied'
        ? { status: 'ok', at: state.at }
        : outcome.state === 'refused'
          ? { status: 'settings-refused', at: state.at, detail: 'source.key' }
          : { status: 'settings-missing', at: state.at };
    return route.fulfill({ json: { connector: detail(), outcome } });
  });
  return { sent, detail };
}

/**
 * Administration (D23): the connectors list, the add dialog, one connector's tabs and the remove confirmation, as an
 * administrator sees them. Keyboard, structure, announcements, axe and reflow, at desktop, phone and 320 px.
 */
/** A section of a connector: a tab on desktop, an item in the "Visa" menu on a phone, the same panel either way. */
async function pickSection(page: import('@playwright/test').Page, name: string) {
  const tab = page.getByRole('tab', { name });
  if (await tab.count()) {
    await tab.click();
    return page.getByRole('tabpanel', { name });
  }
  await page.getByRole('button', { name: /^Visa: / }).click();
  await page.getByRole('menuitem', { name }).click();
  return page.getByRole('region', { name });
}
/**
 * A section's link in the administration's own panel (D126). Astryx 0.7.17 marks the row's link as the current one,
 * where it earlier marked the row.
 */
const sectionLink = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('navigation', { name: 'Administration', exact: true }).getByRole('link', { name, exact: true });
const routes = [
  ['the connectors list', '/admin/connectors'],
  ['a bundled connector', '/admin/connectors/calendar'],
  ['a remote connector', '/admin/connectors/finance'],
  ['a remote connector that is down', '/admin/connectors/hello'],
] as const;

test.describe('administration', () => {
  test('an untested connector has no check time alongside a connector with measured health', async ({ page, api }) => {
    api.admin = true;
    const draft = api.connectors.find(c => c.id === 'hello')!;
    draft.state = 'draft';
    draft.health = { status: 'untested', at: new Date(0).toISOString() };
    await open(page, '/admin/connectors');
    const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: draft.source, exact: true }) });
    await expect(row).toContainText('Inte kontrollerad');
    await expect(row).not.toContainText('1970');
    const checked = page.getByRole('row').filter({ hasText: 'Ekonomisystemet' });
    await expect(checked.locator('time')).toHaveCount(1);
  });

  for (const [layout, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const)
    test.describe(layout, () => {
      test.use({ viewport });
      for (const [name, path] of routes)
        test(`${name} has no axe violations`, async ({ page, api }) => {
          api.admin = true;
          await open(page, path);
          await expectNoAxeViolations(page);
        });
      test('every tab of a connector has no axe violations', async ({ page, api }) => {
        api.admin = true;
        await open(page, '/admin/connectors/finance');
        for (const tab of ['Funktioner', 'Områden', 'Vem ser det', 'Historik']) {
          await expect(await pickSection(page, tab)).toBeVisible();
          await expectNoAxeViolations(page);
        }
      });
    });

  test.describe('desktop', () => {
    test.use({ viewport: desktop });
    test('"Ger sidhuvudet" is a switch on a connector that declares a header capability, and the status line says so (D88)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors/finance');
      await expect(page.getByText('Kan ge sidhuvudet', { exact: true })).toBeVisible();
      await pickSection(page, 'Områden');
      const toggle = page.getByRole('switch', { name: 'Ger sidhuvudet', exact: true });
      await expect(toggle).toBeEnabled();
      let sent: unknown;
      await page.route('**/api/admin/connectors/finance', async route => {
        if (route.request().method() === 'PATCH') sent = route.request().postDataJSON();
        await route.fallback();
      });
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(
        page.getByRole('region', { name: 'Aviseringar' }).getByText('Anslutningen ger sidhuvudet nu.'),
      ).toBeVisible();
      expect(sent).toEqual({ header: true, version: 1 });
      await expect(toggle).toBeChecked();
      await expectNoAxeViolations(page);
      // The status line in the page's head says so on the next visit; the other connectors no longer hold it.
      await open(page, '/admin/connectors/finance');
      await expect(page.getByText('Kan ge sidhuvudet', { exact: true })).toHaveCount(0);
      await expect(page.getByText('Ja', { exact: true })).toHaveCount(2);
      // A connector without a header capability has the switch, disabled, and says why in its status line.
      await open(page, '/admin/connectors/hr');
      await expect(page.getByText('Anslutningen kan inte ge sidhuvudet', { exact: true })).toBeVisible();
      await pickSection(page, 'Områden');
      await expect(page.getByRole('switch', { name: 'Ger sidhuvudet', exact: true })).toBeDisabled();
    });
    test('a connection with the assistants profile has the switch that lets its assistants be consulted without asking first: reached and switched by keyboard, its state and what it changed said, off by default (D177 item 9)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      // The HR system's connection as a connection with the assistants profile: the server answers the switch, off.
      api.connectors = api.connectors.map(c => (c.id === 'hr' ? { ...c, consultUnasked: false } : c));
      await open(page, '/admin/connectors/hr');
      const panel = await pickSection(page, 'Funktioner');
      const consult = panel.getByRole('switch', { name: 'Assistenter får rådfrågas utan att fråga först' });
      await expect(consult).not.toBeChecked();
      await expect(consult).toHaveAccessibleDescription(/personen tillfrågas varje gång/);
      await expectNoAxeViolations(page);
      let sent: unknown;
      await page.route('**/api/admin/connectors/hr', async route => {
        if (route.request().method() === 'PATCH') sent = route.request().postDataJSON();
        await route.fallback();
      });
      // Reached by Tab from the switch before it, and switched with Space.
      await panel.getByRole('switch', { name: 'Erbjud assistenten' }).focus();
      await page.keyboard.press('Tab');
      await expect(consult).toBeFocused();
      await page.keyboard.press('Space');
      await expect(
        page
          .getByRole('region', { name: 'Aviseringar' })
          .getByText('Assistenten frågar nu systemets assistenter utan att fråga personen först.'),
      ).toBeVisible();
      expect(sent).toEqual({ consultUnasked: true, version: 1 });
      await expect(consult).toBeChecked();
      await expectNoAxeViolations(page);
      // Kept: the next visit shows it on, and switching it off again is said too.
      await open(page, '/admin/connectors/hr');
      const again = (await pickSection(page, 'Funktioner')).getByRole('switch', {
        name: 'Assistenter får rådfrågas utan att fråga först',
      });
      await expect(again).toBeChecked();
      await again.focus();
      await page.keyboard.press('Space');
      await expect(
        page
          .getByRole('region', { name: 'Aviseringar' })
          .getByText('Assistenten frågar nu personen innan en fråga skickas till systemets assistenter.'),
      ).toBeVisible();
      await expect(again).not.toBeChecked();
      // A connection without the assistants profile has no such switch.
      await open(page, '/admin/connectors/finance');
      await expect(
        (await pickSection(page, 'Funktioner')).getByRole('switch', {
          name: 'Assistenter får rådfrågas utan att fråga först',
        }),
      ).toHaveCount(0);
    });
    test('a connection whose long answers may be kept as a table has the switch "Svar får räknas på": switched by keyboard, what it changed said, absent where the server offers no choice (D176 item 5)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      // The HR system's connection as one the server says has the choice, off.
      api.connectors = api.connectors.map(c => (c.id === 'hr' ? { ...c, computeOn: false } : c));
      await open(page, '/admin/connectors/hr');
      const panel = await pickSection(page, 'Funktioner');
      const compute = panel.getByRole('switch', { name: 'Svar får räknas på' });
      await expect(compute).not.toBeChecked();
      await expect(compute).toHaveAccessibleDescription(/Av: assistenten får bara de första raderna\./);
      await expectNoAxeViolations(page);
      let sent: unknown;
      await page.route('**/api/admin/connectors/hr', async route => {
        if (route.request().method() === 'PATCH') sent = route.request().postDataJSON();
        await route.fallback();
      });
      await compute.focus();
      await page.keyboard.press('Space');
      await expect(
        page.getByRole('region', { name: 'Aviseringar' }).getByText('Svar från systemet får nu räknas på.'),
      ).toBeVisible();
      expect(sent).toEqual({ computeOn: true, version: 1 });
      await expect(compute).toBeChecked();
      await page.keyboard.press('Space');
      await expect(
        page.getByRole('region', { name: 'Aviseringar' }).getByText('Svar från systemet räknas inte längre på.'),
      ).toBeVisible();
      await expect(compute).not.toBeChecked();
      // A connection the server offers no choice for has no such switch.
      await open(page, '/admin/connectors/finance');
      await expect(
        (await pickSection(page, 'Funktioner')).getByRole('switch', { name: 'Svar får räknas på' }),
      ).toHaveCount(0);
    });
    test('an action the connection says can always be undone has the switch "Får utföras av assistenten", per action: switched by keyboard, what it changed said; an action that cannot be undone says why and has none (D176 item 8)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      // The HR system's connection as the server would answer it: "Godkänn valda" declares its undo, off; "Avslå valda" does not.
      const hr = api.connectors.find(c => c.id === 'hr')!;
      let kinds: string[] = [];
      let on = false,
        version = hr.version,
        sent: unknown;
      const detail = () => {
        const d = connectorDetail({ ...hr, version });
        return {
          ...d,
          capabilities: [
            ...d.capabilities.map(x => (x.name === 'hr.approve' ? { ...x, alone: { on, minutes: 10, kinds } } : x)),
            {
              name: 'hr.reject',
              kind: 'execute' as const,
              title: 'Avslå valda',
              description: 'Avslår raderna.',
              model: false,
              roles: ['manager' as const],
              enabled: true,
              tool: false,
              menu: null,
            },
          ],
        };
      };
      await page.route('**/api/admin/connectors/hr', async route => {
        const method = route.request().method();
        if (method === 'PATCH') {
          sent = route.request().postDataJSON();
          const patch = route.request().postDataJSON();
          if (patch.alone) on = patch.alone['hr.approve'];
          if (patch.mandateKinds) kinds = patch.mandateKinds['hr.approve'];
          version += 1;
        }
        if (method === 'GET' || method === 'PATCH') return route.fulfill({ json: detail() });
        return route.fallback();
      });
      await open(page, '/admin/connectors/hr');
      await expect(await pickSection(page, 'Funktioner')).toBeVisible();
      // Found on the page, so the same list is found when the page narrows to a phone's layout below.
      const actions = page.getByRole('list', { name: 'Får utföras av assistenten' });
      const alone = actions.getByRole('switch', { name: 'Godkänn valda får utföras av assistenten' });
      await expect(alone).not.toBeChecked();
      await expect(actions).toContainText('Personen kan ångra åtgärden i 10 minuter.');
      // The action that cannot be undone says so, and has no switch: the list's one switch is the other action's.
      await expect(actions).toContainText('Kan inte ångras, och utförs därför bara av en person.');
      await expect(actions.getByRole('switch')).toHaveCount(1);
      await expectNoAxeViolations(page);
      await alone.focus();
      await page.keyboard.press('Space');
      await expect(
        page
          .getByRole('region', { name: 'Aviseringar' })
          .getByText('Delegering tillåts för Godkänn valda. Personen behöver fortfarande bekräfta.'),
      ).toBeVisible();
      expect(sent).toEqual({ alone: { 'hr.approve': true }, version: hr.version });
      await expect(alone).toBeChecked();
      await expect(alone).toBeFocused();
      const once = actions.getByRole('switch', { name: 'En gång · Godkänn valda' });
      await once.focus();
      await page.keyboard.press('Space');
      await expect(once).toBeChecked();
      expect(sent).toEqual({ mandateKinds: { 'hr.approve': ['once'] }, version: hr.version + 1 });
      await expectNoAxeViolations(page);
      await page.setViewportSize(narrow);
      expect(await reflowProblems(page, actions)).toEqual([]);
      await page.setViewportSize(desktop);
      await alone.focus();
      await page.keyboard.press('Space');
      await expect(
        page.getByRole('region', { name: 'Aviseringar' }).getByText('Delegering är avstängd för Godkänn valda.'),
      ).toBeVisible();
      expect(sent).toEqual({ alone: { 'hr.approve': false }, version: hr.version + 2 });
      await expect(alone).not.toBeChecked();
      await expectNoAxeViolations(page);
      // At 320 px the list reflows.
      await page.setViewportSize(narrow);
      expect(await reflowProblems(page, actions)).toEqual([]);
    });
    test('a change to a connector saved since the page was read is refused in an alert, and the page shows it as it now is (DE-M5)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors/finance');
      const panel = await pickSection(page, 'Områden');
      const scan = panel.getByRole('switch', { name: 'Skicka ärenden' });
      await expect(scan).toBeChecked();
      // Another administrator switches the cards off meanwhile; this page still shows them on.
      api.connectors = api.connectors.map(c =>
        c.id === 'finance' ? { ...c, scanEnabled: false, version: c.version + 1 } : c,
      );
      const header = panel.getByRole('switch', { name: 'Ger sidhuvudet', exact: true });
      await header.focus();
      await page.keyboard.press('Space');
      await expect(
        page.getByRole('alert').filter({ hasText: 'Anslutningen har ändrats sedan du öppnade den.' }),
      ).toBeVisible();
      // Read again: the other administrator's change shows, and this one was not made.
      await expect(scan).not.toBeChecked();
      await expect(header).not.toBeChecked();
      expect(api.connectors.find(c => c.id === 'finance')!.header).toBe(false);
      await expect(header).toBeFocused();
      await expectNoAxeViolations(page);
    });
    test("a change refused because the connector was saved since says so in the list page's toast and leaves the switch as it now is (DE-M5)", async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors');
      const toggle = page.getByRole('switch', { name: 'Personalsystemet på' });
      await expect(toggle).toBeChecked();
      // Another administrator changes the connector meanwhile; this page still shows the version it read.
      api.connectors = api.connectors.map(c => (c.id === 'hr' ? { ...c, version: c.version + 1 } : c));
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Anslutningen har ändrats sedan du öppnade den.'));
      await expect(toggle).toBeChecked();
      expect(api.connectors.find(c => c.id === 'hr')!.state).toBe('enabled');
      expect((await focused(page)).tag).toBe('input');
      await expect(toggle).toBeFocused();
    });
    test('the add dialog says that the draft was changed since, shows it as it now is, and switches it on when tried again (DE-M5)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors');
      await page.getByRole('button', { name: 'Anslut system' }).click();
      const dialog = page.getByRole('dialog', { name: 'Anslut system' });
      await dialog.getByRole('textbox', { name: /^Id/ }).fill('nytt');
      await dialog.getByRole('textbox', { name: /^Adress/ }).fill('http://nytt:4010');
      await dialog.getByLabel(/Delad nyckel/).fill('en-tillräckligt-lång-nyckel');
      await dialog.getByRole('button', { name: 'Kontrollera' }).click();
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      await expect(dialog.getByRole('heading', { level: 3, name: 'Aktivera' })).toBeFocused();
      // Another administrator changes the draft while this dialog is open.
      api.connectors = api.connectors.map(c => (c.id === 'nytt' ? { ...c, version: c.version + 1 } : c));
      const enable = dialog.getByRole('button', { name: 'Slå på' });
      await enable.focus();
      await page.keyboard.press('Enter');
      await expect(
        dialog.getByRole('alert').filter({ hasText: 'Anslutningen har ändrats sedan du öppnade den.' }),
      ).toBeVisible();
      expect(api.connectors.find(c => c.id === 'nytt')!.state).toBe('draft');
      await expect(dialog).toBeVisible();
      await expectNoAxeViolations(page);
      // The dialog read the draft again, so trying again is made on the version it now shows.
      await enable.focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      expect(api.connectors.find(c => c.id === 'nytt')!.state).toBe('enabled');
    });
    test('a person without the grant sees no data and one way back', async ({ page, api: _ }) => {
      await page.goto('/admin/connectors');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Du saknar behörighet till administrationen' }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Till startsidan' })).toBeVisible();
      await expectNoAxeViolations(page);
    });
    test('the entry point shows only to an administrator', async ({ page, api }) => {
      const rail = page.getByRole('navigation', { name: 'Mina sidor', exact: true });
      await open(page, '/');
      await expect(rail.getByRole('link', { name: 'Administration', exact: true })).toHaveCount(0);
      api.admin = true;
      await open(page, '/');
      await expect(rail.getByRole('link', { name: 'Administration', exact: true })).toBeVisible();
    });
    test('the one link among the pages opens the first section, and the administration’s own panel changes the page and keeps the pages’ row (D126, D130)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/');
      const rail = page.getByRole('navigation', { name: 'Mina sidor', exact: true });
      // The sections are not pages of the row: the row has one link, the administration lists them itself.
      await expect(rail.getByRole('link', { name: 'Modeller', exact: true })).toHaveCount(0);
      await rail.getByRole('link', { name: 'Administration', exact: true }).click();
      // `/admin` gives way to the first section, so Back does not return to a page that only moves on.
      await expect(page).toHaveURL('/admin/connectors');
      await expect(page.getByRole('heading', { level: 1, name: 'Anslutna system' })).toBeVisible();
      const sections = page.getByRole('navigation', { name: 'Administration', exact: true });
      await expect(sections.getByRole('heading', { level: 2, name: 'Administration' })).toBeVisible();
      await expect(sectionLink(page, 'Anslutna system')).toHaveAttribute('aria-current', 'true');
      await expect(rail.getByRole('link', { name: 'Min AI', exact: true })).toBeVisible();
      await expect(rail.getByRole('link', { name: 'Kalender', exact: true })).toBeVisible();
      await expect(rail.getByRole('link', { name: 'Administration', exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await sections.getByRole('link', { name: 'Modeller', exact: true }).click();
      await expect(page).toHaveURL('/admin/models');
      await expect(page.getByRole('heading', { level: 1, name: 'Modeller' })).toBeVisible();
      await expect(rail.getByRole('link', { name: 'Min AI', exact: true })).toBeVisible();
      await expect(sectionLink(page, 'Modeller')).toHaveAttribute('aria-current', 'true');
      await expectNoAxeViolations(page);
      // A thing in a section keeps the section marked and has the way back to it above its title.
      await open(page, '/admin/connectors/finance');
      await expect(sectionLink(page, 'Anslutna system')).toHaveAttribute('aria-current', 'true');
      // The way back stands in the page's head, after the panel's row of the same name.
      await page.getByRole('main').getByRole('link', { name: 'Anslutna system', exact: true }).last().click();
      await expect(page).toHaveURL('/admin/connectors');
    });
    test('the list is in registration order with each system’s colour named; the area chip names the area (D71)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors');
      const table = page.getByRole('table');
      const names = await table.getByRole('link').allTextContents();
      expect(names).toEqual(['Personalsystemet', 'Ekonomisystemet', 'Hello', 'SupportManagement', 'Kalendern']);
      await expect(table.getByRole('img', { name: 'Färg blågrön, 1:a anslutna systemet' })).toBeVisible();
      await expect(table.getByRole('img', { name: 'Färg lila, 2:a anslutna systemet' })).toBeVisible();
      await expect(table.getByRole('img', { name: 'Vit, Clews egen' })).toBeVisible();
      // One wording for whose a source is (labels.ts): the installation's name keeps its capitals mid-line.
      await expect(table.getByText(`calendar · egen i ${SITE}`, { exact: true })).toBeVisible();
      await expect(table.getByText(/Clews egen ·|· Clews egen/)).toHaveCount(0);
      await open(page, '/admin/connectors/calendar');
      // The page's line says whose it is first, so it keeps its capital; the protocol follows, lowered.
      await expect(page.getByText(`Egen i ${SITE} · protokoll 1`, { exact: true })).toBeVisible();
      await expect(page.getByText(`Körs i ${SITE}`, { exact: true })).toBeVisible();
      await open(page, '/admin/connectors/finance');
      await expect(page.getByRole('img', { name: 'Färg lila, 2:a anslutna systemet' })).toBeVisible();
      await expect(
        page.getByText('2:a anslutna systemet · färg lila · direkt från källan · protokoll 1'),
      ).toBeVisible();
      const areas = (await pickSection(page, 'Områden')).getByRole('list', { name: 'Områden' });
      await expect(areas.getByRole('listitem').first()).toContainText('Budget');
      await expectNoAxeViolations(page);
    });
    test('"Visa nyckeltalet" switches an area\'s figure on Hem per area, says so aloud and keeps focus (D54)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors/finance');
      const areas = (await pickSection(page, 'Områden')).getByRole('list', { name: 'Områden' });
      const row = areas.getByRole('listitem').filter({ hasText: 'Budget' });
      const toggle = row.getByRole('switch', { name: 'Visa nyckeltalet' });
      await expect(toggle).toBeChecked();
      await expect(row.getByText(/nyckeltalet är en ruta på Hem/)).toBeVisible();
      await expectNoAxeViolations(page);
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(toggle).not.toBeChecked();
      await expect.poll(() => api.figuresOff).toEqual(['finance']);
      await expect(
        page.getByRole('region', { name: 'Aviseringar' }).getByText('Nyckeltalet för Budget visas inte längre på Hem.'),
      ).toBeVisible();
      await expect(row.getByText(/nyckeltalet visas inte/)).toBeVisible();
      await expect(toggle).toBeFocused();
      await toggle.click();
      await expect.poll(() => api.figuresOff).toEqual([]);
    });
    test('a connector that declares settings is filled in under Inställningar: a key never comes back, and the system’s answer stands at its field and is spoken (D167)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      const { sent } = await withSettings(
        page,
        api.connectors.find(c => c.id === 'hr')!,
      );
      await open(page, '/admin/connectors/hr');
      // The page says what is missing, by the settings' own labels, and where to fill it in.
      await expect(page.getByText('Fyll i Källans adress, Källans nyckel under Inställningar.')).toBeVisible();
      const panel = await pickSection(page, 'Inställningar');
      const address = panel.getByRole('textbox', { name: /^Källans adress/ });
      const key = panel.getByLabel(/^Källans nyckel/);
      await expect(address).toHaveAttribute('aria-required', 'true');
      await expect(key).toHaveAttribute('type', 'password');
      await expectNoAxeViolations(page);
      // Keyboard alone: the address, the key, the button.
      await address.focus();
      await page.keyboard.type('https://kalla.example.se/api');
      await page.keyboard.press('Tab');
      await expect(key).toBeFocused();
      await page.keyboard.type('fel');
      await page.keyboard.press('Tab');
      const save = panel.getByRole('button', { name: 'Spara inställningar' });
      await expect(save).toBeFocused();
      await page.keyboard.press('Enter');
      // The refusal is the system's own words at the field it is about, and the save says so aloud.
      await expect(
        page
          .getByRole('region', { name: 'Aviseringar' })
          .getByText('Sparat, men Personalsystemet godtar inte inställningarna. Se vad som behöver rättas.'),
      ).toBeVisible();
      await expect(panel.getByText('Källan godtar inte nyckeln.')).toBeVisible();
      await expect(key).toHaveAttribute('aria-invalid', 'true');
      expect(sent).toEqual([
        { version: 1, values: { 'source.url': 'https://kalla.example.se/api', 'source.key': 'fel' } },
      ]);
      // The key went in and did not come back: its field is empty, says one is saved, and is no longer required.
      await expect(key).toHaveValue('');
      await expect(panel.getByText(/Ett värde är sparat sedan .+ Lämna tomt för att behålla det\./)).toBeVisible();
      await expect(address).toHaveValue('https://kalla.example.se/api');
      await expect(page.getByText('Systemet godtar inte Källans nyckel. Rätta under Inställningar.')).toBeVisible();
      await expectNoAxeViolations(page);
      // A new key alone is sent, on the version the first save returned; the system takes it and the page says so.
      await key.fill('en-riktig-nyckel');
      await save.click();
      await expect(
        page
          .getByRole('region', { name: 'Aviseringar' })
          .getByText('Sparat. Personalsystemet tog emot inställningarna.'),
      ).toBeVisible();
      expect(sent.at(-1)).toEqual({ version: 2, values: { 'source.key': 'en-riktig-nyckel' } });
      await expect(panel.getByText('Källan godtar inte nyckeln.')).toHaveCount(0);
      await expect(page.getByText(/godtar inte Källans nyckel/)).toHaveCount(0);
      await expect(panel).toBeVisible();
      await expectNoAxeViolations(page);
    });
    test('"Anslut system" has a step Inställningar for a system that declares settings: saved on the draft, checked again, or left for later (D167)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      const base = {
        ...api.connectors.find(c => c.id === 'hr')!,
        id: 'kalla',
        source: 'Källan',
        state: 'draft' as const,
      };
      const { sent, detail } = await withSettings(page, base);
      await page.route('**/api/admin/connectors', route =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: 201,
              json: {
                connector: detail(),
                report: {
                  ok: true,
                  items: [
                    {
                      level: 'warn',
                      group: 'connection',
                      label: 'Inställningar saknas',
                      description:
                        'Systemet behöver inställningar som inte är ifyllda: Källans adress, Källans nyckel. Fyll i dem under Inställningar; resten prövas när de finns.',
                    },
                  ],
                },
              },
            })
          : route.fallback(),
      );
      await page.route('**/api/admin/connectors/kalla/test', route =>
        route.fulfill({
          json: {
            ok: true,
            items: checkReport.items.filter(i => i.level === 'ok'),
            health: { status: 'ok', at: '2026-11-04T07:00:00.000Z' },
            offered: false,
          },
        }),
      );
      await open(page, '/admin/connectors');
      await page.getByRole('button', { name: 'Anslut system' }).click();
      const dialog = page.getByRole('dialog', { name: 'Anslut system' });
      await dialog.getByRole('textbox', { name: /^Id/ }).fill('kalla');
      await dialog.getByRole('textbox', { name: /^Adress/ }).fill('http://kalla:4010');
      await dialog.getByLabel(/Delad nyckel/).fill('en-tillräckligt-lång-nyckel');
      await dialog.getByRole('button', { name: 'Kontrollera' }).click();
      await expect(dialog.getByText('Inställningar saknas', { exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      // The step's heading takes focus, as every step's does (2.4.3).
      const heading = dialog.getByRole('heading', { name: 'Inställningar', exact: true });
      await expect(heading).toBeFocused();
      // Nothing is sent while a required setting is empty; leaving the step for later is always there.
      const save = dialog.getByRole('button', { name: 'Spara och kontrollera' });
      await expect(save).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Fyll i senare' })).toBeEnabled();
      await expectNoAxeViolations(page);
      await dialog.getByRole('textbox', { name: /^Källans adress/ }).fill('https://kalla.example.se/api');
      await dialog.getByLabel(/^Källans nyckel/).fill('en-riktig-nyckel');
      await save.click();
      await expect(
        page
          .getByRole('region', { name: 'Aviseringar' })
          .getByText('Sparat. Källan tog emot inställningarna. Kontrollen gick bra.'),
      ).toBeVisible();
      expect(sent).toEqual([
        { version: 1, values: { 'source.url': 'https://kalla.example.se/api', 'source.key': 'en-riktig-nyckel' } },
      ]);
      // The check made with the settings stands under the fields, and the step leads on.
      await expect(dialog.getByText('Anslutningen fungerar.', { exact: true })).toBeVisible();
      await expectNoAxeViolations(page);
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      await expect(dialog.getByRole('heading', { name: 'Vem ser det', exact: true })).toBeFocused();
    });
    test('"På Personal och andra listor" offers a read about a person under Visa and one of its fields as a column, and shows the refusal (D97)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      // The connector's reads about a person, as the admin read gives them (D97 items 3 and 4); the PATCHes are kept.
      const patches: unknown[] = [];
      let lens = false;
      let column: string | null = null;
      let refuse = false;
      // Every saved change is a new version of the connector (DE-M5), so the next change names the one it returned.
      let version = 1;
      const detail = () => {
        const base = connectorDetail(api.connectors.find(c => c.id === 'hr')!);
        return {
          ...base,
          version,
          capabilities: [
            ...base.capabilities,
            {
              name: 'hr.presence',
              kind: 'read' as const,
              title: 'Frånvaro',
              description: 'Närvaro i dag och kommande frånvaro.',
              model: false,
              roles: null,
              enabled: true,
              tool: false,
              menu: null,
              about: 'person' as const,
              lens: { on: lens },
              column: {
                fields: [
                  { key: 'today', label: 'Närvaro' },
                  { key: 'upcoming', label: 'Kommande' },
                ],
                on: column,
              },
            },
          ],
        };
      };
      await page.route('**/api/admin/connectors/hr', async route => {
        if (route.request().method() !== 'PATCH') return route.fulfill({ json: detail() });
        const body = route.request().postDataJSON() as {
          lens?: Record<string, boolean>;
          column?: Record<string, string | null>;
        };
        patches.push(body);
        if (body.column && refuse)
          return route.fulfill({
            status: 400,
            json: { error: 'Högst 3 kolumner kan visas under Alla för personer. Ta bort en annan kolumn först.' },
          });
        if (body.lens) lens = body.lens['hr.presence'] ?? lens;
        if (body.column) column = body.column['hr.presence'] ?? null;
        version += 1;
        return route.fulfill({ json: detail() });
      });
      await open(page, '/admin/connectors/hr');
      const lists = (await pickSection(page, 'Områden')).getByRole('list', { name: 'På Personal och andra listor' });
      const row = lists.getByRole('listitem').filter({ hasText: 'Frånvaro' });
      await expect(row.getByText('Om en person')).toBeVisible();
      await expectNoAxeViolations(page);
      const toggle = row.getByRole('switch', { name: 'Visa Frånvaro under Visa' });
      await expect(toggle).not.toBeChecked();
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(toggle).toBeChecked();
      await expect.poll(() => patches).toContainEqual({ lens: { 'hr.presence': true }, version: 1 });
      await expect(
        page.getByRole('region', { name: 'Aviseringar' }).getByText('Frånvaro går att välja under Visa.'),
      ).toBeVisible();
      await expect(toggle).toBeFocused();
      // The column: one field of the view, or none.
      const select = row.getByRole('combobox', { name: 'Kolumn på Alla' });
      await expect(select).toContainText('Ingen kolumn');
      await select.click();
      await page.getByRole('option', { name: 'Närvaro' }).click();
      // Made on the version the switch's change returned, not on the one the page was opened with.
      await expect.poll(() => patches).toContainEqual({ column: { 'hr.presence': 'today' }, version: 2 });
      await expect(select).toContainText('Närvaro');
      // The server's limit of three columns is said as the server says it.
      refuse = true;
      await select.click();
      await page.getByRole('option', { name: 'Kommande' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Högst 3 kolumner kan visas under Alla för personer.' }),
      ).toBeVisible();
      expect(patches.at(-1)).toEqual({ column: { 'hr.presence': 'upcoming' }, version: 3 });
      await expectNoAxeViolations(page);
    });
    test('the list names each connector, its status in words and its audience', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/connectors');
      await expect(page).toHaveTitle(`Anslutna system · ${SITE}`);
      const table = page.getByRole('table');
      await expect(table.getByRole('link', { name: 'Ekonomisystemet' })).toBeVisible();
      await expect(table.getByText('Svarar inte')).toBeVisible();
      // The dot beside the word is decoration, so the state is heard once.
      await expect(table.getByRole('img', { name: 'Svarar inte' })).toHaveCount(0);
      await expect(table.getByText('Utkast')).toBeVisible();
      await expect(table.getByText('Chefer · 1 enhet')).toBeVisible();
      await expect(page.getByRole('switch', { name: 'Hello på' })).toBeChecked();
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);
    });
    test('the switch turns a connector off, keeps focus and says so', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/connectors');
      const toggle = page.getByRole('switch', { name: 'Personalsystemet på' });
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(toggle).not.toBeChecked();
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Personalsystemet är avstängd'));
      expect((await focused(page)).tag).toBe('input');
      await expect(page.getByRole('table').getByText('Avstängd')).toBeVisible();
    });
    test('the add dialog runs through its four steps by keyboard and announces each step', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/connectors');
      await page.getByRole('button', { name: 'Anslut system' }).click();
      const dialog = page.getByRole('dialog', { name: 'Anslut system' });
      await expect(dialog.getByRole('heading', { level: 3, name: 'Adress och nyckel' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Kontrollera' }).click();
      await expect(
        dialog.getByText('Små bokstäver, siffror och bindestreck; börjar med en bokstav.', { exact: true }),
      ).toBeVisible();
      await dialog.getByRole('textbox', { name: /^Id/ }).fill('nytt');
      await dialog.getByRole('textbox', { name: /^Adress/ }).fill('http://nytt:4010');
      await dialog.getByLabel(/Delad nyckel/).fill('en-tillräckligt-lång-nyckel');
      await dialog.getByRole('button', { name: 'Kontrollera' }).click();
      await expect(dialog.getByRole('heading', { level: 3, name: 'Kontroll' })).toBeFocused();
      await expect(dialog.getByText('Anslutningen fungerar.', { exact: true })).toBeVisible();
      // A group that passed stays shut and says so; opening it shows its rows.
      const group = dialog.getByRole('button', { name: /Anslutning.*1 godkänd/ });
      await expect(dialog.getByRole('list', { name: 'Anslutning' })).toHaveCount(0);
      await group.click();
      await expect(dialog.getByRole('list', { name: 'Anslutning' })).toBeVisible();
      await expectNoAxeViolations(page);
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      await expect(dialog.getByRole('heading', { level: 3, name: 'Vem ser det' })).toBeFocused();
      await dialog.getByRole('radio', { name: 'Endast valda' }).check();
      await dialog.getByRole('checkbox', { name: 'Chefer' }).check();
      await expectNoAxeViolations(page);
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      await expect(dialog.getByRole('heading', { level: 3, name: 'Aktivera' })).toBeFocused();
      await expect(dialog.getByText('Chefer')).toBeVisible();
      // What adding it approves (D144): the other systems it reads as the person, and whose token it gets.
      await expect(dialog.getByText('Läser andra system')).toBeVisible();
      await expect(dialog.getByText('Får personens inloggning')).toBeVisible();
      await expectNoAxeViolations(page);
      await dialog.getByRole('button', { name: 'Slå på' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('table').getByRole('link', { name: 'Nytt system' })).toBeVisible();
    });
    for (const outcome of ['still a draft', 'activated elsewhere', 'replaced'] as const) {
      test(`the add dialog retries only its own draft (${outcome})`, async ({ page, api }) => {
        api.admin = true;
        const draft = {
          ...connectorDetail(api.connectors.find(c => c.id === 'hello')!),
          state: 'draft' as const,
          version: 1,
        };
        const diff = {
          added: [],
          removed: [],
          changed: [],
          areasAdded: [],
          areasRemoved: [],
          areasChanged: [],
          usesAdded: [],
          usesRemoved: [],
          fields: ['source'],
          same: false,
        };
        const offer = { revision: 'c'.repeat(64), at: '2026-11-04T07:00:00.000Z', diff };
        const current = {
          ...draft,
          state: outcome === 'activated elsewhere' ? 'enabled' : 'draft',
          version: outcome === 'activated elsewhere' ? 2 : 1,
          registrationId: outcome === 'replaced' ? '00000000-0000-4000-8000-000000000002' : draft.registrationId,
          offered: offer,
        };
        const approvals: unknown[] = [];
        await page.route('**/api/admin/connectors', route =>
          route.request().method() === 'POST'
            ? route.fulfill({ json: { connector: draft, report: { ok: false, items: [] } } })
            : route.fallback(),
        );
        await page.route('**/api/admin/connectors/hello', route => route.fulfill({ json: current }));
        await page.route('**/api/admin/connectors/hello/test', route =>
          route.fulfill({
            json: {
              ok: true,
              items: checkReport.items.filter(i => i.level === 'ok'),
              health: current.health,
              offered: true,
            },
          }),
        );
        await page.route('**/api/admin/connectors/hello/refresh', route => {
          approvals.push(route.request().postDataJSON());
          return route.fulfill({ json: { diff, connector: { ...current, offered: null, version: 2 } } });
        });
        await open(page, '/admin/connectors');
        await page.getByRole('button', { name: 'Anslut system' }).click();
        const dialog = page.getByRole('dialog', { name: 'Anslut system' });
        await dialog.getByRole('textbox', { name: /^Id/ }).fill('hello');
        await dialog.getByRole('textbox', { name: /^Adress/ }).fill('http://hello:4010');
        await dialog.getByLabel(/Delad nyckel/).fill('en-tillräckligt-lång-nyckel');
        await dialog.getByRole('button', { name: 'Kontrollera' }).click();
        await dialog.getByRole('button', { name: 'Försök igen' }).click();
        if (outcome !== 'still a draft') {
          await expect(page).toHaveURL('/admin/connectors/hello');
          await expect(page.getByRole('button', { name: 'Granska ändringen' })).toBeVisible();
          expect(approvals).toEqual([]);
        } else {
          await expect(dialog.getByText('Anslutningen fungerar.', { exact: true })).toBeVisible();
          expect(approvals).toEqual([
            { apply: true, offered: offer.revision, draft: { registrationId: draft.registrationId, version: 1 } },
          ]);
        }
      });
    }
    test('on a short screen the add dialog scrolls its step and keeps its buttons on screen', async ({ page, api }) => {
      api.admin = true;
      await page.setViewportSize({ width: 1280, height: 560 });
      await open(page, '/admin/connectors');
      await page.getByRole('button', { name: 'Anslut system' }).click();
      const dialog = page.getByRole('dialog', { name: 'Anslut system' });
      await dialog.getByRole('textbox', { name: /^Id/ }).fill('nytt');
      await dialog.getByRole('textbox', { name: /^Adress/ }).fill('http://nytt:4010');
      await dialog.getByLabel(/Delad nyckel/).fill('en-tillräckligt-lång-nyckel');
      await dialog.getByRole('button', { name: 'Kontrollera' }).click();
      await dialog.getByRole('button', { name: 'Nästa' }).click();
      // The longest step: the audience editor with every list shown, then the two switches.
      await dialog.getByRole('radio', { name: 'Endast valda' }).check();
      await expect(dialog.getByRole('switch', { name: 'Erbjud assistenten' })).toBeAttached();
      await expect(dialog.getByRole('button', { name: 'Tillbaka' })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: 'Nästa' })).toBeInViewport();
      // axe reads the step as a person first meets it; scrolled to its end, the step's first labels sit outside the
      // dialog's scrollport and axe's best-practice rule would count them as hidden.
      await expectNoAxeViolations(page);
      await dialog.getByRole('switch', { name: 'Erbjud assistenten' }).scrollIntoViewIfNeeded();
      await expect(dialog.getByRole('switch', { name: 'Erbjud assistenten' })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: 'Nästa' })).toBeInViewport();
    });
    test('a manifest with many changes scrolls in its dialog, the two choices stay on screen, and using it is spoken', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await page.setViewportSize({ width: 1280, height: 560 });
      const names = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `hello.${prefix}${i + 1}`);
      const diff = {
        added: names('ny', 12),
        removed: names('gammal', 8),
        changed: names('andrad', 4).map(name => ({ name, fields: ['scope'] })),
        areasAdded: [],
        areasRemoved: [],
        areasChanged: [],
        usesAdded: [],
        usesRemoved: [],
        fields: [],
        same: false,
      };
      // The review is the offer the server stored, read back with the connector (D144).
      await page.route('**/api/admin/connectors/hello/refresh', route =>
        route.fulfill({
          json: {
            diff,
            connector: {
              ...connectorDetail(api.connectors.find(c => c.id === 'hello')!),
              offered: { at: '2026-11-04T07:00:00.000Z', revision: 'a'.repeat(64), diff },
            },
          },
        }),
      );
      await open(page, '/admin/connectors/hello');
      await page.getByRole('button', { name: 'Läs in igen från systemet' }).click();
      // Named by its title (4.1.2): the Dialog takes its name from a DialogHeader present when it mounts.
      const dialog = page.getByRole('dialog', { name: 'Systemet har ändrats' });
      await expect(dialog.getByRole('list', { name: 'Ändringar' }).getByRole('listitem')).toHaveCount(24);
      await expect(dialog.getByRole('button', { name: 'Behåll det gamla' })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: 'Använd det nya' })).toBeInViewport();
      await expectNoAxeViolations(page);
      // A list to read has nothing focusable, so the scrolling area itself takes focus and the keyboard scrolls it (2.1.1).
      const changes = dialog.getByRole('group', { name: 'Ändringarna i systemet' });
      await changes.focus();
      await expect(changes).toBeFocused();
      await expect(dialog.getByText('Ändrad funktion: hello.andrad4')).not.toBeInViewport();
      await page.keyboard.press('End');
      await expect(dialog.getByText('Ändrad funktion: hello.andrad4')).toBeInViewport();
      await expect(dialog.getByRole('button', { name: 'Använd det nya' })).toBeInViewport();
      await dialog.getByRole('button', { name: 'Använd det nya' }).click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Uppdaterat från systemet'));
    });
    test('a change the service offers waits in a banner; its review names what it reads and whose token it gets, and approving names the offer (D144)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      const diff = {
        added: [],
        removed: [],
        changed: [{ name: 'hello.greeting', fields: ['scope'] }],
        areasAdded: [],
        areasRemoved: [],
        areasChanged: [{ id: 'hello', fields: ['figure', 'roles'] }],
        usesAdded: ['finance.invoices'],
        usesRemoved: [],
        delegation: { from: null, to: 'hr-api' },
        fields: ['source'],
        same: false,
      };
      const offered = { at: '2026-11-04T07:00:00.000Z', revision: 'a'.repeat(64), diff };
      const detail = { ...connectorDetail(api.connectors.find(c => c.id === 'hello')!), offered };
      await page.route('**/api/admin/connectors/hello', route =>
        route.request().method() === 'GET' ? route.fulfill({ json: detail }) : route.fallback(),
      );
      const applied: unknown[] = [];
      await page.route('**/api/admin/connectors/hello/refresh', route => {
        applied.push(route.request().postDataJSON());
        return route.fulfill({ json: { diff, connector: { ...detail, offered: null } } });
      });
      await open(page, '/admin/connectors/hello');
      await expect(page.getByText('Hello: en ändring väntar på ditt godkännande')).toBeVisible();
      // Översikt says what the approved manifest reads through Clew and whose token it gets.
      await expect(page.getByText('calendar.today')).toBeVisible();
      await expectNoAxeViolations(page);
      await page.getByRole('button', { name: 'Granska ändringen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Systemet har ändrats' });
      await expect(dialog.getByText('Läser som personen: finance.invoices')).toBeVisible();
      await expect(dialog.getByText('Får personens inloggning för hr-api')).toBeVisible();
      await expect(dialog.getByText('Ändrat: systemets namn')).toBeVisible();
      // A change inside a capability or an area says which of its fields changed.
      await expect(dialog.getByText('Ändrat: vem som får använda den.')).toBeVisible();
      await expect(dialog.getByText('Ändrat område: hello')).toBeVisible();
      await expect(dialog.getByText('Ändrat: nyckeltal och vem som ser området.')).toBeVisible();
      await expectNoAxeViolations(page);
      await dialog.getByRole('button', { name: 'Använd det nya' }).click();
      await expect(dialog).toHaveCount(0);
      expect(applied).toEqual([{ apply: true, offered: offered.revision }]);
      // A check that finds a change says so where the administrator is (4.1.3).
      await page.route('**/api/admin/connectors/hello/test', route =>
        route.fulfill({
          json: {
            ok: true,
            items: [{ level: 'ok', group: 'connection', label: 'Svarar' }],
            health: { status: 'ok', at: offered.at },
            offered: true,
          },
        }),
      );
      await page.getByRole('button', { name: 'Testa anslutning' }).click();
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Systemet erbjuder en ändring som väntar på ditt godkännande'));
    });
    /** A connector whose offered change would break two cards of the managers' entrance (D178), routed; what was applied. */
    async function breaking(
      page: import('@playwright/test').Page,
      api: { connectors: Array<Parameters<typeof connectorDetail>[0]> },
    ) {
      const diff = {
        added: [],
        removed: ['hello.openItems'],
        changed: [],
        areasAdded: [],
        areasRemoved: [],
        areasChanged: [{ id: 'hello', fields: ['figure'] }],
        usesAdded: [],
        usesRemoved: [],
        fields: [],
        same: false,
      };
      const breaks = [
        {
          entrance: { slug: 'chef', name: 'Chef' },
          placed: ['draft', 'published'],
          kind: 'view',
          ref: 'view:hello.openItems',
          reason: 'removed',
        },
        {
          entrance: { slug: 'chef', name: 'Chef' },
          placed: ['draft'],
          kind: 'figure',
          ref: 'figure:hello/hello',
          reason: 'no-figure',
        },
      ];
      const offered = { at: '2026-11-04T07:00:00.000Z', revision: 'b'.repeat(64), diff, breaks };
      const detail = {
        ...connectorDetail(api.connectors.find(c => c.id === 'hello')!),
        offered,
      };
      await page.route('**/api/admin/connectors/hello', route =>
        route.request().method() === 'GET' ? route.fulfill({ json: detail }) : route.fallback(),
      );
      const applied: unknown[] = [];
      await page.route('**/api/admin/connectors/hello/refresh', route => {
        applied.push(route.request().postDataJSON());
        return route.fulfill({ json: { diff, connector: { ...detail, offered: null } } });
      });
      await open(page, '/admin/connectors/hello');
      await page.getByRole('button', { name: 'Granska ändringen' }).click();
      return {
        dialog: page.getByRole('dialog', { name: 'Systemet har ändrats' }),
        applied,
        revision: offered.revision,
      };
    }
    test('an offered change that would break cards of audience entrances says which, in words, before it is used (D178)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      const { dialog } = await breaking(page, api);
      // The warning comes first, in words: the icon is decoration (1.4.1), and each card says what, where and why.
      await expect(dialog.getByText('2 kort i ingångar slutar visas')).toBeVisible();
      await expect(
        dialog.getByText(
          /Säg till ingångarnas redaktörer, så kan de ändra sina ingångar\. Du kan använda det nya ändå\./,
        ),
      ).toBeVisible();
      const broken = dialog.getByRole('list', { name: 'Kort som slutar visas' });
      await expect(broken.getByRole('listitem')).toHaveCount(2);
      // Each card by the name an editor knows it by: the tool's name in the menu, the area's title.
      await expect(broken.getByText('Chef: verktyget Saker att göra')).toBeVisible();
      await expect(broken.getByText('Funktionen tas bort. I utkastet och i det publicerade.')).toBeVisible();
      await expect(broken.getByText('Chef: nyckeltalet Hello')).toBeVisible();
      await expect(broken.getByText('Området har inte längre något nyckeltal. I utkastet.')).toBeVisible();
      // What changed is listed as before, apart from what it breaks.
      await expect(dialog.getByRole('list', { name: 'Ändringar' }).getByRole('listitem')).toHaveCount(2);
      await expectNoAxeViolations(page);
    });
    test('the warning reflows at 320 px, both choices stay on screen, and the new may still be used (D178)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      const { dialog, applied, revision } = await breaking(page, api);
      await page.setViewportSize(narrow);
      await expect(dialog.getByText('Chef: verktyget Saker att göra')).toBeVisible();
      expect(await reflowProblems(page, dialog)).toEqual([]);
      await expect(dialog.getByRole('button', { name: 'Använd det nya' })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: 'Behåll det gamla' })).toBeInViewport();
      // The administrator may still use the new: the offer shown is the one applied, and nothing is repaired.
      await dialog.getByRole('button', { name: 'Använd det nya' }).click();
      await expect(dialog).toHaveCount(0);
      expect(applied).toEqual([{ apply: true, offered: revision }]);
    });
    test('an offered change that breaks nothing placed says nothing of entrances', async ({ page, api }) => {
      api.admin = true;
      const diff = {
        added: ['hello.new'],
        removed: [],
        changed: [],
        areasAdded: [],
        areasRemoved: [],
        areasChanged: [],
        usesAdded: [],
        usesRemoved: [],
        fields: [],
        same: false,
      };
      const detail = {
        ...connectorDetail(api.connectors.find(c => c.id === 'hello')!),
        offered: { at: '2026-11-04T07:00:00.000Z', revision: 'c'.repeat(64), diff },
      };
      await page.route('**/api/admin/connectors/hello', route =>
        route.request().method() === 'GET' ? route.fulfill({ json: detail }) : route.fallback(),
      );
      await open(page, '/admin/connectors/hello');
      await page.getByRole('button', { name: 'Granska ändringen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Systemet har ändrats' });
      await expect(dialog.getByText('Ny funktion: hello.new')).toBeVisible();
      await expect(dialog.getByRole('list', { name: 'Kort som slutar visas' })).toHaveCount(0);
      await expect(dialog.getByText(/ingång/)).toHaveCount(0);
    });
    test('a connector page is titled, the health is a sentence, and the tabs follow the tabs pattern', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors/hello');
      await expect(page).toHaveTitle(`Hello · ${SITE}`);
      await expect(page.getByText(/Hello: svarar inte/)).toBeVisible();
      // What the system answered, in the runtime's English, is marked so inside the Swedish sentence (3.1.2).
      await expect(page.getByRole('main').locator('[lang="en"]')).toHaveText('ECONNREFUSED');
      await expect(page.getByText('Teknisk orsak, på engelska:')).toBeVisible();
      const tablist = page.getByRole('tablist');
      await tablist.getByRole('tab', { name: 'Översikt' }).focus();
      await page.keyboard.press('ArrowRight');
      expect((await focused(page)).text).toContain('Funktioner');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('tabpanel', { name: 'Funktioner' })).toBeVisible();
      await expect(page.getByRole('switch', { name: 'Godkänn valda till assistenten' })).toBeDisabled();
    });
    test('a check that found problems opens their groups, shuts the rest and says the verdict in words', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors/hello');
      await page.getByRole('button', { name: 'Testa anslutning' }).click();
      await expect(page.locator('[aria-level="2"]').filter({ hasText: 'Senaste kontroll' })).toBeVisible();
      await expect(page.getByText('Kontrollen hittade 1 fel.', { exact: true })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Anslutning' }).getByRole('listitem').first()).toContainText(
        'Fel nyckel släpps igenom',
      );
      await expect(page.getByRole('list', { name: 'Funktioner' })).toContainText('hello.dayWithMeetings');
      // The runtime's own words stand apart from Clew's Swedish, named as the technical cause and marked English (3.1.2).
      const functions = page.getByRole('list', { name: 'Funktioner' });
      await expect(functions).toContainText(
        'Teknisk orsak, på engelska: fetch failed: connect ECONNREFUSED 10.0.0.5:4010',
      );
      await expect(functions.locator('[lang="en"]')).toHaveText('fetch failed: connect ECONNREFUSED 10.0.0.5:4010');
      await expect(functions.locator('[lang="en"]', { hasText: 'Teknisk orsak' })).toHaveCount(0);
      const passed = page.getByRole('button', { name: new RegExp(`I ${SITE}.*1 godkänd`) });
      await expect(passed).toHaveAttribute('aria-expanded', 'false');
      await passed.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('list', { name: `I ${SITE}` })).toBeVisible();
      await expectNoAxeViolations(page);
    });
    test('removing asks first, then returns to the list with focus on its heading and a spoken result', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin/connectors/hello');
      await page.getByRole('button', { name: 'Ta bort' }).click();
      const alert = page.getByRole('alertdialog');
      await expect(alert.getByText(/öppna ärenden stängs/)).toBeVisible();
      await alert.getByRole('button', { name: 'Avbryt' }).click();
      await expect(alert).toHaveCount(0);
      await page.getByRole('button', { name: 'Ta bort' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Ta bort' }).click();
      await expect(page).toHaveURL(/\/admin\/connectors$/);
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Hello är borttagen'));
      await expect(page.getByRole('table').getByRole('link', { name: 'Hello' })).toHaveCount(0);
    });
    test('the audience editor saves and the preview says what each role sees', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/connectors/finance');
      await page.getByRole('tab', { name: 'Vem ser det' }).click();
      await expect(page.getByRole('radio', { name: 'Endast valda' })).toBeChecked();
      await expect(page.getByText(/Så här ser det ut för medarbetare/)).toBeVisible();
      await page.getByRole('radio', { name: 'Alla som är inloggade' }).check();
      await page.getByRole('button', { name: 'Spara' }).click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Sparat: Alla'));
    });
    test('a provisioned group can be chosen for the audience by keyboard (D68)', async ({ page, api }) => {
      api.admin = true;
      await open(page, '/admin/connectors/finance');
      await page.getByRole('tab', { name: 'Vem ser det' }).click();
      await expect(page.getByRole('radio', { name: 'Endast valda' })).toBeChecked();
      const groups = page.getByRole('combobox', { name: 'Grupper' });
      await expect(groups).toBeEnabled();
      await groups.focus();
      await page.keyboard.press('Enter');
      const option = page.getByRole('option', { name: 'IT-personal' });
      await expect(option).toBeVisible();
      await option.click();
      await page.keyboard.press('Escape');
      await expect(groups).toContainText('IT-personal');
      await page.getByRole('button', { name: 'Spara' }).click();
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Sparat'));
      await expectNoAxeViolations(page);
    });
    test('the audience editor says that units and groups are on their way or could not be read, never that there are none', async ({
      page,
      api,
    }) => {
      api.admin = true;
      const release = api.holdAudienceLists();
      // The reads are held, so the page is opened without waiting for the network to settle.
      await page.goto('/admin/connectors/finance');
      await page.getByRole('tab', { name: 'Vem ser det' }).click();
      const panel = page.getByRole('tabpanel', { name: 'Vem ser det' });
      const units = panel.getByRole('combobox', { name: 'Enheter' });
      const groups = panel.getByRole('combobox', { name: 'Grupper' });
      // On their way: both fields are busy, and neither says anything about what it has not read.
      await expect(units).toHaveAttribute('aria-busy', 'true');
      await expect(groups).toHaveAttribute('aria-busy', 'true');
      await expect(groups).toBeEnabled();
      await expect(panel).not.toContainText(/Inga enheter|Inga grupper|Grupper visas när|kunde inte läsas/);
      // Both reads fail, the second time too: each field says that its list could not be read, the unit field aloud
      // when it is opened, and the group field, which has nothing to offer, in its place and as its reason.
      api.audienceListsFail = true;
      release();
      await expect(groups).toBeDisabled();
      await expect(groups).toContainText('Grupperna kunde inte läsas.');
      await expect(groups).toHaveAccessibleDescription('Grupperna kunde inte läsas.');
      await units.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('listbox')).toHaveText('Enheterna kunde inte läsas.');
      await expect.poll(() => announcements(page)).toContainEqual('Enheterna kunde inte läsas.');
      await page.keyboard.press('Escape');
      await expect(panel).not.toContainText(/Inga enheter|Inga grupper|Grupper visas när/);
      expect(await announcements(page)).not.toContainEqual('Inga enheter');
      // The unit the saved audience names is still in it, by its id.
      await expect(units).toContainText('unit-skola');
      await expectNoAxeViolations(page);
    });
    test('the audience editor says that there are no units or groups when its reads hold none, never that they could not be read', async ({
      page,
      api,
    }) => {
      api.admin = true;
      api.audienceUnits = [];
      api.audienceGroups = [];
      await open(page, '/admin/connectors/finance');
      await page.getByRole('tab', { name: 'Vem ser det' }).click();
      const panel = page.getByRole('tabpanel', { name: 'Vem ser det' });
      const groups = panel.getByRole('combobox', { name: 'Grupper' });
      await expect(groups).toBeDisabled();
      await expect(groups).toContainText('Inga grupper provisionerade');
      await expect(groups).toHaveAccessibleDescription('Grupper visas när katalogen har provisionerat dem genom SCIM.');
      await panel.getByRole('combobox', { name: 'Enheter' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('listbox')).toHaveText('Inga enheter');
      await expect.poll(() => announcements(page)).toContainEqual('Inga enheter');
      await page.keyboard.press('Escape');
      await expect(panel).not.toContainText('kunde inte läsas');
      expect(await announcements(page)).not.toContainEqual(expect.stringContaining('kunde inte läsas'));
    });
  });

  test.describe('phone', () => {
    test.use({ viewport: phone });
    test('the sections are a list at /admin, and each section has the way back to it (the settings-sidebar template)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await open(page, '/admin');
      await expect(page).toHaveURL('/admin');
      await expect(page.getByRole('heading', { level: 1, name: 'Administration' })).toBeVisible();
      const sections = page.getByRole('list', { name: 'Administration' });
      await expect(sections.getByRole('link', { name: 'Modeller', exact: true })).toBeVisible();
      await expectNoAxeViolations(page);
      await sections.getByRole('link', { name: 'Anslutna system', exact: true }).click();
      await expect(page).toHaveURL('/admin/connectors');
      await expect(page.getByRole('heading', { level: 1, name: 'Anslutna system' })).toBeVisible();
      // No panel beside the page on a phone: the head's way back leads to the list.
      await expect(page.getByRole('navigation', { name: 'Administration', exact: true })).toHaveCount(0);
      await page.getByRole('main').getByRole('link', { name: 'Administration', exact: true }).click();
      await expect(page).toHaveURL('/admin');
    });
  });

  test.describe('1.4.10 reflow', () => {
    test('the sections and the list reflow at 320 px', async ({ page, api }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await open(page, '/admin');
      expect(await reflowProblems(page)).toEqual([]);
    });
    test('the list and a connector reflow at 320 px', async ({ page, api }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await open(page, '/admin/connectors');
      expect(await reflowProblems(page)).toEqual([]);
      await expect(page.getByRole('list', { name: 'Anslutningar' })).toBeVisible();
      await open(page, '/admin/connectors/finance');
      expect(await reflowProblems(page)).toEqual([]);
      await expect(await pickSection(page, 'Funktioner')).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
    test('at 320 px the settings of a connector reflow, with the system’s refusal at its field (D167)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await withSettings(
        page,
        api.connectors.find(c => c.id === 'hr')!,
      );
      await open(page, '/admin/connectors/hr');
      const panel = await pickSection(page, 'Inställningar');
      expect(await reflowProblems(page)).toEqual([]);
      await panel.getByRole('textbox', { name: /^Källans adress/ }).fill('https://kalla.example.se/api');
      await panel.getByLabel(/^Källans nyckel/).fill('fel');
      await panel.getByRole('button', { name: 'Spara inställningar' }).click();
      await expect(panel.getByText('Källan godtar inte nyckeln.')).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
    });
    test('at 320 px a change refused because the connector was saved since is an alert that reflows, and focus stays on the switch (DE-M5)', async ({
      page,
      api,
    }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await open(page, '/admin/connectors/finance');
      const panel = await pickSection(page, 'Områden');
      const header = panel.getByRole('switch', { name: 'Ger sidhuvudet', exact: true });
      await expect(header).not.toBeChecked();
      api.connectors = api.connectors.map(c => (c.id === 'finance' ? { ...c, version: c.version + 1 } : c));
      await header.focus();
      await page.keyboard.press('Space');
      const alert = page.getByRole('alert').filter({ hasText: 'Anslutningen har ändrats sedan du öppnade den.' });
      await expect(alert).toBeVisible();
      await expect(header).not.toBeChecked();
      await expect(header).toBeFocused();
      expect(await reflowProblems(page)).toEqual([]);
    });
    test('a check result reflows at 320 px', async ({ page, api }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await open(page, '/admin/connectors/hello');
      await page.getByRole('button', { name: 'Testa anslutning' }).click();
      await expect(page.getByRole('list', { name: 'Funktioner' })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
    test('the add dialog reflows at 320 px', async ({ page, api }) => {
      api.admin = true;
      await page.setViewportSize(narrow);
      await open(page, '/admin/connectors');
      await page.getByRole('button', { name: 'Anslut system' }).click();
      await expect(page.getByRole('dialog', { name: 'Anslut system' })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
  });
});
