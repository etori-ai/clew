import type { ComponentProps } from 'react';
import type { PersonIdentity } from '@clew/contracts';
import { Avatar } from '@astryxdesign/core/Avatar';

/** A directory person has an id; a host or a historical invitation may supply just a display name. */
export type AvatarPerson = Pick<PersonIdentity, 'name' | 'hasPhoto'> & { id?: string };

/** Astryx draws initials when no portrait was published or the image fails to load. */
export function PersonAvatar({
  person,
  size,
  decorative = true,
  tooltip = false,
}: {
  person?: AvatarPerson;
  size?: ComponentProps<typeof Avatar>['size'];
  decorative?: boolean;
  tooltip?: boolean;
}) {
  const src = person?.hasPhoto && person.id ? `/api/people/${encodeURIComponent(person.id)}/photo` : undefined;
  // Astryx remembers a failed image. Start a fresh attempt when its publication changes, keeping the enclosing control mounted.
  return (
    <Avatar
      key={src}
      name={person?.name}
      src={src}
      size={size}
      tooltip={tooltip}
      aria-hidden={decorative || undefined}
    />
  );
}
