import type { DirectoryPortrait } from '../contracts';
import { boundedBytes } from '../../../bounded-body';
import { withoutOutboundTrace } from '../../../telemetry';

const MAX_PHOTO_BYTES = 512 * 1024;
const signatures = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
} as const;

/** Each organisation has its own operator-approved, dedicated image origin. An empty setting disables delivery. */
export function photoOrigins(setting: string | undefined): ReadonlyMap<string, string> {
  const origins = new Map<string, string>();
  if (!setting?.trim()) return origins;
  const configured: unknown = JSON.parse(setting);
  if (!configured || typeof configured !== 'object' || Array.isArray(configured))
    throw new Error('DIRECTORY_PHOTO_ORIGINS must map organisation IDs to HTTPS origins.');
  for (const [organisation, value] of Object.entries(configured)) {
    const url = typeof value === 'string' ? URL.parse(value) : null;
    if (!organisation.trim() || url?.protocol !== 'https:' || url.origin !== value)
      throw new Error('DIRECTORY_PHOTO_ORIGINS requires a bare HTTPS origin for each organisation.');
    origins.set(organisation, url.origin);
  }
  return origins;
}

/** Fetch one published raster image. Nothing from the browser session is sent to the directory. */
export async function readDirectoryPortrait(
  source: string,
  origin: string,
  signal: AbortSignal,
  request: (url: URL, options: RequestInit) => Promise<Response> = fetch,
): Promise<DirectoryPortrait | undefined> {
  const url = URL.parse(source);
  if (!url || url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.hash)
    return undefined;
  const controller = new AbortController();
  try {
    const response = await withoutOutboundTrace(() =>
      request(url, {
        headers: { Accept: 'image/jpeg, image/png' },
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(3000)]),
      }),
    );
    const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (response.status !== 200 || (mediaType !== 'image/png' && mediaType !== 'image/jpeg')) return undefined;
    const bytes = await boundedBytes(response, MAX_PHOTO_BYTES);
    if (!bytes || !signatures[mediaType].every((byte, i) => bytes[i] === byte)) return undefined;
    return { bytes, mediaType };
  } catch {
    // A directory outage or an abandoned request gives the avatar its initials.
    return undefined;
  } finally {
    // Also stop a response refused by its headers before the body was read.
    controller.abort();
  }
}
