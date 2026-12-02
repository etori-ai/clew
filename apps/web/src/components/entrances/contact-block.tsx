import { useId, useState } from 'react';
import {
  Button,
  Card,
  HStack,
  Link,
  MetadataList,
  MetadataListItem,
  PersonAvatar,
  StackItem,
  Text,
  VStack,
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
 * are called and their unit, the editor's line, and "Visa kontaktuppgifter", which opens the e-mail address and the
 * phone numbers in the card, as a person's page lists them under Kontakt. Nothing of the person is kept in the page.
 */
export function ContactBlock({
  block,
  personHref,
}: {
  block: BlockOf<'contact'>;
  personHref?: ((id: string) => string | null) | undefined;
}) {
  const { person } = block;
  const details = useId();
  const [open, setOpen] = useState(false);
  const href = personHref?.(person.id) ?? null;
  const about = [person.title, person.unit].filter(Boolean).join(', ');
  const phones = person.phones ?? [];
  const reachable = !!person.email || phones.length > 0;
  return (
    <Card padding={4}>
      <VStack gap={3}>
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
          {reachable && (
            <Button
              variant="secondary"
              label={open ? 'Dölj kontaktuppgifter' : 'Visa kontaktuppgifter'}
              aria-expanded={open}
              aria-controls={details}
              onClick={() => setOpen(was => !was)}
            />
          )}
        </HStack>
        {reachable && open && (
          <VStack id={details}>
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
        )}
      </VStack>
    </Card>
  );
}
