import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { createMarkdownPlugin, Link, Markdown } from '@clew/ui';
import { markdownAddress, pageMarkdownRule, partAnchor } from '../../entrance-page';
import { goToPart } from './go-to-part';

type Components = NonNullable<ComponentProps<typeof Markdown>['components']>;

/** What a link out says after its words, as the entrance's cards say it (D111 rule 8). */
const NEW_TAB = '(öppnas i ny flik)';

/**
 * The ids of the parts of the page the text stands on (`PageEntries` gives them): a link to `#<part>` leads only to one
 * of them. None known, no part link leads anywhere.
 */
export const PageParts = createContext<ReadonlySet<string>>(new Set());

/**
 * A link in a guidance page's text, underlined as a link in running text is (1.4.1), and held to the contract's rule
 * (`markdownAddress`): the web in a new tab that says so, an e-mail, a page inside Clew through the app's router, or a
 * part of this page that it has, which it scrolls to and gives the focus, the address keeping the rest of itself (its
 * way back). Any other address, and a part the page does not have, is drawn as the link's words alone, so nothing leads
 * where the rule does not allow, whatever the page was given. Astryx's `Markdown` has already drawn a `javascript:` or
 * `data:` link as its source text.
 */
function PageLink({ href, children }: { href: string; children: ReactNode }) {
  const parts = useContext(PageParts);
  const address = markdownAddress(href);
  if (!address || (address.kind === 'part' && !parts.has(address.id))) return <>{children}</>;
  switch (address.kind) {
    case 'out':
      return (
        <Link href={address.href} type="inherit" hasUnderline isExternalLink newTabLabel={NEW_TAB}>
          {children}
        </Link>
      );
    case 'mail':
    case 'inside':
      return (
        <Link href={address.href} type="inherit" hasUnderline>
          {children}
        </Link>
      );
    case 'part': {
      const anchor = partAnchor(address.id);
      return (
        <Link
          href={`#${anchor}`}
          type="inherit"
          hasUnderline
          onClick={event => {
            // The page takes the reader there itself: the router would drop the address's way back and add a step.
            event.preventDefault();
            goToPart(anchor);
          }}
        >
          {children}
        </Link>
      );
    }
  }
}

/** A picture is not kept in a page's text (the contract's rule): drawn as nothing should the rule's transform not run. */
const NoImage: Components['image'] = () => null;
const COMPONENTS: Components = { link: PageLink, image: NoImage };

/** The rule as Astryx's plugin, one for each level a block's headings start at, made once. */
const rule = (floor: 2 | 3) =>
  createMarkdownPlugin({
    name: floor === 2 ? 'clew-guidance-page-2' : 'clew-guidance-page-3',
    apiVersion: 1,
    transform: document => pageMarkdownRule(document, floor),
  });
const RULES = { 2: [rule(2)], 3: [rule(3)] } as const;

/**
 * A guidance page's Markdown (D165 item 3; the contract's rule beside `markdownProblem`), drawn by Astryx's `Markdown`
 * with its own spacing for every part: raw HTML is drawn as the text it is (Astryx's parser keeps no HTML); the rule's
 * transform (`pageMarkdownRule`) takes pictures away, with a link that held only one, sets the headings' levels under
 * the block's (`level`: 2 before the page's first part, 3 after one) and draws a task list as an ordinary list; an
 * address written bare or in angle brackets is a link (`autolink`), and every link is held to the one rule for
 * addresses. No HTML is ever set from the text.
 */
export function PageMarkdown({ children, level }: { children: string; level: 2 | 3 }) {
  return (
    <Markdown autolink="gfm" plugins={RULES[level]} components={COMPONENTS}>
      {children}
    </Markdown>
  );
}
