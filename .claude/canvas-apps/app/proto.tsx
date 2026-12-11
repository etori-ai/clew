// The branch `assistant-beside-every-page` (its D130 to D132) drawn inside main's shell (the
// startsidan prototype's look, main's D130): the real shared header, the real layout components, and one proposed part,
// the assistant's pane as a card in the shell's column.
import { useMemo, type ReactNode } from 'react';
import {
  AppShell,
  Badge,
  Button,
  Card,
  ChatComposer,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  DropdownMenu,
  DropdownMenuItem,
  Heading,
  HStack,
  Icon,
  IconButton,
  Layout,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
  Link,
  List,
  ListItem,
  Markdown,
  StackItem,
  Text,
  Token,
  VStack,
  SparklesIcon,
  useAppearance,
} from '@clew/ui';
import { createHeaderBandTheme } from '@clew/ui/theme';
import { SiteHeader, SiteHeaderPerson, type SiteMenu } from '@clew/site-header';
import {
  ArrowsPointingOutIcon,
  BellIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
  EyeIcon,
  PencilSquareIcon,
  LockClosedIcon,
} from '@heroicons/react/24/outline';
import { SHELL_WIDTH, useBranding } from './branding';

export const variant = () => new URLSearchParams(location.search).get('v') ?? 'a';

export type Place = 'start' | 'todo' | 'calendar' | 'staff' | 'lage' | 'talks';
const MENU: SiteMenu = {
  version: 1,
  site: { name: 'Startsidan', href: '/' },
  items: [
    { id: 'start', label: 'Start', href: '/' },
    { id: 'anstallning', label: 'Anställning och arbetsmiljö', href: '/intranat/anstallning-arbetsmiljo' },
    { id: 'ekonomi', label: 'Ekonomi och styrning', href: '/intranat/ekonomi-styrning' },
    { id: 'kompetens', label: 'Kompetensförsörjning', href: '/intranat/kompetensforsorjning' },
    { id: 'organisation', label: 'Organisation', href: '/intranat/organisation' },
  ],
} as SiteMenu;
const PAGES = [
  { id: 'todo', label: 'Att göra', href: '/todo', count: 7, countLabel: 'behöver dig' },
  { id: 'calendar', label: 'Kalender', href: '/calendar' },
  { id: 'staff', label: 'Personal', href: '/staff' },
  { id: 'lage', label: 'Läget', href: '/lage' },
  { id: 'talks', label: 'Samtal', href: '/conversations' },
];

/** The floating "Fråga AI" of main's D130 item 10, as `assistant-corner.tsx` draws it. */
export function Corner({ label = 'Fråga AI' }: { label?: string }) {
  return (
    <div style={{ position: 'fixed', insetBlockEnd: 24, insetInlineEnd: 24, zIndex: 10 }}>
      <Button
        variant="ai"
        label={label}
        icon={<Icon icon={SparklesIcon} color="inherit" />}
        size="lg"
        elevation="med"
      />
    </div>
  );
}

/** Main's shell: the shared header's band and Clew's pages under it, no rail, the page in a centred column. */
/** ALTERNATIVE door: "Fråga AI" as an ordinary button, at the end of the title's line or of the menu row. */
export const Door = ({ size = 'md' }: { size?: 'sm' | 'md' }) => (
  <Button variant="ai" size={size} label="Fråga AI" icon={<Icon icon={SparklesIcon} color="inherit" size="sm" />} />
);

export function Shell({
  current,
  corner = true,
  menuDoor = false,
  minAi = false,
  unit = 'Skönsmons skola',
  children,
}: {
  current: Place;
  corner?: boolean;
  menuDoor?: boolean;
  /** PROPOSED (2026-12-11): the place "Samtal" is called "Min AI". */
  minAi?: boolean;
  unit?: string;
  children: ReactNode;
}) {
  const { mode, setMode, isPersistent } = useAppearance();
  const branding = useBranding();
  const band = useMemo(() => createHeaderBandTheme(branding), [branding]);
  return (
    <AppShell
      height="fill"
      variant="wash"
      contentPadding={0}
      mobileNav={false}
      topNav={
        <SiteHeader
          menu={MENU}
          selected="start"
          location={window.location.origin + '/'}
          hostNavigation={{ homeHref: '/', locationKey: 'board' }}
          logo={branding.logo}
          band={band}
          contentWidth={SHELL_WIDTH}
          pages={minAi ? PAGES.map(p => (p.id === 'talks' ? { ...p, label: 'Min AI' } : p)) : PAGES}
          currentPage={current === 'start' ? null : current}
          pagesLabel="Mina sidor"
          pagesEnd={
            <HStack gap={2} vAlign="center">
              <DropdownMenu button={{ label: 'Verktyg', variant: 'ghost' }}>
                <DropdownMenuItem label="Alla verktyg" />
              </DropdownMenu>
              {menuDoor && <Door size="sm" />}
            </HStack>
          }
          end={
            <HStack gap={2} vAlign="center">
              <Button
                label="Sök"
                isIconOnly
                icon={<Icon icon={MagnifyingGlassIcon} size="sm" />}
                variant="ghost"
                size="sm"
              />
              <Button
                label="Påminnelser: 2"
                icon={<Icon icon={BellIcon} size="sm" />}
                variant="ghost"
                size="sm"
                endContent={<Badge variant="error" label="2" />}
              >
                {''}
              </Button>
              <SiteHeaderPerson
                name="Hillevi Berg"
                description={unit}
                onSignOut={() => {}}
                appearance={{ mode, onChange: setMode, isPersistent }}
                pageHref="/people/me"
              />
            </HStack>
          }
        />
      }
    >
      {children}
      {corner && <Corner />}
    </AppShell>
  );
}

/** The assistant's round mark, as Hem's ask pill draws it (`Card` variant `ai-mark`). */
export const AiMark = () => (
  <Card variant="ai-mark" padding={1.5}>
    <Icon icon={SparklesIcon} color="inherit" size="sm" />
  </Card>
);

export interface Turn {
  asked: string;
  answer: string;
  /** Under the answer: a row for an action the assistant has filled in, or a row that leads to the conversation. */
  under?: ReactNode;
}
/** The conversation, drawn by the same Astryx Chat parts in the pane, under an item and on the conversation's page. */
export function Talk({ turns, name = 'Assistenten' }: { turns: Turn[]; name?: string }) {
  return (
    <ChatMessageList density="compact">
      {turns.flatMap((t, i) => [
        <ChatMessage key={`q${i}`} sender="user">
          <ChatMessageBubble>{t.asked}</ChatMessageBubble>
        </ChatMessage>,
        <ChatMessage key={`a${i}`} sender="assistant" name={name}>
          <ChatMessageBubble variant="ghost" width="100%">
            <VStack gap={3}>
              <Markdown density="compact" headingLevelStart={3}>
                {t.answer}
              </Markdown>
              {t.under}
            </VStack>
          </ChatMessageBubble>
        </ChatMessage>,
      ])}
    </ChatMessageList>
  );
}
export const Box = ({ placeholder }: { placeholder: string }) => (
  <ChatComposer onSubmit={() => {}} placeholder={placeholder} elevation="none" density="compact" />
);

/**
 * An action the assistant has filled in about what stands open (the branch's D130 rule 8 and D132). It is a row in the
 * prototype's own language for something that needs the person: the 4 px edge, here in the assistant's blue. Nothing
 * is sent before the person's own button in the action's dialog.
 */
export function Drafted({
  title,
  meta,
  button = 'Granska och skicka',
}: {
  title: string;
  meta: string;
  button?: string;
}) {
  return (
    <Card variant="row-info" padding={3}>
      <VStack gap={2} paddingInlineStart={2}>
        <VStack gap={0.5}>
          <Text type="eyebrow">Ifyllt åt dig</Text>
          <Text weight="bold">{title}</Text>
          <Text type="supporting" color="secondary">
            {meta}
          </Text>
        </VStack>
        <HStack gap={2} wrap="wrap">
          <Button size="sm" variant="primary" label={button} />
        </HStack>
      </VStack>
    </Card>
  );
}
/** Where an answer needs more room than the pane has: one row that says what it is and leads to the conversation. */
export function NeedsRoom({ what }: { what: string }) {
  return (
    <Card variant="row-neutral" padding={3}>
      <HStack justify="between" vAlign="center" gap={3} wrap="wrap" paddingInlineStart={2}>
        <Text type="supporting" color="secondary">
          {what}
        </Text>
        <Button size="sm" variant="secondary" label="Visa i samtalet" />
      </HStack>
    </Card>
  );
}

export interface Reach {
  reads: string[];
  prepares?: string[];
  closed?: string[];
}
/**
 * PROPOSED. What the pane says before anything is asked (the branch's D130 rule 10: most people who use the system are
 * not used to assistants). Every line is built from what the assistant is allowed here, never free text: the reads it
 * may make for this person on this page, the actions of what stands open that it may fill in, and the systems it may
 * not read.
 */
export function Explains({ subject, reach }: { subject: string; reach: Reach }) {
  return (
    <VStack gap={5}>
      <VStack gap={2}>
        <Heading level={3}>{`Fråga om ${subject}`}</Heading>
        <Text>Svaret visas här, bredvid sidan, och finns kvar när du kommer tillbaka.</Text>
      </VStack>
      <VStack gap={1}>
        <Text type="eyebrow">Det här kan jag läsa här</Text>
        <List density="compact" aria-label="Det här kan jag läsa här">
          {reach.reads.map(r => (
            <ListItem key={r} startContent={<Icon icon={EyeIcon} size="sm" color="secondary" />} label={r} />
          ))}
        </List>
      </VStack>
      {reach.prepares && (
        <VStack gap={1}>
          <Text type="eyebrow">Det här kan jag fylla i åt dig</Text>
          <List density="compact" aria-label="Det här kan jag fylla i åt dig">
            {reach.prepares.map(r => (
              <ListItem key={r} startContent={<Icon icon={PencilSquareIcon} size="sm" color="secondary" />} label={r} />
            ))}
          </List>
          <Text type="supporting" color="secondary">
            Du granskar och skickar alltid själv.
          </Text>
        </VStack>
      )}
      {reach.closed && (
        <VStack gap={1}>
          <Text type="eyebrow">Det här kan jag inte läsa</Text>
          <List density="compact" aria-label="Det här kan jag inte läsa">
            {reach.closed.map(r => (
              <ListItem key={r} startContent={<Icon icon={LockClosedIcon} size="sm" color="secondary" />} label={r} />
            ))}
          </List>
        </VStack>
      )}
      <Text type="supporting" color="secondary">
        Behöver frågan mer plats? Öppna som samtal: där får den hela sidan, med tabeller och dokument, och finns sedan
        under Samtal.
      </Text>
    </VStack>
  );
}

export const PANE = 400;
interface PaneProps {
  /** What the button that moves the question to a page of its own says: "Öppna som samtal", or "Öppna i Min AI". */
  open?: string;
  about: string;
  turns: Turn[];
  placeholder: string;
  subject: string;
  reach: Reach;
}
/** The pane's inside: its mark and heading, what it is about in words, the conversation and the box. It shows no thing. */
export function AskPaneInner({ about, turns, placeholder, subject, reach, open = 'Öppna som samtal' }: PaneProps) {
  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader padding={5} hasDivider>
          <VStack gap={2}>
            <HStack justify="between" vAlign="center" gap={3}>
              <HStack gap={3} vAlign="center">
                <AiMark />
                <Heading level={2}>Fråga AI</Heading>
              </HStack>
              <HStack gap={1} vAlign="center">
                <Button size="sm" variant="ghost" label={open} icon={<Icon icon={ArrowsPointingOutIcon} size="sm" />} />
                <IconButton size="sm" variant="ghost" label="Stäng" icon={<Icon icon={XMarkIcon} size="sm" />} />
              </HStack>
            </HStack>
            <Text type="supporting" color="secondary">
              {about}
            </Text>
          </VStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={5} role="complementary" label="Fråga AI">
          {turns.length === 0 ? (
            <Explains subject={subject} reach={reach} />
          ) : (
            <Talk turns={turns} name={open === 'Öppna som samtal' ? 'Assistenten' : 'Min AI'} />
          )}
        </LayoutContent>
      }
      footer={
        <LayoutFooter padding={4}>
          <Box placeholder={placeholder} />
        </LayoutFooter>
      }
    />
  );
}
/**
 * PROPOSED: the assistant's pane, one card at the end of the shell's column (the branch's D130 rule 3, in main's
 * form language, where everything on the ground is a card).
 */
export function AskPane({ width = PANE, ...pane }: PaneProps & { width?: number }) {
  return (
    <VStack width={width} height="100%">
      <Card padding={0} height="100%">
        <AskPaneInner {...pane} />
      </Card>
    </VStack>
  );
}

/** A source's name as a row shows it. */
export const From = ({ label }: { label: string }) => <Token size="sm" label={label} />;
export { StackItem, Link };
