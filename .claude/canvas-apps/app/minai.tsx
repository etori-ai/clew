// PROPOSED (2026-12-11): Min AI as a window of its own, as the reference prototype has it. No row of places and no
// "Mina sidor": a band with the way back to Startsidan and Min AI's own four pages, the person's conversations in a
// column the person can fold in, and the conversation in what is left. Every part is an Astryx component: the band is
// the shared header's nested `Theme` over a `Section`, the pages are `TopNavItem`s, the column is a `SideNav`.
import { useMemo, type ReactNode } from 'react';
import {
  AppShell,
  Button,
  HStack,
  Icon,
  IconButton,
  Section,
  SideNav,
  SideNavItem,
  SideNavSection,
  Text,
  Theme,
  TopNav,
  TopNavHeading,
  TopNavItem,
  VStack,
  useAppearance,
} from '@clew/ui';
import { createHeaderBandTheme } from '@clew/ui/theme';
import { SiteHeaderPerson } from '@clew/site-header';
import { ChevronLeftIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useBranding } from './branding';
import { AiMark } from './proto';

export type MinAiPage = 'talks' | 'tasks' | 'activity' | 'memory';
const PAGES: { id: MinAiPage; label: string; href: string }[] = [
  { id: 'talks', label: 'Samtal', href: '/conversations' },
  { id: 'tasks', label: 'Uppdrag', href: '/conversations/tasks' },
  { id: 'activity', label: 'Aktivitet', href: '/conversations/activity' },
  { id: 'memory', label: 'Minne', href: '/conversations/memory' },
];

export interface Past {
  id: string;
  title: string;
  /** Where it was asked, when it was asked beside a page or went to an assistant of another system. */
  about?: string;
}
export const HISTORY: { when: string; talks: Past[] }[] = [
  {
    when: 'I dag',
    talks: [
      { id: 'bokslut', title: 'Påminnelse inför bokslutet' },
      { id: 'rapport', title: 'Månadsrapport för november', about: 'Ekonomi' },
      { id: 'budget', title: 'Enheter över budget' },
    ],
  },
  {
    when: 'Senaste 7 dagarna',
    talks: [
      { id: 'semester', title: 'Semesterplanering inför jul', about: 'Personal' },
      { id: 'vikarier', title: 'Vikariekostnader i höst' },
    ],
  },
  {
    when: 'Senaste 30 dagarna',
    talks: [
      { id: 'representation', title: 'Regler för representation' },
      { id: 'inkop', title: 'Inköp av läromedel, vem attesterar' },
    ],
  },
];

/** The person's conversations, newest first under the day they were last written in. */
export function Conversations({ current }: { current?: string | undefined }) {
  return (
    <SideNav
      collapsible
      resizable={{ defaultWidth: 320, minWidth: 260, maxWidth: 420 }}
      topContent={<Button variant="primary" label="Nytt samtal" icon={<Icon icon={PlusIcon} size="sm" />} />}
      footer={
        <Text type="supporting" color="secondary">
          Samtalen syns bara för dig.
        </Text>
      }
    >
      {HISTORY.map(group => (
        <SideNavSection key={group.when} title={group.when}>
          {group.talks.map(t => (
            <SideNavItem
              key={t.id}
              label={t.title}
              href={`/conversations/${t.id}`}
              isSelected={t.id === current}
              endContent={
                t.about ? (
                  <Text type="supporting" color="secondary">
                    {t.about}
                  </Text>
                ) : undefined
              }
              actions={
                <IconButton
                  variant="ghost"
                  label={`Ta bort samtalet ${t.title}`}
                  icon={<Icon icon={TrashIcon} size="sm" />}
                />
              }
            />
          ))}
        </SideNavSection>
      ))}
    </SideNav>
  );
}

/** Min AI's window: the band, the conversations' column on the page that has one, and the page. */
export function MinAi({
  page,
  current,
  column = true,
  children,
}: {
  page: MinAiPage;
  current?: string;
  column?: boolean;
  children: ReactNode;
}) {
  const { mode, setMode, isPersistent } = useAppearance();
  const branding = useBranding();
  const band = useMemo(() => createHeaderBandTheme(branding), [branding]);
  return (
    <AppShell
      height="fill"
      variant="elevated"
      contentPadding={0}
      topNav={
        <Theme theme={band} mode={mode}>
          <Section variant="section" padding={0}>
            <TopNav
              label="Min AI"
              heading={
                <HStack gap={3} vAlign="center">
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Startsidan"
                    href="/"
                    icon={<Icon icon={ChevronLeftIcon} size="sm" />}
                  />
                  <TopNavHeading heading="Min AI" logo={<AiMark />} />
                </HStack>
              }
              centerContent={
                <HStack gap={0} vAlign="center">
                  {PAGES.map(p => (
                    <TopNavItem key={p.id} label={p.label} href={p.href} isSelected={p.id === page} />
                  ))}
                </HStack>
              }
              endContent={
                <SiteHeaderPerson
                  name="Hillevi Berg"
                  description="Ekonomiavdelningen"
                  onSignOut={() => {}}
                  appearance={{ mode, onChange: setMode, isPersistent }}
                  pageHref="/people/me"
                />
              }
            />
          </Section>
        </Theme>
      }
      sideNav={page === 'talks' && column ? <Conversations current={current} /> : undefined}
    >
      <VStack height="100%">{children}</VStack>
    </AppShell>
  );
}
