import { createContext, useContext } from 'react';
import { NEUTRAL_BRANDING, type Branding } from '@clew/ui/branding';
/** The board's stand-in for the web app's `useBranding` (which reads `/api/appearance`). */
export const BrandingContext = createContext<Branding>(NEUTRAL_BRANDING);
export const useBranding = () => useContext(BrandingContext);
/** The shell's column and the site's name, as `apps/web/src/components/shell/shell.tsx` has them. */
export const SHELL_WIDTH = 1600;
export const SITE_NAME = 'Startsidan';
