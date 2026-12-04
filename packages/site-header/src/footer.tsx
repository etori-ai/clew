import { use, type ReactNode } from 'react';
import { Section } from '@astryxdesign/core/Section';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { List, ListItem } from '@astryxdesign/core/List';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Theme, ThemeContext, type DefinedTheme } from '@astryxdesign/core/theme';
import { DOT } from '@clew/ui/dot';
import { PageLink, useDarkSiteHeader } from './site-header';

/** One line of a column: plain text, or a link where it has an address (the band's address rules, D88). */
export type SiteFooterLine = Readonly<{ text: string; href?: string | undefined }>;
/** The footer's columns as the header's holder answers them (D167): up to four, each a heading and its lines. */
export type SiteFooterContent = Readonly<{
  columns: ReadonlyArray<Readonly<{ title: string; lines: readonly SiteFooterLine[] }>>;
}>;
/** The steps of Astryx's spacing scale a host may inset the footer's content by, as it insets its page. */
type Inset = 2 | 3 | 4 | 5 | 6 | 8;

export type SiteFooterProps = Readonly<{
  /** The holder's columns; none, or no holder, is the last line alone. */
  footer?: SiteFooterContent | null | undefined;
  /** The last line's name: the installation's own. */
  site: string;
  /** After the name on the last line: the organisation, as the installation's logo names it. */
  organisation?: string | undefined;
  /** The footer's colours, `createFooterTheme` from `@clew/ui/theme`. Without it the footer keeps the page's surface. */
  theme?: DefinedTheme | undefined;
  /** The width the footer's content is bounded to and centred in, as the header's rows are (D130). */
  contentWidth?: number | undefined;
  /** The content's inset at both sides: the host's page gutter, so the columns start on the page's lines. */
  inset?: Inset;
  /**
   * The landmark the footer is. `contentinfo` (a `<footer>`) where the footer stands outside the page's `main`, as on
   * a page whose document scrolls. `region`, named by `label`, where the host's content scrolls inside its `main` and
   * the footer scrolls with it (Clew's shell, Astryx's `AppShell` at the window's height): a `contentinfo` inside `main`
   * is not a landmark of the page's top level, and a `<footer>` there is none at all.
   */
  landmark?: 'contentinfo' | 'region';
  /** The region's name. */
  label?: string;
}>;

/** The footer's content on the page's own lines: bounded and centred, with the host's gutter. */
function Bounded({ width, inset, children }: { width: number | undefined; inset: Inset; children: ReactNode }) {
  return (
    <HStack justify="center">
      <VStack width="100%" {...(width ? { maxWidth: width } : {})} paddingInline={inset}>
        {children}
      </VStack>
    </HStack>
  );
}

/** A line: a link where it has an address, a whole-page load as the band's places are (D87 item 2), else its text. */
function Line({ line }: { line: SiteFooterLine }) {
  return line.href ? (
    // Underlined, so a link is told from a line of text by more than its colour, which on the band's ground is the same
    // (1.4.1).
    <Link href={line.href} as={PageLink} hasUnderline isStandalone>
      {line.text}
    </Link>
  ) : (
    <Text>{line.text}</Text>
  );
}

/**
 * The footer the intranet and Clew share (D167 items 1 and 9): Astryx ships no footer, so this is Astryx's own parts and
 * nothing else, in a nested theme made the way the band's is (`createFooterTheme`), with no CSS of its own. The holder's
 * columns stand side by side in a `Grid`, four at most and one under the other on a narrow window, each a level-2
 * heading that names the list of its lines; under them a rule and one line with the installation's name and the
 * organisation, which is Clew's and stands alone where the holder gives no columns. In the light appearance the footer
 * is the band's colour; in the dark one it is darker than the page, with a line over it, as the band has one under it.
 */
export function SiteFooter({
  footer,
  site,
  organisation,
  theme,
  contentWidth,
  inset = 8,
  landmark = 'contentinfo',
  label = 'Sidfot',
}: SiteFooterProps) {
  const mode = use(ThemeContext)?.mode ?? 'system';
  const dark = useDarkSiteHeader();
  const columns = footer?.columns ?? [];
  const last = (
    <HStack gap={0} wrap="wrap">
      <Text type="supporting" weight="bold">
        {site}
      </Text>
      {organisation ? (
        <Text type="supporting">
          {DOT}
          {organisation}
        </Text>
      ) : null}
    </HStack>
  );
  const body = (
    <Section variant="section" padding={0} {...(dark ? { dividers: ['top' as const] } : {})}>
      <Bounded width={contentWidth} inset={inset}>
        <VStack
          as={landmark === 'contentinfo' ? 'footer' : 'section'}
          {...(landmark === 'region' ? { 'aria-label': label } : {})}
          gap={columns.length ? 6 : 0}
          paddingBlock={columns.length ? 8 : 4}
        >
          {columns.length ? (
            <Grid columns={{ minWidth: 200, max: 4 }} columnGap={8} rowGap={6}>
              {columns.map((column, index) => (
                <List
                  key={`${index}-${column.title}`}
                  density="compact"
                  edge="flush"
                  // A heading of the page's second level, drawn at the fourth: a column's title, not a part of the page.
                  header={
                    <Heading level={4} accessibilityLevel={2}>
                      {column.title}
                    </Heading>
                  }
                >
                  {column.lines.map((line, at) => (
                    <ListItem key={`${at}-${line.text}`} label={<Line line={line} />} />
                  ))}
                </List>
              ))}
            </Grid>
          ) : null}
          {columns.length ? (
            <VStack gap={4}>
              <Divider />
              {last}
            </VStack>
          ) : (
            last
          )}
        </VStack>
      </Bounded>
    </Section>
  );
  return theme ? (
    <Theme theme={theme} mode={mode}>
      {body}
    </Theme>
  ) : (
    body
  );
}
