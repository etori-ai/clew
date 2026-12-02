import type { ComponentProps } from 'react';
import { Heading, Link, Markdown } from '@clew/ui';
import { markdownAddress, markdownHeadingLevel, partAnchor } from '../../entrance-page';
import { goToPart } from './go-to-part';

type Components = NonNullable<ComponentProps<typeof Markdown>['components']>;

/** What a link out says after its words, as the entrance's cards say it (D111 rule 8). */
const NEW_TAB = '(öppnas i ny flik)';

/**
 * A link in a guidance page's text, underlined as a link in running text is (1.4.1), and held to the contract's rule
 * (`markdownAddress`): the web in a new tab that says so, an e-mail, a page inside Clew through the app's router, or a
 * part of this page, which it scrolls to and gives the focus. Any other address is drawn as the link's words alone, so
 * nothing leads where the rule does not allow, whatever the page was given. Astryx's `Markdown` has already drawn a
 * `javascript:` or `data:` link as its source text.
 */
const PageLink: Components['link'] = ({ href, children }) => {
  const address = markdownAddress(href);
  if (!address) return <>{children}</>;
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
            if (goToPart(anchor)) event.preventDefault();
          }}
        >
          {children}
        </Link>
      );
    }
  }
};

/** A heading in a page's text: never of the first two levels, which are the page's title and its parts. */
const PageHeading: Components['heading'] = ({ level, children }) => (
  <Heading level={markdownHeadingLevel(level)}>{children}</Heading>
);

/** A picture is not kept in a page's text (the contract's rule): whatever names one draws nothing and fetches nothing. */
const NoImage: Components['image'] = () => null;

const COMPONENTS: Components = { link: PageLink, heading: PageHeading, image: NoImage };

/**
 * A guidance page's Markdown (D165 item 3; the contract's rule beside `markdownProblem`), drawn by Astryx's `Markdown`:
 * raw HTML is drawn as the text it is (Astryx's parser keeps no HTML), a picture is dropped, every link is held to the
 * one rule for addresses, and a heading is of the third level or lower. No HTML is ever set from the text.
 */
export function PageMarkdown({ children }: { children: string }) {
  return <Markdown components={COMPONENTS}>{children}</Markdown>;
}
