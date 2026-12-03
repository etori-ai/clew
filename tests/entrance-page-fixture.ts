import {
  ENTRANCE_DOCUMENT_MAX,
  ENTRANCE_PAGES_MAX,
  ENTRANCE_PAGE_BLOCKS_MAX,
  type EntranceDocument,
  type EntrancePage,
} from '@clew/contracts/entrances';

/**
 * A guidance page with every kind of block the format holds (D165 item 3), every option and every optional field set,
 * after "Kommunicera evenemang" of board 12: what the store keeps and an export carries. Two of its kinds, files and an
 * assistant, are not usable yet, so a draft may not hold this page as it is (`usablePage` leaves them out). Synthetic.
 */
export function everyBlockPage(key = 'evenemang', slug = 'kommunicera-evenemang'): EntrancePage {
  return {
    key,
    slug,
    title: 'Kommunicera evenemang',
    line: 'Vem du behöver nå, en tidplan och kanaler efter evenemangets storlek.',
    blocks: [
      {
        kind: 'text',
        id: 'intro',
        text: 'Ett evenemang berör fler än dem som kommer. Börja med dem som **påverkas mest**, och berätta i god tid.\n\n### Tidplan\n\n1. Sex veckor före\n2. Två veckor före\n\n| Kanal | När |\n|---|---|\n| Brev | Två veckor före |\n\nLäs mer på [kommunens webb](https://www.example.se/evenemang) eller [Personal](/people) och skriv till <info@example.se>.',
      },
      { kind: 'part', id: 'grupper', heading: 'Tre grupper behöver olika information', short: 'Vem du når' },
      {
        kind: 'cards',
        id: 'kort',
        layout: 'grid',
        cards: [
          { id: 'besokare', title: 'Besökarna', text: '- Tid, plats och program\n- Hur man tar sig dit' },
          { id: 'boende', title: 'Boende i närheten', figure: '70 %', text: 'av de boende läser brevet i brevlådan.' },
          {
            id: 'utskick',
            item: {
              kind: 'link',
              key: 'utskick-lank',
              address: 'https://intranat.example.se/utskick',
              name: 'Informationsutskick',
              line: 'Utskick till dem som påverkas.',
            },
          },
        ],
      },
      {
        kind: 'cards',
        id: 'steg',
        layout: 'steps',
        cards: [
          { id: 'steg-1', title: 'Planera' },
          { id: 'steg-2', title: 'Genomför' },
        ],
      },
      {
        kind: 'notice',
        id: 'notis',
        tone: 'info',
        title: 'Informera dem som påverkas, inte bara dem som ska komma',
        text: 'Den som får veta i tid hör sällan av sig.',
      },
      { kind: 'notice', id: 'varning', tone: 'warning', title: 'Ett gammalt besked som inte stämmer' },
      { kind: 'part', id: 'kanaler', heading: 'Välj kanal efter hur stort evenemanget är', short: 'Kanaler' },
      {
        kind: 'chooser',
        id: 'valjare',
        question: 'Hur stort är evenemanget?',
        as: 'tabs',
        options: [
          { id: 'litet', label: 'Litet', text: 'Mejl och intranät räcker.' },
          { id: 'gata', label: 'Stänger gator', title: 'Direkta kanaler först', text: '- Brev\n- Skyltar' },
        ],
      },
      {
        kind: 'comparison',
        id: 'jamforelse',
        columns: [
          { title: 'Gör så här', mark: 'good', text: '- Det viktigaste först' },
          { title: 'Undvik', mark: 'bad', text: '- Bakgrund först' },
        ],
      },
      {
        kind: 'checklist',
        id: 'lista',
        groups: [
          {
            id: 'fore',
            title: 'Före evenemanget',
            items: [
              { id: 'innehall', label: 'Vad, var och när står först', description: 'Med veckodag och klockslag.' },
              { id: 'kontakt', label: 'Det finns en kontaktperson' },
            ],
          },
          { id: 'efter', title: 'Efter evenemanget', items: [{ id: 'tack', label: 'Du har tackat' }] },
        ],
      },
      {
        kind: 'questions',
        id: 'test',
        title: 'Testa dig',
        scoring: 'correct',
        questions: [
          {
            id: 'q1',
            text: 'När skickar du brevet?',
            answers: [
              { id: 'a1', label: 'Två veckor före', correct: true, explanation: 'Då hinner alla planera.' },
              { id: 'a2', label: 'Dagen före' },
            ],
          },
        ],
        outcomes: [{ id: 'bra', title: 'Bra', text: 'Du kan det här.', min: 1, max: 1 }],
      },
      {
        kind: 'questions',
        id: 'niva',
        scoring: 'points',
        questions: [
          {
            id: 'n1',
            text: 'Hur många påverkas?',
            answers: [
              { id: 'n1a', label: 'Få', points: 0 },
              { id: 'n1b', label: 'Många', points: 2 },
              { id: 'n1c', label: 'Vet inte', outcome: 'fraga' },
            ],
          },
        ],
        outcomes: [
          { id: 'lag', title: 'Låg nivå', min: 0, max: 1 },
          { id: 'hog', title: 'Hög nivå', min: 2 },
          { id: 'fraga', title: 'Fråga en kommunikatör' },
        ],
      },
      { kind: 'copy', id: 'kopiera', title: 'Mening till brevet', text: 'Vägen är avstängd lördag 14 juni kl. 8–18.' },
      {
        kind: 'files',
        id: 'filer',
        files: [{ id: 'mall', name: 'Mall för brev', description: 'Word', file: 'templates/brev.docx' }],
      },
      { kind: 'part', id: 'stod', heading: 'Behöver du stöd?', short: 'Stöd' },
      {
        kind: 'contact',
        id: 'kontakt-person',
        role: { kind: 'position', code: 'kommunikator' },
        line: 'Kommunikationsansvarig för din förvaltning.',
      },
      { kind: 'contact', id: 'chefen', role: { kind: 'manager' } },
      { kind: 'assistant', id: 'guiden', assistant: 'eneo:guide', line: 'Frågor om guiden.' },
    ],
  };
}
/** The same page without the two kinds of block that are not usable yet: a page a draft may hold. */
export function usablePage(key = 'evenemang', slug = 'kommunicera-evenemang'): EntrancePage {
  const page = everyBlockPage(key, slug);
  return { ...page, blocks: page.blocks.filter(entry => entry.kind !== 'files' && entry.kind !== 'assistant') };
}
/**
 * A document as large as the contract lets one be, made of usable pages (`ENTRANCE_DOCUMENT_MAX` characters of JSON, all
 * but the last text block's worth): forty pages under one view, each filled with the usable page's blocks again and
 * again under fresh ids, then text blocks until the limit. For what a document of the largest size costs.
 */
export function largestDocument(): EntranceDocument {
  const pages: EntrancePage[] = [];
  for (let p = 0; p < ENTRANCE_PAGES_MAX; p++) {
    const base = usablePage(`p${p}`, `sida-${p}`);
    const blocks: EntrancePage['blocks'] = [];
    for (let r = 0; blocks.length + base.blocks.length <= ENTRANCE_PAGE_BLOCKS_MAX / 2; r++)
      blocks.push(
        ...(JSON.parse(
          JSON.stringify(base.blocks)
            .replace(/"(id|key)":"([a-z0-9-]+)"/g, (_m, field, value) => `"${field}":"${value}-${p}-${r}"`)
            .replace(/"outcome":"([a-z0-9-]+)"/g, (_m, value) => `"outcome":"${value}-${p}-${r}"`),
        ) as EntrancePage['blocks']),
      );
    pages.push({ ...base, blocks });
  }
  const document: EntranceDocument = {
    name: 'Kommunikation',
    audience: { mode: 'all' },
    views: [
      {
        key: 'alla',
        name: 'Alla',
        opensFirstFor: { mode: 'all' },
        sections: [
          {
            key: 'sidor',
            heading: 'Sidor',
            items: pages.map(p => ({ kind: 'page', key: `till-${p.key}`, page: p.key })),
          },
        ],
      },
    ],
    pages,
  };
  const paragraph = 'Den som får veta i tid hör sällan av sig, och den som vet vad som gäller kan planera sin dag. ';
  let size = JSON.stringify(document).length;
  for (const page of pages)
    while (page.blocks.length < ENTRANCE_PAGE_BLOCKS_MAX) {
      const block = { kind: 'text' as const, id: `fyllnad-${page.blocks.length}`, text: paragraph.repeat(120).trim() };
      const grows = JSON.stringify(block).length + 1;
      if (size + grows > ENTRANCE_DOCUMENT_MAX) return document;
      page.blocks.push(block);
      size += grows;
    }
  return document;
}
