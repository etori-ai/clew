import { useMemo } from 'react';
import { useLocation } from 'react-router';
import type { SiteHeaderView } from '@clew/contracts';
import { AppShell, HStack, Skeleton, VStack, VisuallyHidden } from '@clew/ui';
import { createHeaderBandTheme } from '@clew/ui/theme';
import { SiteHeader, selectedItem, useCompactSiteHeader } from '@clew/site-header';
import { useBranding } from '../../branding';
import { SHELL_WIDTH, START_HREF, SiteFoot, SiteName, headerLogo, ownMenu, usePageFoot } from './shell';
import { FIELD_WIDTH } from './search';
import { ContentSkeleton, HemSkeleton, TitleSkeleton, UnitsSkeleton } from './loading';
import { PageFrame } from './page-frame';

/**
 * The app before the session is known: the shell in the shape it is about to have, not a spinner on an empty page
 * (app critique, 2026-11-13). The shared header is public, so the band is drawn as it will stand, with its logo, name and
 * places; only the field "Sök eller fråga", the bell and the person, which need the session, are placeholders of their
 * size, so the band keeps its one height when they come (D167 item 3). The page depends on what it holds, so it
 * is placeholders in its own shape: Hem's greeting, box and blocks
 * on Hem, Dialogstöd's "Att ta upp" and tables on Dialogstöd, a title and rows on any other page. Each page then draws
 * its own placeholders until its answers come, in the same places.
 */
export function FirstLoad({ header }: { header: SiteHeaderView | null }) {
  const location = useLocation();
  const branding = useBranding();
  const bandTheme = useMemo(() => createHeaderBandTheme(branding), [branding]);
  const shared = header?.source ? header : null;
  // As the shell draws it (D130): a connector's places on the band, else the heading row alone with Start under it.
  const menu = shared ? shared.menu : ownMenu(branding.name);
  const here = window.location.origin + location.pathname + location.search;
  const compact = useCompactSiteHeader();
  // The footer as the shell will draw it (D167): the header is public, so its columns are known before the session.
  const foot = usePageFoot(shared, branding);
  // In the one page frame every page has (D126), so nothing moves when the page takes the placeholders' place.
  const page =
    location.pathname === '/' ? (
      <PageFrame ask={{ none: 'no-page' }} plain pinned={false}>
        <HemSkeleton />
      </PageFrame>
    ) : (
      <PageFrame ask={{ none: 'no-page' }}>
        <VStack gap={6}>
          <TitleSkeleton />
          {location.pathname === '/units' ? <UnitsSkeleton /> : <ContentSkeleton heading={false} />}
        </VStack>
      </PageFrame>
    );
  return (
    <AppShell
      height="fill"
      variant="wash"
      contentPadding={0}
      mobileNav={false}
      topNav={
        <SiteHeader
          menu={menu}
          selected={selectedItem(menu, here)}
          location={here}
          hostNavigation={{ homeHref: START_HREF, locationKey: location.key }}
          logo={headerLogo(shared?.logo, branding.logo)}
          band={bandTheme}
          contentWidth={SHELL_WIDTH}
          // The field, the bell and the person, each the size it stands at once the session is known, so the band
          // keeps its height when they come; on a phone the field is the search's icon among the end's marks.
          center={<Skeleton height={46} width={FIELD_WIDTH} radius="rounded" />}
          end={
            <HStack gap={2} vAlign="center">
              {compact ? <Skeleton height={32} width={32} radius="rounded" /> : null}
              <Skeleton height={28} width={28} radius="rounded" index={1} />
              <Skeleton height={24} width={24} radius="rounded" index={2} />
              <Skeleton height={36} width={132} index={3} />
            </HStack>
          }
        />
      }
    >
      <VisuallyHidden role="status">Hämtar sidan …</VisuallyHidden>
      <SiteName.Provider value={menu.site.name}>
        <SiteFoot.Provider value={foot}>{page}</SiteFoot.Provider>
      </SiteName.Provider>
    </AppShell>
  );
}
