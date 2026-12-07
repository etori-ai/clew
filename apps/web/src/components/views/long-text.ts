/**
 * A record's free text (`long-text`, D164) as its entries: a text that holds several, such as the messages on a case,
 * has a line of only `---` between each and the next. One entry when it has none; an empty entry is left out.
 */
export const entriesOf = (value: string): string[] =>
  value
    .trim()
    .split(/(?:^|\n)[ \t]*---[ \t]*(?=\n|$)/)
    .map(entry => entry.trim())
    .filter(Boolean);
