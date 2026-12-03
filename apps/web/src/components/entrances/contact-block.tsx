import { useRef } from 'react';
import {
  Card,
  Collapsible,
  HStack,
  Link,
  MetadataList,
  MetadataListItem,
  PersonAvatar,
  StackItem,
  Text,
  VStack,
  useAnimatedLayout,
} from '@clew/ui';
import type { BlockOf } from '../../entrance-page';

/** A phone number's kind as a person's page names it (`person.tsx`, Kontakt). */
const PHONE = new Map([
  ['work', 'Arbete'],
  ['mobile', 'Mobil'],
  ['home', 'Hem'],
  ['fax', 'Fax'],
  ['pager', 'Personsökare'],
  ['other', 'Övrigt'],
]);

/**
 * A contact person (D165 items 3 and 9; board 12's "Behöver du stöd?"), the holder of the block's role for this reader as
 * the directory gives them: their portrait (through the person's photo route, initials without one), the name as the
 * way to their page as a colleague's name is everywhere (`personHref`; the name alone where there is none), what they
 * are called and their unit, the editor's line, and "Visa kontaktuppgifter", Astryx's fold-out (gliding open as every
 * fold-out in the app does), which opens the e-mail address and the phone numbers in the card, as a person's page lists
 * them under Kontakt. Nothing of the person is kept in the page.
 */
export function ContactBlock({
  block,
  personHref,
}: {
  block: BlockOf<'contact'>;
  personHref?: ((id: string) => string | null) | undefined;
}) {
  const { person } = block;
  const area = useRef<HTMLDivElement>(null);
  const animatedLayout = useAnimatedLayout({ containerRef: area });
  // A person with no page of their own (no user name in the directory) is named and reached here, and leads nowhere.
  const href = person.id ? (personHref?.(person.id) ?? null) : null;
  const about = [person.title, person.unit].filter(Boolean).join(', ');
  const phones = person.phones ?? [];
  const reachable = !!person.email || phones.length > 0;
  return (
    <Card padding={4}>
      <VStack gap={3} ref={area}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <PersonAvatar person={person} size="lg" />
          <StackItem size="fill">
            <VStack gap={0}>
              {href ? (
                <Link href={href} weight="bold" isStandalone>
                  {person.name}
                </Link>
              ) : (
                <Text weight="bold">{person.name}</Text>
              )}
              {about && (
                <Text type="supporting" color="secondary">
                  {about}
                </Text>
              )}
              {block.line && (
                <Text type="supporting" color="secondary">
                  {block.line}
                </Text>
              )}
            </VStack>
          </StackItem>
        </HStack>
        {/* Astryx's fold-out: its button says whether it is open and names what it opens only while that is there. */}
        {reachable && (
          <Collapsible
            defaultIsOpen={false}
            animatedLayout={animatedLayout}
            trigger={<Text weight="semibold">Visa kontaktuppgifter</Text>}
          >
            <VStack paddingBlockStart={2}>
              <MetadataList label={{ position: 'top' }}>
                {person.email && (
                  <MetadataListItem label="E-post">
                    <Link href={`mailto:${person.email}`}>{person.email}</Link>
                  </MetadataListItem>
                )}
                {phones.map((phone, i) => (
                  <MetadataListItem key={i} label={PHONE.get(phone.type) ?? phone.type}>
                    <Text>{phone.value.replace(/^tel:/i, '')}</Text>
                  </MetadataListItem>
                ))}
              </MetadataList>
            </VStack>
          </Collapsible>
        )}
      </VStack>
    </Card>
  );
}
