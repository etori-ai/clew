// PROPOSED (2026-12-11, "one assistant, one catalogue"): an entrance with "Fråga AI" open beside it. The assistant is
// told what the entrance sets out, so a question about the work finds the tool that stands on the page, and the
// tool's start is filled in for the person to look over and press. What an entrance can set out is what the
// assistant can reach: two ways in to the same thing.
// v=a: the answer with a prepared start. v=tom: the pane before anything is asked.
import { HStack, VStack } from '@clew/ui';
import { PageFrame } from '../frame';
import { AskPane, Door, Drafted, Shell, variant } from '../proto';
import { Part, type Thing } from './Favoriter';

const FIGURES: Thing[] = [
  {
    id: 'avvikelse',
    kind: 'Ekonomi, avvikelse mot budget',
    name: 'Ekonomi',
    value: '−5,1 mnkr',
    line: 'Helårsprognos · Beslutsstödet',
    starred: true,
  },
  {
    id: 'fakturor',
    kind: 'Fakturor att attestera',
    name: 'Fakturor att attestera',
    value: '12',
    tone: 'warning',
    line: '3 förfaller i dag · Ekonomisystemet',
  },
  {
    id: 'bokslut',
    kind: 'Konton att stämma av',
    name: 'Konton att stämma av',
    value: '3',
    line: 'Månadsbokslut november · Ekonomisystemet',
  },
];
const TOOLS: Thing[] = [
  {
    id: 'rapport',
    kind: 'Verktyg · Eneo',
    name: 'Skapa månadsrapport',
    line: 'Månadsrapporten för en förvaltning, som ett dokument.',
    starred: true,
  },
  {
    id: 'uppfoljning',
    kind: 'Verktyg · Ekonomisystemet',
    name: 'Budgetuppföljning',
    line: 'Utfall mot budget per enhet och konto.',
    starred: true,
  },
  {
    id: 'attest',
    kind: 'Verktyg · Ekonomisystemet',
    name: 'Fakturor att attestera',
    line: 'Fakturor som väntar på din attest.',
  },
  {
    id: 'assistent',
    kind: 'Assistent · Eneo',
    name: 'Ekonomiassistenten',
    line: 'Svarar på frågor om kontering, attest och regler.',
    starred: true,
  },
];
const GUIDES: Thing[] = [
  {
    id: 'bokslut',
    kind: 'Vägledning',
    name: 'Månadsbokslut steg för steg',
    line: 'Vad som ska vara klart vilken dag, och vem som gör vad.',
  },
  {
    id: 'attestregler',
    kind: 'Länk · Intranätet',
    name: 'Attestreglemente',
    line: 'Vem som får attestera vad, och till vilket belopp.',
  },
];

const ANSWER = `I den här ingången finns verktyget **Skapa månadsrapport**. Det hämtar utfallet ur Ekonomisystemet och ger rapporten som ett dokument.

Jag har fyllt i period och förvaltning efter det du brukar välja. Du granskar och startar själv.`;

export default function IngangAI() {
  const asked = variant() !== 'tom';
  return (
    <Shell current={'tools' as never} corner={false} minAi unit="Ekonomiavdelningen">
      <PageFrame
        cards
        title="Ekonomi"
        meta="Läget, verktygen och vägledningen för dig som arbetar med ekonomi."
        actions={
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Door />
          </HStack>
        }
        aside={
          <AskPane
            open="Öppna i Min AI"
            about="Om ingången Ekonomi"
            subject="ingången Ekonomi"
            placeholder="Fråga om ingången Ekonomi"
            reach={{
              reads: [
                'Det som står i ingången: nyckeltal, verktyg och vägledning',
                'Ekonomisystemet och Beslutsstödet, som du',
              ],
              prepares: ['Starten av ett verktyg i ingången', 'En fråga till Ekonomiassistenten'],
              closed: ['Personalsystemet: stängt för assistenten av en administratör'],
            }}
            turns={
              asked
                ? [
                    {
                      asked: 'Jag behöver göra månadsrapporten för november.',
                      answer: ANSWER,
                      under: (
                        <Drafted
                          title="Skapa månadsrapport"
                          meta="Verktyg från Eneo · Period november 2026 · Barn- och utbildningsförvaltningen"
                          button="Granska och starta"
                        />
                      ),
                    },
                  ]
                : []
            }
          />
        }
      >
        <VStack gap={8}>
          <Part title="Läget" about="Nyckeltalen för det du följer." things={FIGURES} />
          <Part title="Verktyg" about="Det du gör i ekonomiarbetet, samlat från flera system." things={TOOLS} />
          <Part title="Vägledning" about="Så gör du, steg för steg." things={GUIDES} />
        </VStack>
      </PageFrame>
    </Shell>
  );
}
