import { use, useEffect, useMemo, useState, type AnchorHTMLAttributes, type ReactNode, type Ref } from 'react';
import { TopNav, TopNavHeading, TopNavItem } from '@astryxdesign/core/TopNav';
import { MobileNav, MobileNavToggle } from '@astryxdesign/core/MobileNav';
import { SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Section } from '@astryxdesign/core/Section';
import { useAppShellMobile } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Icon } from '@astryxdesign/core/Icon';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { DEFAULT_WIDTH_BREAKPOINTS, Theme, ThemeContext, type DefinedTheme } from '@astryxdesign/core/theme';
import { isDarkHeaderBand, logoPlate } from '@clew/ui/theme';
import { selectedItem, type SiteMenu, type SiteMenuItem } from './menu';

/**
 * A place owned by another site loads its document, even when the intranet shares the host's origin: the band's places
 * and the footer's links (D167).
 */
export function PageLink({
  ref,
  to: _to,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { ref?: Ref<HTMLAnchorElement>; to?: string }) {
  // Astryx hands a custom link both `href` and a router's `to`; an anchor needs only the first.
  return <a ref={ref} {...props} />;
}

/** The host router owns its home address, which a connector may give as an absolute URL. */
function bandLink(href: string, home: URL | undefined) {
  if (home && URL.canParse(href, home) && new URL(href, home).href === home.href) {
    return { href: home.pathname + home.search + home.hash };
  }
  return { href, as: PageLink };
}

/**
 * Below this Astryx width breakpoint the bar is compact and the places go into a drawer. `md` (768 px), the line every
 * phone decision in the web app follows (D88): the places have a row of their own under the heading, so the heading
 * row no longer has to hold them, and the row wraps when the installation has more places than fit. Below it the host's
 * field in the middle of the band (`center`) is not drawn: the host puts its compact form among its end controls.
 */
export const SITE_HEADER_BREAKPOINT = 'md' as const;

/** True below the header's breakpoint, for a host that draws its end controls more compactly there (the person as an avatar alone). */
export function useCompactSiteHeader(): boolean {
  return useMediaQuery(`(width < ${DEFAULT_WIDTH_BREAKPOINTS[SITE_HEADER_BREAKPOINT]}px)`);
}

/**
 * Whether the header is drawn dark: the mode of the nearest Astryx `Theme` (the web app's appearance choice, the
 * embed's own), and for `system` the system's setting, followed live. Astryx's `useTheme` resolves `system` once and
 * does not follow a change while the page is open, so the media query is read here.
 */
export function useDarkSiteHeader(): boolean {
  const mode = use(ThemeContext)?.mode ?? 'system';
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  return mode === 'dark' || (mode === 'system' && prefersDark);
}

/** An installation supplies a logo for light ground and optionally one for dark. A header connector supplies its dark-ground mark (D88). */
export type SiteHeaderLogo = Readonly<
  { src: string; alt: string } & ({ ground?: 'light'; darkSrc?: string } | { ground: 'dark'; darkSrc?: never })
>;
export type SiteHeaderProps = Readonly<{
  menu: SiteMenu;
  /** The id of the top-level item the page belongs to; `aria-current="page"` and the selected style. */
  selected?: string | null;
  /** The page's address, so the row under the band marks the link that is the page. */
  location?: string | URL;
  /** The host's routed home and the current history entry. A same-tab navigation closes the drawer. */
  hostNavigation?: Readonly<{ homeHref: string; locationKey: string }>;
  logo?: SiteHeaderLogo | null;
  /** Under the site's name, as the web app shows the person's unit. */
  subheading?: string;
  /** The host's own controls at the end of the bar: the person, the bell, or "Logga in". */
  end?: ReactNode;
  /**
   * The host's one control in the middle of the band on a wide window (Astryx `TopNav`'s `centerContent`): the web app's
   * field "Sök eller fråga" (D167 item 3). It is not drawn below `SITE_HEADER_BREAKPOINT`, where the host gives its
   * compact form among the controls at the end (`end`).
   */
  center?: ReactNode;
  /** The navigation landmark's name for the places. */
  label?: string;
  /**
   * The band (D88): the theme the heading row and the places are drawn in, `createHeaderBandTheme` from `@clew/ui/theme`.
   * Without it the bar keeps the page's surface, as the first build drew it.
   */
  band?: DefinedTheme;
  /**
   * The width the rows' content is bounded to and centred in, gutters included, so the header stands on the same lines
   * as the page under it (D130). The band and the row under it still paint the whole width.
   */
  contentWidth?: number;
}>;

/** A row's content on the page's own lines: bounded and centred, with the page's gutter less the row's own inset. */
function Bounded({ width, children }: { width: number | undefined; children: ReactNode }) {
  if (!width) return <>{children}</>;
  return (
    <HStack justify="center">
      <VStack width="100%" maxWidth={width} paddingInline={5}>
        {children}
      </VStack>
    </HStack>
  );
}

/**
 * The band around the heading row and the places: a nested Astryx `Theme` over a `Section`, which paints the theme's
 * ground. In the dark appearance the band is the cards' surface (D167 item 2, `createHeaderBandTheme`), so a line under
 * it parts it from the row and the page below; the light band's own colour does that without one.
 */
function Band({ theme, children }: { theme: DefinedTheme | undefined; children: ReactNode }) {
  const mode = use(ThemeContext)?.mode ?? 'system';
  const dark = useDarkSiteHeader();
  if (!theme) return <>{children}</>;
  return (
    <Theme theme={theme} mode={mode}>
      <Section variant="section" padding={0} {...(dark ? { dividers: ['bottom' as const] } : {})}>
        {children}
      </Section>
    </Theme>
  );
}

/** The selected place and its own pages, the one that is the page marked: the row under the band, where it has any. */
function linksOf(
  menu: SiteMenu,
  selected: string | null,
  location: string | URL | undefined,
): { place: SiteMenuItem | undefined; links: readonly SiteMenuItem[]; current: string | null } {
  const place = menu.items.find(item => item.id === selected);
  const links = place?.children ?? [];
  const current = place && location && links.length ? selectedItem({ ...menu, items: links }, location) : null;
  return { place, links, current };
}

/**
 * The header Clew's web app and the intranet share (D87, D88), as the reference draws it: a band with the logo and the
 * site's name at the start, the host's one field in the middle (`center`: the web app's "Sök eller fråga", D167 item 3)
 * and the host's controls at the end, the places as a row under them, and under the band a row with the current place's
 * own pages where the menu lists any. The host has no row of its own under the band (D167 item 3: the web app's row
 * "Mina sidor" is gone), so a host whose pages are no place of the menu has a header of one height on all of them. The
 * wide rows use Astryx's `TopNav`; the band is a nested `Theme`. Inside an `AppShell` with mobile navigation the shell
 * turns the bar into its compact phone bar below the breakpoint, so only the heading row is drawn there and the host
 * puts the places in the shell's drawer. Standing alone (the intranet's page, and the web app, whose shell has no
 * drawer), the header does the same with Astryx's `MobileNav` below the same breakpoint, as the
 * `MobileNavBasicMobileNav` block composes it, with the places and their pages in the drawer; with no places there is
 * no drawer and no "Meny".
 */
export function SiteHeader({
  menu,
  selected = null,
  location,
  hostNavigation,
  logo,
  subheading,
  end,
  center,
  label = 'Huvudmeny',
  band,
  contentWidth,
}: SiteHeaderProps) {
  const shell = useAppShellMobile();
  const narrow = useCompactSiteHeader();
  const compact = shell.isMobileNavEnabled ? shell.isMobile : narrow;
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => setIsOpen(false), [hostNavigation?.locationKey]);
  const home = hostNavigation && location ? new URL(hostNavigation.homeHref, location) : undefined;
  const siteLink = bandLink(menu.site.href, home);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const dark = useDarkSiteHeader();
  const darkBand = useMemo(() => (band ? isDarkHeaderBand(band, dark ? 'dark' : 'light') : dark), [band, dark]);
  const forcedColors = useMediaQuery('(forced-colors: active)');
  const logoSrc = logo && darkBand ? (logo.darkSrc ?? logo.src) : logo?.src;
  const darkLogoGround = logo?.ground === 'dark' || (darkBand && !!logo?.darkSrc);
  const mark =
    logo && logoSrc && logoSrc !== failedLogo ? (
      // The installation's logo as a native image, as D37/D38 allow in a navigation heading: an asset, not an icon.
      // In the compact row even a wide wordmark shares the available width with the site name and touch controls.
      <img
        src={logoSrc}
        alt={logo.alt}
        height={28}
        style={{
          height: 28,
          width: 'auto',
          maxWidth: compact ? 28 : 160,
          objectFit: 'contain',
          // Keep the mark's own ground when the band differs or the system chooses the colours (D39, D88).
          backgroundColor: logoPlate(darkLogoGround, darkBand, forcedColors),
          forcedColorAdjust: 'none',
        }}
        onError={() => setFailedLogo(logoSrc)}
      />
    ) : undefined;
  const { place, links, current } = linksOf(menu, selected, location);
  // A drawer holds the menu's places; a menu with none has no drawer and no button for it.
  const hasPlaces = menu.items.length > 0;
  if (compact) {
    const bar = (
      <Band theme={band}>
        <HStack as="nav" aria-label={label} paddingInline={2} paddingBlock={1} vAlign="center">
          <StackItem size="fill">
            <Link {...siteLink} display="block" color="primary">
              <HStack as="span" gap={1} vAlign="center" minHeight={44}>
                {mark}
                <StackItem as="span" size="fill">
                  <Text type="label" size="sm" weight="bold" maxLines={1} hasTruncateTooltip={false}>
                    {menu.site.name}
                  </Text>
                  {subheading && (
                    <Text type="supporting" maxLines={1} hasTruncateTooltip={false}>
                      {subheading}
                    </Text>
                  )}
                </StackItem>
              </HStack>
            </Link>
          </StackItem>
          {end}
          {shell.isMobileNavEnabled ? (
            shell.hasAutoToggle && <MobileNavToggle label="Meny" />
          ) : hasPlaces ? (
            <Button
              label="Meny"
              icon={<Icon icon="menu" color="inherit" />}
              isIconOnly
              variant="ghost"
              aria-expanded={isOpen}
              onClick={() => setIsOpen(true)}
            />
          ) : null}
        </HStack>
      </Band>
    );
    if (shell.isMobileNavEnabled || !hasPlaces) return bar;
    return (
      <>
        {bar}
        <MobileNav
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          label={menu.site.name}
          header={
            <StackItem size="fill">
              <Text as="h2" type="large" weight="bold" wordBreak="break-word" display="block">
                {menu.site.name}
              </Text>
            </StackItem>
          }
        >
          {/* The menu's places, each with its own pages under it (D88): the header connector's menu and nothing else. */}
          <SideNavSection title={label} isHeaderHidden>
            {menu.items.map(item => (
              <PlaceRow key={item.id} item={item} selected={selected} current={current} home={home} />
            ))}
          </SideNavSection>
        </MobileNav>
      </>
    );
  }

  return (
    <>
      <Band theme={band}>
        <Bounded width={contentWidth}>
          <TopNav
            label={menu.site.name}
            heading={
              <TopNavHeading
                heading={menu.site.name}
                headingHref={siteLink.href}
                as={siteLink.as}
                subheading={subheading}
                logo={mark}
              />
            }
            centerContent={center}
            endContent={end}
          />
        </Bounded>
        {/* A menu with no places has no row for them: the band is the heading row alone. */}
        {menu.items.length > 0 ? (
          <Bounded width={contentWidth}>
            <TopNav
              label={label}
              startContent={
                // A row of places wraps when the installation has more than fit on one line (1.4.10), as the reference does.
                <HStack gap={0} wrap="wrap" vAlign="center">
                  {menu.items.map(item => (
                    <TopNavItem
                      key={item.id}
                      label={item.label}
                      {...bandLink(item.href, home)}
                      isSelected={item.id === selected}
                    />
                  ))}
                </HStack>
              }
            />
          </Bounded>
        ) : null}
      </Band>
      {place && links.length ? (
        // The row stands on the surface colour with a line under it, as the reference draws its white strip under the band.
        <Section variant="section" padding={0} dividers={['bottom']}>
          <Bounded width={contentWidth}>
            <TopNav
              label={place.label}
              startContent={
                <HStack gap={0} wrap="wrap" vAlign="center">
                  {links.map(link => (
                    <TopNavItem
                      key={link.id}
                      label={link.label}
                      {...bandLink(link.href, home)}
                      isSelected={link.id === current}
                    />
                  ))}
                </HStack>
              }
            />
          </Bounded>
        </Section>
      ) : null}
    </>
  );
}

/** A place in a drawer: a row, and under it its own pages, open when the place is the current one. */
function PlaceRow({
  item,
  selected,
  current,
  home,
}: {
  item: SiteMenuItem;
  selected: string | null;
  current: string | null;
  home: URL | undefined;
}) {
  const children = item.children ?? [];
  if (!children.length)
    return <SideNavItem label={item.label} {...bandLink(item.href, home)} isSelected={item.id === selected} />;
  return (
    <SideNavItem
      label={item.label}
      {...bandLink(item.href, home)}
      isSelected={item.id === selected}
      collapsible={{ defaultIsCollapsed: item.id !== selected }}
    >
      {children.map(link => (
        <SideNavItem key={link.id} label={link.label} {...bandLink(link.href, home)} isSelected={link.id === current} />
      ))}
    </SideNavItem>
  );
}
