import { defineConfig, loadEnv, type Plugin } from 'vite';
import type { IncomingMessage } from 'node:http';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { siteHeaderDemo } from '../../packages/site-header/demo/plugin';
import { thirdPartyNotices } from '@clew/notices';

/** Redirect only HTML navigation from the other spelling of this development installation's loopback address. */
export function localNavigationRedirect(publicUrl: string | undefined, listed?: string) {
  if (!publicUrl) return null;
  const canonical = new URL(publicUrl);
  if (canonical.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(canonical.hostname)) return null;
  const alias = new URL(canonical.origin);
  alias.hostname = canonical.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
  if (listed?.split(',').some(origin => origin.trim() === alias.origin)) return null;

  return (request: Pick<IncomingMessage, 'method' | 'url' | 'headers'>) => {
    if (
      request.method !== 'GET' ||
      request.headers.host !== alias.host ||
      !request.headers.accept?.includes('text/html')
    )
      return null;
    // The path stays on the configured origin even when it begins with two slashes.
    return canonical.origin + (request.url ?? '/');
  };
}

function localDevelopmentAddress(): Plugin {
  return {
    name: 'clew-local-development-address',
    apply: 'serve',
    configureServer(server) {
      const settings = loadEnv(server.config.mode, fileURLToPath(new URL('../server', import.meta.url)), [
        'PUBLIC_URL',
        'FRONTEND_ORIGINS',
      ]);
      const redirect = localNavigationRedirect(settings.PUBLIC_URL, settings.FRONTEND_ORIGINS);
      if (!redirect) return;
      server.middlewares.use((request, response, next) => {
        const target = redirect(request);
        if (!target) return next();
        response.writeHead(307, { Location: target, 'Cache-Control': 'no-store' });
        response.end();
      });
    },
  };
}

// Shared by the application and its isolated browser-test build. The intranet stand-in (`/intranat/…`, D87) is served
// by the dev server only (`apply: 'serve'`); nothing of it is in a build.
export function webConfig() {
  // The notices of everything the build passes on, the workbook worker's bundle included (D146 item 3).
  const notices = thirdPartyNotices();
  return {
    plugins: [localDevelopmentAddress(), react(), siteHeaderDemo({ startHref: '/' }), notices.plugin],
    worker: { plugins: () => [notices.worker] },
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      // Same origin for the browser: the BFF is reached through this proxy, so cookies and the OIDC callback share PUBLIC_URL.
      // `/scim` too: the address the key dialog hands a provisioner (D107) is PUBLIC_URL's, which is this server's.
      proxy: {
        '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
        '/scim': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      },
      // The browser's own name for it. Keycloak's back-channel logout reaches the BFF on the compose network (app:3000),
      // never this server.
      allowedHosts: ['localhost'],
    },
  };
}

// Published Astryx packages are pre-compiled; the plain CSS path needs no StyleX plugin (astryx docs styling-overview plain).
// The build carries no branding: the name, the theme and the logo are the installation's, read from Clew at run time
// (D98), and the app has no public folder of its own, so no organisation's mark is copied into a build.
export default defineConfig(() => webConfig());
