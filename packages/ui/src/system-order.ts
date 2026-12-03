/**
 * Where a connected system stands in the order the administrator registered the systems (D23, D71). The order is no
 * longer a colour: a category has no colour (D167 item 2), and the administration says the place in words.
 */

/** A Swedish ordinal: 1:a, 2:a, 3:e … 11:e, 12:e … 21:a. */
export const ordinalWord = (n: number) =>
  `${n}:${(n % 10 === 1 || n % 10 === 2) && n % 100 !== 11 && n % 100 !== 12 ? 'a' : 'e'}`;

/** Where a system stands in the order, in words: "2:a anslutna systemet", or "Clews egen" for a system of Clew's own. */
export const systemOrderWords = (ordinal: number | null) =>
  ordinal ? `${ordinalWord(ordinal)} anslutna systemet` : 'Clews egen';
