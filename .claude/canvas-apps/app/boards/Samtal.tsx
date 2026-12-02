// PROPOSED, after the direction of 2026-12-02: Eneo makes and runs everything a model or a
// template touches, and Clew is where it is found and used. In Clew's conversation a file is not read by Clew's own
// assistant: the question and the file are handed to an assistant of Eneo's, which answers beside the conversation,
// under Eneo's rules for models and documents. Turning what was just done into a tool is Eneo's to offer; the tool is
// kept in the person's own space there and shown in Clew under "Mina verktyg". A tool that exists is opened by Clew's
// assistant beside the conversation, drawn by Clew.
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
  Text,
  Token,
  VStack,
} from '@clew/ui';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { PageFrame } from '../frame';
import { Box, Shell, variant } from '../proto';
import { Kind } from '../admin';
import { Start } from './Granska';

const ASKED = `Granska hyresavtalet för vår lokal. Titta efter hyrestid och uppsägning, indexreglering, vem som ansvarar för underhåll och vad som gäller vid avflyttning. Säg vad jag bör fråga hyresvärden om.`;
const HANDED = `Filer läses av assistenten i Eneo, där kommunens regler för modeller och dokument gäller. Du valde att fortsätta där, så frågan och filen står bredvid.`;
const ANSWER = `Jag har läst avtalet, nio sidor. Fyra saker att ta upp med hyresvärden:

- **Hyrestid och förlängning (§ 3, sida 2).** Avtalet löper i fem år och förlängs sedan med tre år i taget om det inte sägs upp tolv månader före. Fråga om förlängningen kan kortas till ett år.
- **Index (§ 5, sida 3).** Hela hyran räknas upp med konsumentprisindex varje år. Fråga om bara en del av hyran kan indexeras.
- **Underhåll (§ 8, sida 5).** Du ansvarar för ytskikt och för installationer du själv har gjort. Fråga vad som räknas som din installation.
- **Avflyttning (§ 12, sida 8).** Lokalen ska återställas på din bekostnad. Fråga vilket skick som gäller.`;
const DRAFTED = `Jag har gjort ett utkast till ett verktyg av det vi just gjorde.

- **Namn:** Granska hyresavtal
- **Tar in:** ett hyresavtal som fil
- **Instruktioner:** det du bad mig om, med dina ord
- **Ger:** ett svar i text

Filen och svaret följer inte med. Verktyget sparas i ditt personliga utrymme i Eneo och syns sedan under Mina verktyg på Startsidan.`;
const OFFERED = `Det finns ett verktyg för det i ingången Chef: **Granska avtal**. Det jämför avtalet med kommunens checklista, punkt för punkt, och visar fynden bredvid avtalet.

Jag har öppnat det bredvid med filen du bifogade. Välj checklista och tryck på Granska när du vill.`;

/** What the person sent: the file they attached and their words. */
function Asked({ file, children }: { file: string; children: string }) {
  return (
    <ChatMessage sender="user">
      <ChatMessageBubble>
        <VStack gap={2} hAlign="start">
          <Token size="sm" label={file} />
          <Text>{children}</Text>
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}
function Answered({ name = 'Assistenten', children, under }: { name?: string; children: string; under?: ReactNode }) {
  return (
    <ChatMessage sender="assistant" name={name}>
      <ChatMessageBubble variant="ghost" width="100%">
        <VStack gap={3}>
          <Markdown density="compact" headingLevelStart={3}>
            {children}
          </Markdown>
          {under}
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

/** Another system's assistant, talked to beside the conversation, with a box of its own: its words are its own. */
function EneoPane({ children, box = 'Skriv till assistenten i Eneo' }: { children: ReactNode; box?: string }) {
  return (
    <VStack width={520} height="100%">
      <Card padding={0} height="100%">
        <Layout
          height="fill"
          header={
            <LayoutHeader padding={5} hasDivider>
              <HStack justify="between" vAlign="start" gap={3}>
                <VStack gap={0.5}>
                  <Kind>Assistent · Eneo</Kind>
                  <Heading level={2}>Dokumentassistenten</Heading>
                </VStack>
                <HStack gap={1} vAlign="center">
                  <Button size="sm" variant="ghost" label="Lämna tillbaka" />
                  <IconButton size="sm" variant="ghost" label="Stäng" icon={<Icon icon={XMarkIcon} size="sm" />} />
                </HStack>
              </HStack>
            </LayoutHeader>
          }
          content={
            <LayoutContent padding={5} role="complementary" label="Dokumentassistenten">
              <ChatMessageList density="compact">{children}</ChatMessageList>
            </LayoutContent>
          }
          footer={
            <LayoutFooter padding={4}>
              <Box placeholder={box} />
            </LayoutFooter>
          }
        />
      </Card>
    </VStack>
  );
}
/** A tool beside the conversation: one card, with what it is, the tool as Clew draws it, and its own buttons. */
function ToolBeside({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <VStack width={480} height="100%">
      <Card padding={5} height="100%">
        <VStack gap={5}>
          <HStack justify="between" vAlign="start" gap={3}>
            <VStack gap={0.5}>
              <Kind>Verktyg · Eneo</Kind>
              <Heading level={2}>Granska avtal</Heading>
            </VStack>
            <IconButton size="sm" variant="ghost" label="Stäng" icon={<Icon icon={XMarkIcon} size="sm" />} />
          </HStack>
          {children}
          <HStack gap={2} wrap="wrap">
            {actions}
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

export default function Samtal() {
  const v = variant();
  const tool = v === 'verktyg';
  const draft = v === 'utkast';
  return (
    <Shell current={'conversations' as never} corner={false}>
      <PageFrame
        back={{ label: 'Samtal', href: '/conversations' }}
        title={tool ? 'Granska avtalet om lokalvård' : 'Granska hyresavtalet för lokalen'}
        meta="Samtal med assistenten"
        label="Samtalet"
        scrollTabStop
        footer={<Box placeholder="Skriv till assistenten" />}
        aside={
          tool ? (
            <ToolBeside
              actions={
                <>
                  <Button variant="primary" label="Granska" />
                  <Button variant="ghost" label="Öppna verktygets sida" href="#" />
                </>
              }
            >
              <Start note="" />
            </ToolBeside>
          ) : (
            <EneoPane>
              <Asked file="hyresavtal-lokalen.pdf">{ASKED}</Asked>
              <Answered
                name="Dokumentassistenten"
                under={
                  <HStack gap={2} wrap="wrap">
                    <Button size="sm" variant="ghost" label="Kopiera svaret" />
                    <Button size="sm" variant="secondary" label="Gör till verktyg" />
                  </HStack>
                }
              >
                {ANSWER}
              </Answered>
              {draft && (
                <Answered
                  name="Dokumentassistenten"
                  under={
                    <HStack gap={2} wrap="wrap">
                      <Button size="sm" variant="primary" label="Spara verktyget" />
                      <Button size="sm" variant="secondary" label="Ändra i Eneo" />
                      <Button size="sm" variant="ghost" label="Släng utkastet" />
                    </HStack>
                  }
                >
                  {DRAFTED}
                </Answered>
              )}
            </EneoPane>
          )
        }
      >
        <VStack maxWidth={820}>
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
                <Asked file="hyresavtal-lokalen.pdf">Kan du granska det här hyresavtalet åt mig?</Asked>
                <Answered>{HANDED}</Answered>
              </>
            )}
          </ChatMessageList>
        </VStack>
      </PageFrame>
    </Shell>
  );
}
