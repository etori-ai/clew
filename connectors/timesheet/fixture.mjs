// The generic time-reporting system's records (D52: a kind of system, no vendor). Its roster is the same ward the HR
// system schedules, generated for three weeks around the seed day, weekdays only: the two systems agree on who works
// when because a municipality's HR and time systems share the roster, not because this file imports anything.

export const UNIT = 'unit-skola';
export const WARD = 'Björken';
// The people the time system registers, by their employment number: the user name Clew knows them by and their name. The
// same people under the same numbers as the HR system has at the school, which `tests/unit/timesheet-connector.test.ts`
// holds the two to; nothing is ever matched by name.
export const people = {
  'hr:emp:1001': { userName: 'anna', name: 'Anna Lindqvist' },
  'hr:emp:1002': { userName: 'erik', name: 'Erik Sandström' },
  'hr:emp:1003': { userName: 'maria', name: 'Maria Källström' },
  'hr:emp:1004': { userName: 'johan', name: 'Johan Byström' },
  'hr:emp:1005': { userName: 'hassan', name: 'Hassan Ali' },
  'hr:emp:1006': { userName: 'lena', name: 'Lena Öhman' },
  'hr:emp:1007': { userName: 'omar', name: 'Omar Haddad' },
  'hr:emp:1008': { userName: 'sara', name: 'Sara Nyström' },
  'hr:emp:1009': { userName: 'per', name: 'Per Lindahl' },
  'hr:emp:1010': { userName: 'mona', name: 'Mona Berg' },
  'hr:emp:1011': { userName: 'jonas', name: 'Jonas Kask' },
  'hr:emp:1012': { userName: 'aisha', name: 'Aisha El Amin' },
  'hr:emp:1013': { userName: 'karin', name: 'Karin Lindqvist' },
  'hr:emp:1014': { userName: 'lars.bergstrom', name: 'Lars Bergström' },
  'hr:emp:1015': { userName: 'maria.eriksson', name: 'Maria Eriksson' },
  'hr:emp:1016': { userName: 'omar.hosseini', name: 'Omar Hosseini' },
  'hr:emp:1017': { userName: 'petra.karlsson', name: 'Petra Karlsson' },
  'hr:emp:1018': { userName: 'sven.lundgren', name: 'Sven Lundgren' },
  'hr:emp:1019': { userName: 'yusuf.lindqvist', name: 'Yusuf Lindqvist' },
};
// The unit's staff, of whom the ward's four are on the roster. A write answers for these alone, and a shift names no
// one else.
export const staffOf = { [UNIT]: Object.keys(people) };
// The substitutes the staffing pool has booked for the ward on a weekday (D52: synthetic), for the figure on Hem (D54).
export const substitutesOf = { [UNIT]: 2 };

export const dateIn = date => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(date);
export const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const shortDate = day =>
  new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' }).format(new Date(day + 'T12:00:00'));
const isWeekday = day => {
  const n = new Date(day + 'T12:00:00Z').getUTCDay();
  return n >= 1 && n <= 5;
};

export function seed(today) {
  const shifts = [];
  for (let n = -7; n <= 14; n++) {
    const date = addDays(today, n);
    if (!isWeekday(date)) continue;
    for (const [employee, start, end] of [
      ['hr:emp:1005', '07:00', '16:00'],
      ['hr:emp:1006', '07:00', '16:00'],
      ['hr:emp:1007', '07:00', '16:00'],
      ['hr:emp:1012', '12:00', '20:00'],
    ])
      shifts.push({ employee, unitId: UNIT, date, start, end, ward: WARD });
  }
  return { seededOn: today, shifts };
}
