import { useState } from 'react';
import { PersonAvatar, type AvatarPerson } from '@clew/ui/person-avatar';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Item } from '@astryxdesign/core/Item';
import { useLinkComponent } from '@astryxdesign/core/Link';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Text } from '@astryxdesign/core/Text';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { Icon, type IconType } from '@astryxdesign/core/Icon';
import {
  ArrowRightStartOnRectangleIcon,
  ChevronRightIcon,
  ComputerDesktopIcon,
  MoonIcon,
  SunIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import type { ColorMode } from '@clew/ui/appearance-preference';
import { Flyout } from '@clew/ui/flyout';
import { useCompactSiteHeader } from './site-header';

/** A page of the host's in the person's settings: its name, its address and its icon (`Icon`'s `icon`). */
export type SiteHeaderPersonLink = Readonly<{ label: string; href: string; icon: IconType }>;

export type SiteHeaderAppearance = Readonly<{
  mode: ColorMode;
  onChange: (mode: ColorMode) => void;
  /** False when the browser refuses to keep the choice (D39): the settings then say so instead of claiming it was saved. */
  isPersistent?: boolean;
}>;

/** One row of "Visa som": what the host chooses by (`value`), its name, and a word under it. */
export type SiteHeaderViewAsOption = Readonly<{ value: string; label: string; description?: string }>;
/**
 * "Visa som" (D167 item 6): one choice among what the host says the person may be seen as, such as the web app's
 * assignments, with the one chosen. The host decides what a choice steers and keeps it; the header only draws the
 * group, and only when there are two options or more.
 */
export type SiteHeaderViewAs = Readonly<{
  options: readonly SiteHeaderViewAsOption[];
  value: string;
  onChange: (value: string) => void;
}>;

type PersonProps = AvatarPerson & {
  /** Under the name on the band and in the settings: the person's unit or role, as the host knows it. */
  description?: string;
  /**
   * In the settings in place of `description`, when the band's short form leaves something out: every unit of a person
   * who holds several, where the band says the first and how many more (D135).
   */
  detail?: string;
  onSignOut?: () => void;
  appearance?: SiteHeaderAppearance;
  /**
   * The person's own page in the host, when it has one (D130): "Min sida" in the settings, through the host's router.
   * Without a rail the band's person is the one place of the shell that leads there.
   */
  pageHref?: string;
  /**
   * The host's pages that belong to the person's account rather than to a place, after "Min sida" and through the
   * host's router: the web app's Administration, for a person who may open any of its sections (D167 item 3).
   */
  links?: readonly SiteHeaderPersonLink[];
  /** "Visa som" first in the settings, when the host gives two options or more (D167 item 6). */
  viewAs?: SiteHeaderViewAs;
  /** What the settings open in: under the person (the web app), or a dialog where a popover cannot hold the focus (the embed). */
  surface?: 'popover' | 'dialog';
};

/**
 * The signed-in person at the end of the shared header (D87), one composition for every host so the portal and the
 * intranet draw the same control, and the one way to the person's settings (D39, amended 2026-11-23). Three parts,
 * each with one job:
 *
 * - `PersonButton`: the control on the band, one button for the whole of the person.
 * - "Visa som" when the host gives two options or more (`viewAs`, D167 item 6), `AppearanceChoice` and the ways on
 *   (`pageHref`, the host's `links`, `onSignOut`): what the settings hold. The web app's Administration is among the
 *   links (D167 item 3), so it is reached from the person on every page.
 * - The surface they open in. In the web app a `Flyout` (`@clew/ui`): directly under the person with a pointer, a low
 *   sheet with a close button beside the name on a touch phone. Inside the intranet's shadow root an Astryx `Dialog`
 *   (`surface="dialog"`): Astryx's popover and its `DropdownMenu` find the focus through `document.activeElement`,
 *   which in a shadow root is the `<site-header>` element, so a popover there opens with the focus on its surface,
 *   does not keep Tab inside and leaves the focus on the page's body when Esc closes it (2.4.3). A native `<dialog>`
 *   and native radios work by keyboard in both places.
 *
 * A person with no available settings or actions has a static identity on the band.
 */
export function SiteHeaderPerson({
  description,
  onSignOut,
  appearance,
  pageHref,
  links = [],
  detail,
  viewAs,
  surface = 'popover',
  ...person
}: PersonProps) {
  const { name } = person;
  const compact = useCompactSiteHeader();
  const PageLink = useLinkComponent();
  const [isOpen, setIsOpen] = useState(false);
  // "Visa som" is a choice only between two options or more: with one or none there is no group (D167 item 6).
  const choice = viewAs && viewAs.options.length > 1 ? viewAs : null;
  if (!onSignOut && !appearance && !pageHref && !links.length && !choice)
    return (
      <HStack gap={2} vAlign="center">
        <PersonAvatar person={person} size={compact ? 'xsm' : 'sm'} decorative={!compact} />
        {compact ? null : <Text>{name}</Text>}
      </HStack>
    );
  const line = detail ?? description;
  const close = () => setIsOpen(false);
  const accountRows = (
    <>
      {choice ? (
        <>
          <ViewAsChoice viewAs={choice} />
          {pageHref || links.length || appearance ? <Divider /> : null}
        </>
      ) : null}
      {pageHref ? (
        <Item
          as={PageLink}
          role="link"
          href={pageHref}
          onClick={close}
          label={<Text weight="bold">Min sida</Text>}
          startContent={<Icon icon={UserIcon} />}
          endContent={<Icon icon={ChevronRightIcon} size="sm" />}
        />
      ) : null}
      {links.map(link => (
        <Item
          key={link.href}
          as={PageLink}
          role="link"
          href={link.href}
          onClick={close}
          label={<Text weight="bold">{link.label}</Text>}
          startContent={<Icon icon={link.icon} />}
          endContent={<Icon icon={ChevronRightIcon} size="sm" />}
        />
      ))}
      {appearance ? <AppearanceChoice appearance={appearance} embedded={surface === 'dialog'} /> : null}
      {onSignOut ? (
        <>
          <Divider />
          <Item
            as="button"
            role="button"
            label="Logga ut"
            startContent={<Icon icon={ArrowRightStartOnRectangleIcon} />}
            onClick={() => {
              close();
              onSignOut();
            }}
          />
        </>
      ) : null}
    </>
  );
  if (surface === 'dialog')
    return (
      <>
        <PersonButton person={person} description={description} compact={compact} onClick={() => setIsOpen(true)} />
        <Dialog isOpen={isOpen} onOpenChange={setIsOpen}>
          <DialogHeader
            title={name}
            startContent={<PersonAvatar person={person} size="md" />}
            onOpenChange={setIsOpen}
          />
          <VStack>
            {line ? (
              <VStack paddingInline={3} paddingBlock={2}>
                <Text type="supporting">{line}</Text>
              </VStack>
            ) : null}
            {accountRows}
            <VStack padding={3}>
              <Button label="Stäng" variant="secondary" onClick={close} />
            </VStack>
          </VStack>
        </Dialog>
      </>
    );
  return (
    <Flyout
      label={name}
      closeLabel="Stäng kontomenyn"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      alignment="end"
      width={320}
      heading={
        <HStack gap={3} vAlign="center">
          <PersonAvatar person={person} size="md" />
          <VStack gap={0}>
            <Heading level={3} accessibilityLevel={2}>
              {name}
            </Heading>
            {line ? <Text type="supporting">{line}</Text> : null}
          </VStack>
        </HStack>
      }
      content={
        <>
          {pageHref || links.length || appearance || choice ? <Divider /> : null}
          {accountRows}
        </>
      }
      trigger={press => <PersonButton person={person} description={description} compact={compact} onClick={press} />}
    />
  );
}

/**
 * The person on the band: one button, so the hover, the focus ring and the target are the whole of it (product owner,
 * 2026-11-23). `onClick` only where nothing else opens the settings: a `Flyout` presses its own trigger.
 */
function PersonButton({
  person,
  description,
  compact,
  onClick,
}: {
  person: AvatarPerson;
  description?: string;
  compact: boolean;
  onClick?: () => void;
}) {
  const { name } = person;
  if (compact)
    return (
      <Button
        label={`${name}, inställningar`}
        variant="ghost"
        icon={<PersonAvatar person={person} size="xsm" />}
        isIconOnly
        aria-haspopup="dialog"
        onClick={onClick}
      />
    );
  // The avatar is decorative. The accessible name includes both visible lines in reading order (WCAG 2.5.3).
  return (
    <Button
      label={[name, description, 'inställningar'].filter(Boolean).join(', ')}
      variant="ghost"
      size="lg"
      aria-haspopup="dialog"
      icon={<PersonAvatar person={person} size="sm" />}
      onClick={onClick}
    >
      <VStack gap={0} hAlign="start">
        <Text weight="bold" color="inherit">
          {name}
        </Text>{' '}
        {description ? (
          <Text type="supporting" color="inherit">
            {description}
          </Text>
        ) : null}
      </VStack>
    </Button>
  );
}

/**
 * "Visa som" (D167 item 6): Astryx's `RadioList`, a group named by its visible label with one native radio per option,
 * so the chosen one is said as checked and the arrows choose, in the popover as inside the embed's shadow root. A
 * choice applies at once and keeps the settings open and the focus on the radio; Esc closes them onto the person.
 */
function ViewAsChoice({ viewAs }: { viewAs: SiteHeaderViewAs }) {
  return (
    <VStack paddingInline={3} paddingBlock={2}>
      <RadioList label="Visa som" value={viewAs.value} onChange={viewAs.onChange}>
        {viewAs.options.map(option => (
          <RadioListItem
            key={option.value}
            value={option.value}
            label={option.label}
            {...(option.description ? { description: option.description } : {})}
          />
        ))}
      </RadioList>
    </VStack>
  );
}

const modes = {
  system: { label: 'Samma som datorn', icon: ComputerDesktopIcon },
  light: { label: 'Ljust', icon: SunIcon },
  dark: { label: 'Mörkt', icon: MoonIcon },
} satisfies Record<ColorMode, { label: string; icon: typeof SunIcon }>;

function isColorMode(value: string): value is ColorMode {
  return Object.hasOwn(modes, value);
}

/** The embed keeps native radio navigation: Astryx's segmented control finds focus through document.activeElement,
 * which addresses the host when focus is inside its shadow root. Both controls use the same choices and preference. */
function AppearanceChoice({ appearance, embedded }: { appearance: SiteHeaderAppearance; embedded: boolean }) {
  const change = (value: string) => {
    if (isColorMode(value)) appearance.onChange(value);
  };
  const choices = Object.entries(modes).map(([value, { label, icon }]) => {
    const mark = <Icon icon={icon} size="sm" />;
    return (
      <Tooltip key={value} content={label} focusTrigger="never" touchTrigger="none">
        {embedded ? (
          <RadioListItem value={value} aria-label={label} label={mark} />
        ) : (
          <SegmentedControlItem value={value} label={label} isLabelHidden icon={mark} />
        )}
      </Tooltip>
    );
  });
  return (
    <VStack paddingInline={3} paddingBlock={2} gap={1}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
        <VStack gap={0}>
          <Text>Utseende</Text>
          <Text type="supporting">{modes[appearance.mode].label}</Text>
        </VStack>
        {embedded ? (
          <RadioList label="Utseende" isLabelHidden orientation="horizontal" value={appearance.mode} onChange={change}>
            {choices}
          </RadioList>
        ) : (
          <SegmentedControl label="Utseende" value={appearance.mode} onChange={change}>
            {choices}
          </SegmentedControl>
        )}
      </HStack>
      {appearance.isPersistent === false ? (
        <Text type="supporting" role="status">
          Webbläsaren tillåter inte att valet sparas. Det gäller tills du laddar om sidan.
        </Text>
      ) : null}
    </VStack>
  );
}
