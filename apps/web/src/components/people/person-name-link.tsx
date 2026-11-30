import { ENTITY_KEY_MAX } from '@clew/contracts';
import { Link, Text } from '@clew/ui';
import { useLocation } from 'react-router';
import { personPageFrom } from '../../person-address';

type ProfilePerson = { id: string; name: string; userName: string | null; enabled: boolean };

/**
 * Only active directory accounts that a source can be asked about have a profile page, and its address is the person's id
 * (D122). Keep the list's filters in the return link.
 */
export function usePersonPageHref(person: ProfilePerson) {
  const location = useLocation();
  if (!person.enabled || !person.userName || [...person.userName].length > ENTITY_KEY_MAX) return null;
  return personPageFrom(location.pathname, location.search, person.id);
}

export function PersonNameLink({ person }: { person: ProfilePerson }) {
  const href = usePersonPageHref(person);
  if (!href) return <Text weight="semibold">{person.name}</Text>;
  return (
    <Link href={href} weight="semibold" hasUnderline>
      {person.name}
    </Link>
  );
}
