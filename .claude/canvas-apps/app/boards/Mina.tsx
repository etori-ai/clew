// PROPOSED, after the direction of 2026-12-02: a person's own tools are made and kept in
// Eneo, in the person's own space there. Clew shows them as a personal entrance, "Mina verktyg", with one reader, and
// draws each tool when it is opened. Nothing of them is stored in Clew.
// Redrawn after a design review on 2026-12-02: where the tools live is said once, under the title; a row's name opens
// the tool and its one button says by its mark that it leaves Clew.
import { Button, Card, HStack, Icon, Link, List, ListItem, Text, VStack } from '@clew/ui';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { PageFrame } from '../frame';
import { Door, Shell } from '../proto';

const TOOLS = [
  {
    name: 'Granska hyresavtal',
    about: 'Går igenom ett hyresavtal för en lokal och säger vad jag bör fråga hyresvärden om.',
    facts: 'Gjort från ett samtal den 28 november. Använt 4 gånger.',
  },
  {
    name: 'Sammanfatta mötesanteckningar',
    about: 'Gör mina anteckningar till beslut, uppgifter och frågor som är kvar.',
    facts: 'Gjort från ett samtal den 14 november. Använt 11 gånger.',
  },
];

export default function Mina() {
  return (
    <Shell current={'tools' as never} corner={false}>
      <PageFrame
        cards
        title="Mina verktyg"
        meta="Bara du ser dem. De finns i ditt personliga utrymme i Eneo, kommunens AI-tjänst, och det är där du gör nya."
        actions={
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              variant="secondary"
              label="Nytt verktyg i Eneo"
              icon={<Icon icon={ArrowTopRightOnSquareIcon} />}
              href="#"
            />
            <Door />
          </HStack>
        }
      >
        <VStack gap={3}>
          <Card padding={2}>
            <List hasDividers aria-label="Mina verktyg">
              {TOOLS.map(tool => (
                <ListItem
                  key={tool.name}
                  label={
                    <Link href="#" color="primary" weight="semibold">
                      {tool.name}
                    </Link>
                  }
                  description={
                    <VStack gap={0.5} hAlign="start">
                      <Text type="supporting" color="secondary">
                        {tool.about}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {tool.facts}
                      </Text>
                    </VStack>
                  }
                  endContent={
                    <Button
                      size="sm"
                      variant="ghost"
                      label="Ändra i Eneo"
                      aria-label={`Ändra i Eneo: ${tool.name}`}
                      icon={<Icon icon={ArrowTopRightOnSquareIcon} size="sm" />}
                      href="#"
                    />
                  }
                />
              ))}
            </List>
          </Card>
        </VStack>
      </PageFrame>
    </Shell>
  );
}
