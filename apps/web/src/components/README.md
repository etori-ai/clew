# The web app's components

Components that read the session, the address or a query, grouped by what they belong to. A component that knows
nothing of Clew's data or its router is not here: it lives in `packages/ui/src/components` and is imported from
`@clew/ui` (its `README.md` lists them and what each is made of). Pages are in `../pages`; a page composes these and
sets no gap, inset or size of its own (`docs/reference/layout-measures.md`).

| Folder | What it holds | Files |
|---|---|---|
| `shell/` | The frame every page stands in: the shared header with Clew's pages (`shell.tsx`, `nav.tsx`), the page's column, title and card, with the assistant's pane at the column's end (`page-frame.tsx`, `page-header.tsx`), what the frame tells the parts inside it (`page-frame-context.ts`), the floating "Fråga AI" and what a page tells it (`assistant-corner.tsx`), the reminders' bell, a system that does not answer, the placeholders while a page loads, the first paint before the session is known, the administration's frame and a dialog's body | 12 |
| `hem/` | Hem's blocks: the answer under the line to ask (`answer.tsx`), "Mina verktyg", the things the person has starred in the entrances, drawn with the entrances' own cards in an entrance's section grid and read in two steps so Start never waits on a source (`my-tools.tsx`, D170), the unit's key figures (`lage.tsx`), the day (`today.tsx`), the news and the focus news, and the year plan's block with the row the year's page shares (`year-plan.tsx`) | 7 |
| `work/` | A work item wherever it is drawn: what it can do (`card.tsx`), the item itself (`work-item.tsx`), its row, its sections, the action dialog, the receipt notice, the review's recovery and the person's own action points | 11 |
| `conversation/` | The conversation: its state for the whole app (`conversation-context.tsx`), its turns (`turns.ts`), the transcript and the drafts in it, the box, the conversation beside a page and what a page is about (`page-conversation.tsx`), the pane for another system's assistant, a new conversation about a thing (`thing-panel.tsx`), and the working material handed in and listed in the box (`material-state.ts`, `material.tsx`), and what the assistant carried out alone, its receipt with Ångra (`acts-state.ts`, `acts.tsx`; Min AI's pages in `../pages/min-ai-*.tsx` word the person's own data with the same `acts-state.ts`) | 15 |
| `people/` | A person's, a unit's and a plan's page and what stands on them: the sections, the follow-up dialogue, a talk, registering a holding, starting an introduction | 8 |
| `views/` | A connector's declared view and what reads it: the view itself (`view.tsx`), a read for an address, the search's panel and its labels, the document reader, a free text's entries (`long-text.ts`) | 6 |
| `calendar/` | The calendar page's forms and dialogs: an entry opened, a new booking (in the pane and, on a phone, its dialog) and a move | 4 |
| `entrances/` | An audience entrance's and a guidance page's parts (D178): an item as a card (`item-card.tsx`, the entrance's, a page's and Start's "Mina verktyg": `ItemCard`, what a card says without its target, `ItemCardWords`, which the entrance's workspace draws, a placed figure as a tile, `FigureCard`, and the reader's star, `StarToggle`, D170; in an entrance's preview a card also carries what its editor is told of it, `mark`, and leads nowhere with its reason, `blocked`, D169), a guidance page's entries (`page-entries.tsx`, which the page and its editor's canvas both draw), one file per kind of block (`text-block.tsx`, `notice-block.tsx`, `cards-block.tsx`, `comparison-block.tsx`, `checklist-block.tsx`, `chooser-block.tsx`, `questions-block.tsx`, `copy-block.tsx`, `contact-block.tsx`), the page's Markdown held to the contract's rule (`page-markdown.tsx`), the page's own menu (`page-menu.tsx`, which the editor's preview draws too) and the way to a part (`go-to-part.ts`). They read no query, address or session: a card's way, an action's press and a person's page come in as props. A new kind of block is a file here and a case in `page-entries.tsx` | 14 |

| `tools/` | A tool of a connected system as its page draws it (D179): its form from the declaration, one Astryx input per kind of field (`tool-form.tsx`), and a run's result as text, a value or documents (`tool-result.tsx`). The page itself, with the run, is `../pages/source-tool.tsx` | 2 |

## Where a new component goes

1. If it reads no query, no address and no session, it is a Clew component: `packages/ui/src/components`.
2. Else in the folder of what it belongs to. A component two folders use stays in the folder of the thing it draws
   (a work item's row is `work/`, wherever it is listed).
3. A folder imports another folder's component by its path. Nothing here is re-exported through an index.
