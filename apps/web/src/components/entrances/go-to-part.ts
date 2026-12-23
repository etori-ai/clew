/**
 * Takes the reader to a part of the guidance page (its heading, `partAnchor`): the heading is scrolled to the top of
 * whatever scrolls the page and takes the focus, so the next Tab goes on from there (2.4.3), as Astryx's `Outline` does
 * for its own links. The address says the part (`#part-…`) in place: one step back still leaves the page. Nothing happens
 * when the page has no such part.
 */
export function goToPart(anchor: string): boolean {
  const target = typeof document === 'undefined' ? null : document.getElementById(anchor);
  if (!target) return false;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  target.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  if (window.location.hash !== `#${anchor}`) window.history.replaceState(window.history.state, '', `#${anchor}`);
  return true;
}
