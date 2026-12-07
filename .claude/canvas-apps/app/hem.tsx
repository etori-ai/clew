// Scratch, never committed. Hem as main draws it (`apps/web/src/pages/start.tsx`, `components/hem/*`), with sample data.
import { useMemo, type ReactNode } from 'react';
import {
  Badge,
  BoardCard,
  Button,
  Card,
  CARD_GAP,
  FigureRow,
  Heading,
  HStack,
  Icon,
  KeyFigure,
  Link,
  List,
  ListItem,
  SparklesIcon,
  StackItem,
  StatusRow,
  Text,
  TextInput,
  Theme,
  VStack,
  useAppearance,
} from '@clew/ui';
import { createAskFieldTheme } from '@clew/ui/theme';
import { DOT } from '@clew/ui/dot';
import { useBranding } from './branding';
import { DAY, FIGURES, NEEDS, NEWS, type Item } from './data';

/** Hem's line to ask, the pill of main's D130 item 14. */
export function AskPill({ value = '' }: { value?: string }) {
  const { mode } = useAppearance();
  const branding = useBranding();
  const askTheme = useMemo(() => createAskFieldTheme(branding), [branding]);
  return (
    <Theme theme={askTheme} mode={mode}>
      <Card variant="ask" padding={2}>
        <HStack gap={3} vAlign="center" paddingInlineStart={3}>
          <Card variant="ai-mark" padding={2}>
            <Icon icon={SparklesIcon} color="inherit" />
          </Card>
          <StackItem size="fill">
            <TextInput
              label="Fråga assistenten"
              isLabelHidden
              size="lg"
              placeholder="Vad vill du göra?"
              value={value}
              onChange={() => {}}
            />
          </StackItem>
          <Button label="Fråga AI" variant="ai" size="lg" />
        </HStack>
      </Card>
    </Theme>
  );
}

export function FocusNews({
  eyebrow,
  title,
  line,
  buttons,
}: {
  eyebrow: string;
  title: string;
  line: string;
  buttons: ReactNode;
}) {
  return (
    <Card variant="blue" padding={8}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Text type="eyebrow" color="primary">
            {eyebrow}
          </Text>
          <Heading level={2} type="display-3">
            {title}
          </Heading>
          <Text>{line}</Text>
        </VStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          {buttons}
        </HStack>
      </VStack>
    </Card>
  );
}

export function Lage() {
  return (
    <VStack gap={3}>
      <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
        <Heading level={2}>Läget på Skönsmons skola</Heading>
        <Link href="#">Enhetens sida</Link>
      </HStack>
      <FigureRow>
        {FIGURES.map(f => (
          <KeyFigure
            key={f.label}
            label={f.label}
            value={f.value}
            tone={f.tone}
            line={f.line}
            foot={f.foot}
            href="#"
            name={f.label}
          />
        ))}
      </FigureRow>
    </VStack>
  );
}

export const NeedRow = ({ t }: { t: Item }) => (
  <StatusRow
    status={t.tone}
    title={t.title}
    meta={[t.from, t.about].join(DOT)}
    href="#"
    end={<Badge variant={t.tone === 'neutral' ? 'neutral' : t.tone} label={t.due} />}
  />
);
export function Needs({ rows = 4 }: { rows?: number }) {
  return (
    <BoardCard
      id="behover-dig"
      title="Behöver dig"
      count={NEEDS.length}
      countLabel="behöver dig"
      action={<Link href="#">Visa alla</Link>}
    >
      <VStack gap={2}>
        {NEEDS.slice(0, rows).map(t => (
          <NeedRow key={t.id} t={t} />
        ))}
      </VStack>
    </BoardCard>
  );
}
export function Today() {
  return (
    <BoardCard id="i-dag" title="I dag" list action={<Link href="#">Kalender</Link>}>
      <List hasDividers aria-label="I dag">
        {DAY.map(d => (
          <ListItem key={d.at} startContent={<Text weight="bold">{d.at}</Text>} label={d.title} description={d.meta} />
        ))}
      </List>
    </BoardCard>
  );
}
export function News() {
  return (
    <BoardCard id="nyheter" title="Nyheter" list action={<Link href="#">Alla nyheter</Link>}>
      <List hasDividers aria-label="Nyheter">
        {NEWS.map(n => (
          <ListItem
            key={n.title}
            label={
              <Link href="#" color="primary" weight="bold" maxLines={3}>
                {n.title}
              </Link>
            }
            description={n.day}
          />
        ))}
      </List>
    </BoardCard>
  );
}
/** The board's two columns (main's D130 item 7): the wide one with what needs the person, a narrow one of 360 px. */
export function Board({ stacked = false, rows }: { stacked?: boolean; rows?: number }) {
  return stacked ? (
    <VStack gap={CARD_GAP}>
      <Needs rows={rows} />
      <Today />
      <News />
    </VStack>
  ) : (
    <HStack gap={CARD_GAP} vAlign="start">
      <StackItem size="fill">
        <Needs rows={rows} />
      </StackItem>
      <VStack gap={CARD_GAP} width={360}>
        <Today />
        <News />
      </VStack>
    </HStack>
  );
}
