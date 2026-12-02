// Parts the administration boards share: the sections panel as `admin-frame.tsx` draws it
// (with the two PROPOSED sections, Ingångar and Appar), and small parts made of Astryx components.
import type { ReactNode } from 'react';
import { Heading, HStack, Icon, IconButton, LayoutPanel, List, ListItem, StatusDot, Text, VStack } from '@clew/ui';
import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from '@heroicons/react/24/outline';

const SECTIONS = ['Anslutna system', 'Modeller', 'Användare', 'Organisation', 'Utseende', 'Ingångar', 'Kompetens'];
export function SectionsPanel({ current }: { current: string }) {
  return (
    <LayoutPanel width={240} padding={4} hasDivider role="navigation" label="Administration">
      <VStack gap={3}>
        <VStack paddingInline={2}>
          <Heading level={2}>Administration</Heading>
        </VStack>
        <List>
          {SECTIONS.map(label => (
            <ListItem key={label} label={label} href="#" isSelected={label === current} />
          ))}
        </List>
      </VStack>
    </LayoutPanel>
  );
}

/** A state in a table: the dot beside its own word, as Anslutna system draws it. */
export function State({ published }: { published: boolean }) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={published ? 'success' : 'neutral'} label={published ? 'Publicerad' : 'Utkast'} aria-hidden />
      <Text>{published ? 'Publicerad' : 'Utkast'}</Text>
    </HStack>
  );
}

/** What a thing in a list is, in small capitals over its name. */
export const Kind = ({ children }: { children: ReactNode }) => <Text type="eyebrow">{children}</Text>;

/** Moving and removing one of an ordered list, by buttons: never by dragging alone. */
export function Moves({ name, first = false, last = false }: { name: string; first?: boolean; last?: boolean }) {
  return (
    <HStack gap={0} vAlign="center">
      <IconButton
        variant="ghost"
        size="sm"
        label={`Flytta upp ${name}`}
        tooltip="Flytta upp"
        icon={<Icon icon={ArrowUpIcon} size="sm" />}
        isDisabled={first}
      />
      <IconButton
        variant="ghost"
        size="sm"
        label={`Flytta ned ${name}`}
        tooltip="Flytta ned"
        icon={<Icon icon={ArrowDownIcon} size="sm" />}
        isDisabled={last}
      />
      <IconButton
        variant="ghost"
        size="sm"
        label={`Ta bort ${name}`}
        tooltip="Ta bort"
        icon={<Icon icon={TrashIcon} size="sm" />}
      />
    </HStack>
  );
}
