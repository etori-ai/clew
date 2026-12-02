// PROPOSED, after the direction of 2026-12-02 (D164): Eneo makes and runs everything a model
// or a template touches, and Clew is where it is found and used. In Clew's conversation a file is not read by Clew's
// own assistant: the question and the file go to an assistant of Eneo's, which answers beside the conversation, under
// Eneo's rules. Turning what was just done into a tool is Eneo's to offer; the tool is kept in the person's own space
// there and shown in Clew under "Mina verktyg". A tool that exists is opened by Clew's assistant beside the
// conversation, drawn by Clew.
// Redrawn after a design review on 2026-12-02: the transcript and its box in ChatLayout, as the conversation's page
// has them; a file as a row of its own over the bubble, as the page draws what a question carries; one frame for
// whatever stands beside the conversation; the draft as facts and not as running text.
// v=a: a file handed over, answered beside the conversation. v=utkast: the tool as a draft, in Eneo's pane.
// v=verktyg: an existing tool opened beside the conversation.
import type { ReactNode } from 'react';
import {
  Button,
  Card,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  Heading,
  HStack,
  Icon,
  IconButton,
  Layout,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
  Markdown,
  MetadataList,
  MetadataListItem,
  Text,
  Token,
  VisuallyHidden,
  VStack,
} from '@clew/ui';
import {
  ArrowTopRightOnSquareIcon,
  ClipboardDocumentIcon,
  DocumentTextIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { PageFrame } from '../frame';
import { Box, Shell, variant } from '../proto';
import { Start } from './Granska';

const PANE = 520;
const ASKED = `Kan du granska det här hyresavtalet åt mig? Titta efter hyrestid och uppsägning, indexreglering, vem som ansvarar för underhåll och vad som gäller vid avflyttning. Säg vad jag bör fråga hyresvärden om.`;
const HANDED = `Jag läser inte filer själv. Du valde Dokumentassistenten i Eneo, kommunens AI-tjänst, så din fråga och filen har gått dit. Den svarar här bredvid.`;
const ANSWER = `Jag har läst avtalet, nio sidor. Fyra saker att ta upp med hyresvärden:

- **Hyrestid och förlängning (§ 3, sida 2).** Avtalet löper i fem år och förlängs sedan med tre år i taget om det inte sägs upp tolv månader före. Fråga om förlängningen kan kortas till ett år.
- **Index (§ 5, sida 3).** Hela hyran räknas upp med konsumentprisindex varje år. Fråga om bara en del av hyran kan indexeras.
- **Underhåll (§ 8, sida 5).** Du ansvarar för ytskikt och för installationer du själv har gjort. Fråga vad som räknas som din installation.
- **Avflyttning (§ 12, sida 8).** Lokalen ska återställas på din bekostnad. Fråga vilket skick som gäller.`;
const DRAFTED = `Jag har gjort ett utkast till ett verktyg av det vi just gjorde. Inget är sparat än.`;
const INSTRUCTIONS = `Titta efter hyrestid och uppsägning, indexreglering, vem som ansvarar för underhåll och vad som gäller vid avflyttning. Säg vad jag bör fråga hyresvärden om.`;
const OFFERED = `Det finns ett verktyg för det i ingången Chef: **Granska avtal**. Det jämför avtalet med kommunens checklista, punkt för punkt, och visar fynden bredvid avtalet.

Jag har öppnat det här bredvid med filen du bifogade. Välj checklista och tryck på Granska när du vill.`;

/** What the person sent: the file as a row of its own over their words, as the conversation's page draws it. */
function Asked({ file, children }: { file: string; children: string }) {
  return (
    <ChatMessage sender="user" name={<VisuallyHidden>Du</VisuallyHidden>}>
      <HStack gap={1} wrap="wrap">
        <Token size="md" label={file} icon={<Icon icon={DocumentTextIcon} size="sm" />} href="#" />
      </HStack>
      <ChatMessageBubble variant="filled">{children}</ChatMessageBubble>
    </ChatMessage>
  );
}
function Answered({
  name = 'Clew',
  children,
  under,
  measure = 680,
}: {
  name?: string;
  children: string;
  under?: ReactNode;
  measure?: number | string;
}) {
  return (
    <ChatMessage sender="assistant" name={name}>
      <ChatMessageBubble variant="ghost" width="100%">
        <VStack gap={4}>
          <Markdown density="compact" headingLevelStart={3} contentWidth={measure}>
            {children}
          </Markdown>
          {under}
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

/**
 * What stands beside the conversation, in one frame whatever it is: a title with a line that says what it is and
 * whose, the thing itself, and what the person can do with it at the foot.
 */
function Beside({
  title,
  line,
  close,
  head,
  children,
  foot,
  inset = 5,
}: {
  title: string;
  line: string;
  close: string;
  head?: ReactNode;
  children: ReactNode;
  foot: ReactNode;
  /** A transcript carries an inset of its own, so its pane gives it less: the names stand on the title's line. */
  inset?: 2 | 5;
}) {
  return (
    <VStack width={PANE} height="100%">
      <Card padding={0} height="100%">
        <Layout
          height="fill"
          header={
            <LayoutHeader padding={5} hasDivider>
              <VStack gap={1}>
                <HStack justify="between" vAlign="center" gap={3}>
                  <Heading level={2}>{title}</Heading>
                  <HStack gap={1} vAlign="center">
                    {head}
                    <IconButton size="sm" variant="ghost" label={close} icon={<Icon icon={XMarkIcon} size="sm" />} />
                  </HStack>
                </HStack>
                <Text type="supporting" color="secondary">
                  {line}
                </Text>
              </VStack>
            </LayoutHeader>
          }
          content={
            <LayoutContent padding={inset} role="complementary" label={title}>
              {children}
            </LayoutContent>
          }
          footer={<LayoutFooter padding={4}>{foot}</LayoutFooter>}
        />
      </Card>
    </VStack>
  );
}

/** The draft of a tool: what it is called, what it takes in, the instructions as they will be saved, what it gives. */
function Draft() {
  return (
    <VStack gap={4}>
      <Heading level={3}>Utkast: Granska hyresavtal</Heading>
      <MetadataList columns="single" label={{ position: 'start', width: 110 }}>
        <MetadataListItem label="Tar in">Ett hyresavtal som fil</MetadataListItem>
        <MetadataListItem label="Instruktioner">{INSTRUCTIONS}</MetadataListItem>
        <MetadataListItem label="Ger">Ett svar i text</MetadataListItem>
        <MetadataListItem label="Följer inte med">Filen och svaret från det här samtalet</MetadataListItem>
        <MetadataListItem label="Sparas">
          I ditt personliga utrymme i Eneo. Du hittar det sedan under Mina verktyg.
        </MetadataListItem>
      </MetadataList>
      <HStack gap={2} wrap="wrap">
        <Button size="sm" variant="primary" label="Spara verktyget" />
        <Button
          size="sm"
          variant="secondary"
          label="Ändra i Eneo"
          icon={<Icon icon={ArrowTopRightOnSquareIcon} size="sm" />}
          href="#"
        />
        <Button size="sm" variant="ghost" label="Släng utkastet" icon={<Icon icon={TrashIcon} size="sm" />} />
      </HStack>
    </VStack>
  );
}

export default function Samtal() {
  const v = variant();
  const tool = v === 'verktyg';
  const draft = v === 'utkast';
  return (
    <Shell current="talks" corner={false}>
      <PageFrame
        back={{ label: 'Samtal', href: '/conversations' }}
        title={tool ? 'Granska avtalet om lokalvård' : 'Granska hyresavtalet för lokalen'}
        meta={tool ? 'Samtal med Clew' : 'Samtal med Clew och Dokumentassistenten i Eneo'}
        label="Samtalet"
        scrollTabStop
        footer={
          <LayoutFooter padding={4} hasDivider={false}>
            <Box placeholder="Skriv till Clew" />
          </LayoutFooter>
        }
        aside={
          tool ? (
            <Beside
              title="Granska avtal"
              line="Verktyg från Eneo, kommunens AI-tjänst. Du hittar det också i ingången Chef."
              close="Stäng verktyget"
              foot={
                <HStack gap={2} wrap="wrap">
                  <Button variant="primary" label="Granska" />
                  <Button variant="secondary" label="Öppna verktygets sida" href="#" />
                </HStack>
              }
            >
              <Start note="" level={3} labelWidth={110} />
            </Beside>
          ) : (
            <Beside
              title="Dokumentassistenten"
              line="Assistent i Eneo, kommunens AI-tjänst. Samtalet med den sparas i din historik i Eneo."
              close="Stäng Dokumentassistenten"
              head={<Button size="sm" variant="secondary" label="Tillbaka till Clew" />}
              foot={<Box placeholder="Skriv till Dokumentassistenten" />}
              inset={2}
            >
              <ChatMessageList density="compact">
                <Asked file="hyresavtal-lokalen.pdf">{ASKED}</Asked>
                <Answered
                  name="Dokumentassistenten"
                  measure="100%"
                  under={
                    <HStack gap={2} wrap="wrap">
                      <Button size="sm" variant="secondary" label="Gör till verktyg" isDisabled={draft} />
                      <Button
                        size="sm"
                        variant="ghost"
                        label="Kopiera svaret"
                        icon={<Icon icon={ClipboardDocumentIcon} size="sm" />}
                      />
                    </HStack>
                  }
                >
                  {ANSWER}
                </Answered>
                {draft && (
                  <Answered name="Dokumentassistenten" measure="100%" under={<Draft />}>
                    {DRAFTED}
                  </Answered>
                )}
              </ChatMessageList>
            </Beside>
          )
        }
      >
        <VStack>
          <ChatMessageList density="compact">
            {tool ? (
              <>
                <Asked file="avtal-lokalvard-forskolor.pdf">
                  Kan du granska det här avtalet innan jag skriver under?
                </Asked>
                <Answered>{OFFERED}</Answered>
              </>
            ) : (
              <>
                <Asked file="hyresavtal-lokalen.pdf">{ASKED}</Asked>
                <Answered>{HANDED}</Answered>
              </>
            )}
          </ChatMessageList>
        </VStack>
      </PageFrame>
    </Shell>
  );
}
