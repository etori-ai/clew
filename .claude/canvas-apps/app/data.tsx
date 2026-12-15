// Scratch, never committed. One invented day for a manager, the same on every board.
export interface Item {
  id: string;
  title: string;
  about: string;
  from: string;
  due: string;
  tone: 'error' | 'warning' | 'neutral';
}
export const NEEDS: Item[] = [
  {
    id: 'leave',
    title: 'Ledighetsansökan från Anna Lindqvist',
    about: 'Semester 24–28 november',
    from: 'Personalsystemet',
    due: 'I dag',
    tone: 'error',
  },
  {
    id: 'invoice',
    title: 'Attestera faktura, läromedel åk 4–6',
    about: '4 812 kr · kostnadsställe 4410',
    from: 'Ekonomisystemet',
    due: 'I dag',
    tone: 'error',
  },
  {
    id: 'incident',
    title: 'Tillbud: halkolycka på skolgården',
    about: 'Anmäld av Sara Nyström',
    from: 'Avvikelsesystemet',
    due: 'Försenad 2 dagar',
    tone: 'error',
  },
  {
    id: 'rehab',
    title: 'Uppföljning med Jonas Ek',
    about: 'Sjukfrånvaro dag 15',
    from: 'Personalsystemet',
    due: 'I morgon',
    tone: 'warning',
  },
  {
    id: 'plan',
    title: 'Bekräfta introduktionsplan för Omar Haddad',
    about: 'Börjar 1 december',
    from: 'Introduktion',
    due: 'Fredag',
    tone: 'neutral',
  },
  {
    id: 'order',
    title: 'Godkänn beställning: bärbar dator',
    about: 'Till Omar Haddad',
    from: 'Servicedesk',
    due: '27 nov',
    tone: 'neutral',
  },
  {
    id: 'talk',
    title: 'Boka medarbetarsamtal med Lena Öberg',
    about: 'Senast i december',
    from: 'Medarbetarsamtal',
    due: '12 dec',
    tone: 'neutral',
  },
];
export const DAY = [
  { at: '08.30', title: 'Ledningsgrupp', meta: 'Konferensrum Selånger' },
  { at: '10.00', title: 'Utvecklingssamtal åk 5', meta: 'Tre samtal, till 11.30' },
  { at: '13.00', title: 'Elevhälsoteam', meta: 'Teams' },
  { at: '15.15', title: 'Arbetsplatsträff', meta: 'Personalrummet' },
];
export const NEWS = [
  { day: '18 november', title: 'Friskvårdsbidraget 2027: nya regler från årsskiftet' },
  { day: '17 november', title: 'Medarbetarenkäten öppnar på måndag' },
  { day: '14 november', title: 'Julledigheten: ansök senast 20 november' },
];
export const FIGURES = [
  { label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warning' as const, line: 'Bevaka · mål 5,0 %', foot: 'Personal' },
  { label: 'Budgetavvikelse', value: '−1,8 %', tone: 'error' as const, line: 'Åtgärda · mål ±1,0 %', foot: 'Ekonomi' },
  { label: 'Behöriga lärare', value: '86 %', tone: 'success' as const, line: 'Bra · mål 80 %', foot: 'Kompetens' },
  { label: 'Medarbetarsamtal', value: '31 av 38', tone: undefined, line: 'Klara i år', foot: 'Personal' },
];
