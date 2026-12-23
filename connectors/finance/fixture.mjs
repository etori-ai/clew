// The generic economy system's records (D52: a kind of system, no vendor; the suppliers are made up). Generated from the
// day the fixture is seeded: two invoices matching one order fall due tomorrow, one without an order in a week, and the
// cost centre's forecast overshoots its budget. Refs are stable; only the dates move with the seed day.

export const UNIT = 'unit-skola';
export const costCentreOf = { [UNIT]: 'KS-4410' };

export const dateIn = date => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(date);
export const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const shortDate = day =>
  new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' }).format(new Date(day + 'T12:00:00'));
export const money = n =>
  new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 }).format(n);

export function seed(today) {
  const d = n => addDays(today, n);
  const invoices = [
    {
      ref: 'finance:inv:55120',
      supplier: 'Skolgrossisten',
      amount: 11200,
      due: d(1),
      order: '2026-0412',
      costCentre: 'KS-4410',
      account: 'Läromedel',
      issued: d(-13),
      // The invoice's own lines, drawn by `finance.preview` (D70): net amounts, the VAT line is added when drawn.
      lines: [
        { text: 'Läromedel matematik åk 4–6, 24 ex', amount: 6400 },
        { text: 'Lärarhandledning matematik, 4 ex', amount: 2560 },
      ],
    },
    {
      ref: 'finance:inv:55121',
      supplier: 'Skolgrossisten',
      amount: 7200,
      due: d(1),
      order: '2026-0412',
      costCentre: 'KS-4410',
      account: 'Läromedel',
      issued: d(-13),
      lines: [{ text: 'Skrivmaterial höstterminen', amount: 5760 }],
    },
    {
      ref: 'finance:inv:55140',
      supplier: 'Energibolaget',
      amount: 18650,
      due: d(8),
      order: '',
      costCentre: 'KS-4410',
      account: 'Lokaler',
      issued: d(-6),
      lines: [{ text: 'El och fjärrvärme, oktober', amount: 14920 }],
    },
  ];
  const budgets = [
    {
      costCentre: 'KS-4410',
      budget: 37_400_000,
      // The period's frame to date: the share of the year's budget the cost centre may have spent by now.
      frame: 32_550_000,
      outcome: 31_900_000,
      forecast: 38_110_000,
      // Without a sign: the reads say in words, or by their own sign, which side of the budget it is on.
      driver: 'vikarier, 710 tkr',
    },
  ];
  return { seededOn: today, invoices, budgets };
}
