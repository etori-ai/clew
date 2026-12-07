import Ajv from 'ajv';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { ENTRANCE_MARKDOWN_DEPTH_MAX, EntranceDocumentSchema, type EntranceDocument } from '@clew/contracts/entrances';
import type { EntranceChecks, MarkdownNode } from '../ports';

/**
 * GitHub's footnotes are left out of the parse: the page's Markdown draws none, so `[^1]` is judged as the page draws
 * it, as text or a link by reference. Their syntax would also cost the parser a walk back over the whole text at every
 * `]` that closes nothing (`micromark-extension-gfm-footnote`'s potential call), quadratic in a text of brackets.
 */
const withoutFootnotes = {
  disable: { null: ['gfmFootnoteDefinition', 'gfmFootnoteCall', 'gfmPotentialFootnoteCall'] },
};
type Tree = ReturnType<typeof fromMarkdown>;
type TreeNode = { children?: TreeNode[] };

/** Whether a tree is deeper than `max` levels below its root, walked without recursion. */
function deeperThan(root: TreeNode, max: number): boolean {
  const stack: Array<[TreeNode, number]> = [[root, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (depth > max) return true;
    for (const child of node.children ?? []) stack.push([child, depth + 1]);
  }
  return false;
}

/**
 * The checks a document is held to, compiled once (D165; the module's `EntranceChecks` port). Pure computation with no
 * I/O, so the server (`composition/entrances.ts`) and the tests bind this one adapter:
 *
 * - `fits`: the document's contract as a validator Ajv compiles from `EntranceDocumentSchema`, as the routes compile
 *   theirs, some thirty times faster than interpreting the schema and counting a text's length by code point as the
 *   routes do.
 * - `parse`: a text as CommonMark with the extensions of GitHub Flavored Markdown that the page draws (tables,
 *   strikethrough, autolinks with and without brackets, task lists), by `micromark` through `mdast-util-from-markdown`,
 *   the reference parser, to the mdast tree the domain's rule walks (`markdownProblem`). GitHub's one change to the
 *   finished tree, which makes links of bare addresses, walks it by recursion and copies every node's ancestors as it
 *   goes; it runs only on a tree within the rule's depth, and a deeper tree, which the rule refuses whatever it holds,
 *   is returned without it. The reader's page draws the text with Astryx's own parser and GitHub's autolinks; judging
 *   the reference tree holds the stored, exported and published text to what any CommonMark renderer would draw, which
 *   is the promise of the document's schema.
 */
export function compiledChecks(): EntranceChecks {
  const fits = new Ajv({ allErrors: false }).compile<EntranceDocument>(EntranceDocumentSchema);
  const extensions = [gfm(), withoutFootnotes];
  const fromGfm = gfmFromMarkdown();
  const transforms = fromGfm.flatMap(extension => extension.transforms ?? []);
  const mdastExtensions = fromGfm.map(({ transforms: _transforms, ...extension }) => extension);
  return {
    fits: (document: unknown): document is EntranceDocument => fits(document),
    parse: markdown => {
      let tree: Tree = fromMarkdown(markdown, { extensions, mdastExtensions });
      if (!deeperThan(tree as TreeNode, ENTRANCE_MARKDOWN_DEPTH_MAX))
        for (const transform of transforms) tree = transform(tree) || tree;
      return tree as unknown as MarkdownNode;
    },
  };
}
