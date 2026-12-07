import { useEffect, useRef, useState } from 'react';
import { Button, Card, Heading, HStack, RadioList, RadioListItem, Text, VStack, useAnnounce } from '@clew/ui';
import { NO_OUTCOME, questionsResult, resultWords, rightAnswer, type BlockOf } from '../../entrance-page';
import { PageMarkdown } from './page-markdown';

/**
 * Questions with an outcome (D165 item 3): a test with right answers, a level guide by points, or a decision path. No
 * board draws the block, so it is drawn as the guide's test reads: every question at once, each Astryx's radio list,
 * then "Visa resultat" and "Börja om". The result is computed in the reader's browser by the contract's rule
 * (`questionsResult`) and sent nowhere: the number right and each question marked right or wrong with the right answer
 * named (`correct`), or the outcome (`points`), in a muted card under the buttons and said aloud; an answer's
 * explanation comes under its question with the result. A question left without an answer says so in its own field.
 * Changing an answer once the result is shown changes the result in place; "Börja om" takes every answer away.
 */
export function QuestionsBlock({ block, level }: { block: BlockOf<'questions'>; level: 2 | 3 }) {
  const announce = useAnnounce();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [shown, setShown] = useState(false);
  const result = questionsResult(block, chosen);
  const done = shown && result.kind !== 'incomplete';
  // The result is said once it is shown, and again when a changed answer changes it; never twice the same.
  const words = done ? resultWords(result) : null;
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (words === null || words === said.current) return;
    said.current = words;
    announce(words);
  }, [words, announce]);
  const show = () => {
    setShown(true);
    said.current = null;
    if (result.kind === 'incomplete')
      announce(
        `Svara på alla frågor först. ${result.unanswered.length === 1 ? 'En fråga saknar' : `${result.unanswered.length} frågor saknar`} svar.`,
      );
    else if (shown && words) announce(words);
  };
  return (
    <VStack gap={4}>
      {block.title && <Heading level={level}>{block.title}</Heading>}
      {block.questions.map(question => {
        const answer = question.answers.find(a => a.id === chosen[question.id]);
        const right = block.scoring === 'correct' ? rightAnswer(question) : undefined;
        const status =
          shown && !answer
            ? { type: 'error' as const, message: 'Välj ett svar.' }
            : done && answer && block.scoring === 'correct'
              ? answer.correct
                ? { type: 'success' as const, message: 'Rätt svar.' }
                : { type: 'error' as const, message: `Fel svar. Rätt svar: ${right?.label ?? ''}.` }
              : undefined;
        return (
          <VStack key={question.id} gap={2}>
            <RadioList
              label={question.text}
              value={answer?.id ?? ''}
              onChange={id => setChosen(was => ({ ...was, [question.id]: id }))}
              {...(status ? { status } : {})}
            >
              {question.answers.map(a => (
                <RadioListItem key={a.id} value={a.id} label={a.label} />
              ))}
            </RadioList>
            {done && answer?.explanation && <PageMarkdown level={level}>{answer.explanation}</PageMarkdown>}
          </VStack>
        );
      })}
      <HStack gap={3} wrap="wrap">
        <Button variant="secondary" label="Visa resultat" onClick={show} />
        <Button
          variant="ghost"
          label="Börja om"
          onClick={() => {
            setChosen({});
            setShown(false);
            said.current = null;
            announce('Svaren är borttagna. Du kan börja om.');
          }}
        />
      </HStack>
      {done && (
        <Card variant="muted" padding={4}>
          <VStack gap={2}>
            {result.kind === 'correct' && <Text weight="bold">{`${result.right} av ${result.of} rätt`}</Text>}
            {result.outcome ? (
              <>
                <Text weight="bold">{result.outcome.title}</Text>
                {result.outcome.text && <PageMarkdown level={level}>{result.outcome.text}</PageMarkdown>}
              </>
            ) : result.kind === 'points' ? (
              <Text>{NO_OUTCOME}</Text>
            ) : null}
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
