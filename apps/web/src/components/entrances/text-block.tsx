import type { BlockOf } from '../../entrance-page';
import { PageMarkdown } from './page-markdown';

/**
 * Text (D165 item 3; board 12's opening words): paragraphs, lists, sub-headings, quotations and tables, drawn as the
 * page's Markdown (`PageMarkdown`), held to the contract's rule.
 */
export function TextBlock({ block, level }: { block: BlockOf<'text'>; level: 2 | 3 }) {
  return <PageMarkdown level={level}>{block.text}</PageMarkdown>;
}
