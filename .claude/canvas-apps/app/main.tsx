// renders one board with main's real components (the startsidan prototype's look,
// D130 on main) and Clew's own providers, so the design canvas is drawn from what the app can actually ship.
import { createRoot } from 'react-dom/client';
import '@clew/ui/styles.css';
import { Providers } from '@clew/ui';
import { readBranding } from '@clew/ui/branding';
import { parseThemeFile } from '@clew/contracts';
import tokens from '../../../themes/startsidan-prototype/theme.tokens.json';
import { BrandingContext } from './branding';

const boards = import.meta.glob('./boards/*.tsx');
const params = new URLSearchParams(location.search);
const name = params.get('b') ?? 'Start';
const mode = params.get('mode') ?? 'light';
try {
  localStorage.setItem('clew:color-mode', mode);
} catch {}

const load = boards[`./boards/${name}.tsx`];
if (!load) {
  document.body.textContent = 'No board ' + name;
} else {
  load().then((m: any) => {
    const Board = m.default;
    const parsed = parseThemeFile(tokens);
    if (!parsed.ok) console.error('theme', JSON.stringify(parsed.problems));
    const branding = readBranding({
      revision: 1,
      theme: parsed.ok ? parsed.theme : null,
      logo: null,
    });
    createRoot(document.getElementById('root')!).render(
      <Providers branding={branding}>
        <BrandingContext.Provider value={branding}>
          <Board />
        </BrandingContext.Provider>
      </Providers>,
    );
    setTimeout(() => document.body.setAttribute('data-ready', '1'), 900);
  });
}
