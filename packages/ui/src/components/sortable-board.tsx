import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type React from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  pointerWithin,
  rectIntersection,
  useDndContext,
  useSensor,
  useSensors,
  type Active,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DraggableSyntheticListeners,
  type DropAnimation,
  type DroppableContainer,
  type KeyboardCoordinateGetter,
  type Modifier,
  type Over,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS, getEventCoordinates, isKeyboardEvent } from '@dnd-kit/utilities';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import './sortable-board.css';

/**
 * A board of groups of things sorted by dragging (D169; the product owner's exception of 2026-12-04, recorded in D130):
 * an entrance's sections in their column and the cards in each section's grid, a card also carried from one section to
 * another. Astryx's `createReorderable` sorts the rows of a `List` only, so this board uses dnd-kit (`@dnd-kit/core`,
 * `@dnd-kit/sortable`, MIT), which manages the dragging, the keyboard's moves and what is said, and draws nothing: the
 * page draws every group and thing with Astryx's components, its handles as Astryx buttons, and the copy that follows
 * the pointer (`overlay`). dnd-kit is imported in this file alone, as FullCalendar is in `calendar.tsx`.
 *
 * Drawn by hand here, and nowhere else (`sortable-board.css`): one `div` around each group and each thing, which dnd-kit
 * moves with an inline `transform` while the others make room (the web app's content security policy allows inline
 * styles), with Astryx's motion tokens for that move; the place what is carried would land in, an empty slot of its
 * size drawn with Astryx's border and overlay tokens; and dnd-kit's overlay (`DragOverlay`, fixed over the page), which
 * holds the page's copy of what is carried, raised, at the size of the place it would land in, so a card carried into
 * a section of figures takes a figure's width before it is let go.
 *
 * A pointer picks a thing up anywhere on it, and a group by its handle, once it has moved 6 px, so a click still selects
 * a card and a press on a button in it presses the button; a finger holds still on it for a quarter of a second first,
 * so a swipe still scrolls the page. The keyboard picks up on the handle with Space or Enter, moves with the arrow keys,
 * drops with Space or Enter and puts back with Escape (dnd-kit's keyboard sensor). What is said is the page's words,
 * through the page's own live region (`say`): dnd-kit's region is left silent, so nothing is said twice. A drop is one
 * move (`onMoveGroup`, `onMoveItem`), which the page applies and says; the buttons that move a group or a thing a place
 * stay beside the handle, since dragging is never the only way (2.5.7). Under reduced motion nothing slides.
 */
export interface SortableGroupShape {
  id: string;
  items: readonly string[];
}
/** What the board says while something is carried, in the page's words. */
export interface SortableWords {
  /** How a handle is used, read with each handle. */
  instructions: string;
  /** Picked up: where it stands. */
  lifted: (id: string, place: SortablePlace) => string;
  /** Carried to a new place. */
  moved: (id: string, place: SortablePlace) => string;
  /** Put back where it was. */
  cancelled: (id: string) => string;
}
/** Where something stands while carried: its group (for a thing), its place in it and how many are there. */
export interface SortablePlace {
  group: string | null;
  index: number;
  count: number;
}

type Kind = 'group' | 'item';
interface Handle {
  ref: (node: HTMLElement | null) => void;
  listeners: DraggableSyntheticListeners;
  describedBy: string | undefined;
  kind: Kind;
}
const HandleContext = createContext<Handle | null>(null);
/** Inside the copy that follows the pointer: its handle is drawn and does nothing, its card is raised. */
const OverlayContext = createContext(false);

const kindOf = (thing: Active | Over | null | undefined): Kind | undefined =>
  (thing?.data.current as { kind?: Kind } | undefined)?.kind;
/** Whether the group `id` holds nothing: the one place a thing is carried to that is not another thing's. */
const isEmpty = (arrangement: readonly SortableGroupShape[], id: string) =>
  arrangement.find(g => g.id === id)?.items.length === 0;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/**
 * Where the copy is held as it changes size (it takes the size of the place it would land in): at the same share of it
 * under the pointer as where it was picked up, so a card that narrows does not slip from under the pointer.
 */
const keepGrip: Modifier = ({ transform, activatorEvent, active, draggingNodeRect }) => {
  const initial = active?.rect.current.initial;
  const at = activatorEvent && !isKeyboardEvent(activatorEvent) ? getEventCoordinates(activatorEvent) : null;
  if (!initial || !at || !draggingNodeRect || !initial.width || !initial.height) return transform;
  const x = (at.x - initial.left) / initial.width;
  const y = (at.y - initial.top) / initial.height;
  return {
    ...transform,
    x: transform.x + x * (initial.width - draggingNodeRect.width),
    y: transform.y + y * (initial.height - draggingNodeRect.height),
  };
};

/** A motion token's value where the board stands (`--duration-fast`, `--ease-move`), for the drop's animation. */
function motion(at: Element | null): { duration: number; easing: string } {
  const style = at ? getComputedStyle(at) : null;
  const duration = parseFloat(style?.getPropertyValue('--duration-fast') ?? '');
  const easing = style?.getPropertyValue('--ease-move').trim();
  return { duration: Number.isFinite(duration) ? duration : 175, easing: easing || 'ease' };
}

export function SortableBoard({
  groups,
  onMoveGroup,
  onMoveItem,
  say,
  words,
  overlay,
  children,
}: {
  groups: readonly SortableGroupShape[];
  /** A group dropped at a new place among the groups. */
  onMoveGroup: (id: string, to: number) => void;
  /** A thing dropped in a group (its own or another) at a place counted after the move. */
  onMoveItem: (id: string, group: string, to: number) => void;
  /** The page's live region. */
  say: (words: string) => void;
  words: SortableWords;
  /**
   * The copy of what is carried, which follows the pointer: the group or thing drawn as on the board, without ids of
   * its own. It is hidden from assistive technology, which follows the handle and what is said.
   */
  overlay: (id: string) => ReactNode;
  /** The board drawn with the groups as they stand while something is carried. */
  children: (groups: readonly SortableGroupShape[]) => ReactNode;
}) {
  // While a thing is carried across groups, where it stands now; the page's own order otherwise.
  const [carried, setCarried] = useState<SortableGroupShape[] | null>(null);
  const [active, setActive] = useState<{ id: string; motion: { duration: number; easing: string } } | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION);
  const shown = carried ?? groups;
  const shownNow = useRef(shown);
  shownNow.current = shown;
  // The group the pointer was last over, and whether a thing has just been carried into another group, whose layout
  // has not settled yet: dnd-kit's multiple-containers pattern, so a card is not thrown back as the sections move.
  const lastGroup = useRef<UniqueIdentifier | null>(null);
  const justCarried = useRef(false);
  // The keyboard moves a group among the groups, a place at a time: dnd-kit's own getter aims at the nearest place in
  // the direction of the key, which for groups of unlike heights can be the place it already has. A thing moves among
  // the things (or into an empty group), never onto a whole group's place, which dnd-kit's getter, looking at every
  // place, would.
  const keyboard: KeyboardCoordinateGetter = (event, args) => {
    const { active, over, collisionRect, droppableRects, droppableContainers } = args.context;
    if (kindOf(active) === 'group') {
      const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
      if (event.code.startsWith('Arrow')) event.preventDefault();
      const order = shownNow.current.map(g => g.id);
      const next = step ? order[order.indexOf(String(over?.id ?? active?.id)) + step] : undefined;
      const rect = next === undefined ? undefined : droppableRects.get(next);
      if (!rect || !collisionRect) return undefined;
      // Centred on the next group's place, which is then the nearest centre.
      return { x: collisionRect.left, y: rect.top + rect.height / 2 - collisionRect.height / 2 };
    }
    const keep = (c: DroppableContainer) =>
      kindOf(c as unknown as Over) === 'item' || isEmpty(shownNow.current, String(c.id));
    const only = {
      getEnabled: () => droppableContainers.getEnabled().filter(keep),
      get: (id: UniqueIdentifier) => droppableContainers.get(id),
    } as unknown as typeof droppableContainers;
    return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: only } });
  };
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboard }),
  );
  const groupOf = (arrangement: readonly SortableGroupShape[], id: string) =>
    arrangement.find(g => g.items.includes(id));
  const placeOf = (arrangement: readonly SortableGroupShape[], id: string): SortablePlace => {
    const index = arrangement.findIndex(g => g.id === id);
    if (index >= 0) return { group: null, index, count: arrangement.length };
    const group = groupOf(arrangement, id);
    return { group: group?.id ?? null, index: group?.items.indexOf(id) ?? 0, count: group?.items.length ?? 0 };
  };
  /** Where what is carried would land if it were dropped over `over` now. */
  const landing = (active: Active, over: Over): SortablePlace => {
    const id = String(active.id);
    if (kindOf(active) === 'group') {
      const index = shown.findIndex(g => g.id === over.id);
      return { group: null, index: index >= 0 ? index : placeOf(shown, id).index, count: shown.length };
    }
    const from = groupOf(shown, id);
    const to = kindOf(over) === 'group' ? shown.find(g => g.id === over.id) : groupOf(shown, String(over.id));
    if (!from || !to) return placeOf(shown, id);
    // In its own group it takes the place of what it is over; in another it goes in before it, or last in an empty one.
    if (from.id === to.id)
      return {
        group: to.id,
        index: kindOf(over) === 'item' ? to.items.indexOf(String(over.id)) : from.items.indexOf(id),
        count: to.items.length,
      };
    const index = kindOf(over) === 'item' ? to.items.indexOf(String(over.id)) : to.items.length;
    return { group: to.id, index, count: to.items.length + 1 };
  };
  // A group is dropped among the groups, by the nearest centre. A thing carried by a pointer finds its group first (the
  // one under the pointer, else the one it touches most, else the last), then the nearest thing in it by its centre, or
  // the group itself when it is empty; just after it entered a group it stays where it is until the layout settles.
  // Carried by the keyboard (no pointer), it goes over the thing or empty group it covers most, which is where the
  // keyboard's step put it.
  const collision: CollisionDetection = args => {
    const of = (kind: Kind) => args.droppableContainers.filter(c => kindOf(c as unknown as Over) === kind);
    if (kindOf(args.active) === 'group') return closestCenter({ ...args, droppableContainers: of('group') });
    const items = of('item');
    if (!args.pointerCoordinates) {
      const empty = of('group').filter(c => isEmpty(shown, String(c.id)));
      return rectIntersection({ ...args, droppableContainers: [...items, ...empty] });
    }
    if (justCarried.current) return [{ id: args.active.id }];
    const groupsHere = of('group');
    const under = pointerWithin({ ...args, droppableContainers: groupsHere });
    const touched = under.length ? under : rectIntersection({ ...args, droppableContainers: groupsHere });
    const groupId = touched[0]?.id ?? lastGroup.current;
    if (groupId == null) return [];
    lastGroup.current = groupId;
    const group = shown.find(g => g.id === groupId);
    if (!group || group.items.length === 0) return [{ id: groupId }];
    const near = closestCenter({ ...args, droppableContainers: items.filter(c => group.items.includes(String(c.id))) });
    return near.length ? [near[0]!] : [{ id: groupId }];
  };
  /** A thing carried over another group goes into it, where the pointer or the keyboard has it. */
  const carry = ({ active, over }: DragOverEvent) => {
    if (!over || kindOf(active) !== 'item') return;
    const id = String(active.id);
    const from = groupOf(shown, id);
    const to = kindOf(over) === 'group' ? shown.find(g => g.id === over.id) : groupOf(shown, String(over.id));
    if (!from || !to || from.id === to.id) return;
    const at = kindOf(over) === 'group' ? to.items.length : to.items.indexOf(String(over.id));
    justCarried.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => (justCarried.current = false)));
    setCarried(
      shown.map(g =>
        g.id === from.id
          ? { ...g, items: g.items.filter(i => i !== id) }
          : g.id === to.id
            ? { ...g, items: [...g.items.slice(0, at), id, ...g.items.slice(at)] }
            : g,
      ),
    );
  };
  const start = ({ active, activatorEvent }: DragStartEvent) => {
    lastGroup.current = null;
    const at = activatorEvent.target instanceof Element ? activatorEvent.target : null;
    setActive({ id: String(active.id), motion: motion(at) });
  };
  const end = () => {
    setActive(null);
    setCarried(null);
    lastGroup.current = null;
  };
  const drop = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const arrangement = carried ?? groups;
    end();
    if (!over) return;
    if (kindOf(active) === 'group') {
      const from = groups.findIndex(g => g.id === id);
      const to = groups.findIndex(g => g.id === over.id);
      if (from >= 0 && to >= 0 && from !== to) onMoveGroup(id, to);
      return;
    }
    const group = groupOf(arrangement, id);
    if (!group) return;
    let items = [...group.items];
    if (kindOf(over) === 'item' && over.id !== id && items.includes(String(over.id)))
      items = arrayMove(items, items.indexOf(id), items.indexOf(String(over.id)));
    const to = items.indexOf(id);
    const was = groupOf(groups, id);
    if (was?.id !== group.id || was.items.indexOf(id) !== to) onMoveItem(id, group.id, to);
  };
  // Said through the page's live region; dnd-kit's own is left silent, so nothing is said twice.
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      say(words.lifted(String(active.id), placeOf(shown, String(active.id))));
      return undefined;
    },
    onDragOver: ({ active, over }) => {
      if (over && over.id !== active.id) say(words.moved(String(active.id), landing(active, over)));
      return undefined;
    },
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => {
      say(words.cancelled(String(active.id)));
      return undefined;
    },
  };
  // The copy settles into its place on release, with Astryx's motion; at once under reduced motion.
  const dropAnimation: DropAnimation | null =
    reduced || !active
      ? null
      : {
          ...active.motion,
          sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } }),
        };
  const kind = active && shown.some(g => g.id === active.id) ? 'group' : 'item';
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      modifiers={[keepGrip]}
      onDragStart={start}
      onDragOver={carry}
      onDragEnd={drop}
      onDragCancel={end}
      accessibility={{ announcements, screenReaderInstructions: { draggable: words.instructions } }}
    >
      <SortableContext items={shown.map(g => g.id)} strategy={verticalListSortingStrategy}>
        {children(shown)}
      </SortableContext>
      <SizedOverlay reduced={reduced} dropAnimation={dropAnimation}>
        {active ? (
          <OverlayContext.Provider value>
            <div className={`clew-sortable-overlay clew-sortable-overlay--${kind}`} inert aria-hidden>
              {overlay(active.id)}
            </div>
          </OverlayContext.Provider>
        ) : null}
      </SizedOverlay>
    </DndContext>
  );
}

/**
 * dnd-kit's overlay at the size of the place what is carried would land in (dnd-kit keeps the size it was picked up at):
 * the placeholder's own size as it stands now, which in another section's grid is that section's cell. The size moves
 * with Astryx's motion tokens, and a keyboard's steps slide; neither under reduced motion.
 */
function SizedOverlay({
  reduced,
  dropAnimation,
  children,
}: {
  reduced: boolean;
  dropAnimation: DropAnimation | null;
  children: ReactNode;
}) {
  const { activeNodeRect } = useDndContext();
  const slide = 'var(--duration-fast) var(--ease-move)';
  return (
    <DragOverlay
      dropAnimation={dropAnimation}
      style={activeNodeRect ? { width: activeNodeRect.width, height: activeNodeRect.height } : undefined}
      transition={event =>
        reduced
          ? undefined
          : [isKeyboardEvent(event) ? `transform ${slide}` : null, `width ${slide}`, `height ${slide}`]
              .filter(Boolean)
              .join(', ')
      }
    >
      {children}
    </DragOverlay>
  );
}

/** One group on the board: it is carried by its handle (`SortableHandle` inside it), and its things sort within it. */
export function SortableGroup({ id, items, children }: { id: string; items: readonly string[]; children: ReactNode }) {
  const sortable = useSortable({ id, data: { kind: 'group' } });
  return (
    <Sortable kind="group" sortable={sortable}>
      <SortableContext items={[...items]} strategy={rectSortingStrategy}>
        {children}
      </SortableContext>
    </Sortable>
  );
}

/** One thing in a group: carried by a pointer anywhere on it, by the keyboard from its handle (`SortableHandle`). */
export function SortableItem({ id, children }: { id: string; children: ReactNode }) {
  const sortable = useSortable({ id, data: { kind: 'item' } });
  return (
    <Sortable kind="item" sortable={sortable}>
      {children}
    </Sortable>
  );
}

function Sortable({
  kind,
  sortable,
  children,
}: {
  kind: Kind;
  sortable: ReturnType<typeof useSortable>;
  children: ReactNode;
}) {
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } = sortable;
  const handle = useMemo<Handle>(
    () => ({ ref: setActivatorNodeRef, listeners, describedBy: attributes['aria-describedby'], kind }),
    [setActivatorNodeRef, listeners, attributes, kind],
  );
  // A thing is taken by a pointer or a finger anywhere on it; a group only by its handle, since what stands in it
  // (its heading's fields, its cards) takes the pointer for its own.
  const taken = listeners as Pick<SortableHandleProps, 'onMouseDown' | 'onTouchStart'> | undefined;
  const pointer = kind === 'item' && taken ? { onMouseDown: taken.onMouseDown, onTouchStart: taken.onTouchStart } : {};
  return (
    <div
      ref={setNodeRef}
      className={`clew-sortable clew-sortable--${kind}`}
      data-dragging={isDragging || undefined}
      data-moving={transition ? true : undefined}
      // dnd-kit's own placing of what makes room and of the place what is carried would land in; how it moves there is
      // the stylesheet's, with Astryx's motion tokens.
      style={{ transform: CSS.Translate.toString(transform) }}
      {...pointer}
    >
      <HandleContext.Provider value={handle}>{children}</HandleContext.Provider>
    </div>
  );
}

/** What a handle's Astryx button is given: the keys (and for a group the pointer) go to dnd-kit, which finds it by ref. */
export interface SortableHandleProps {
  ref: (node: HTMLElement | null) => void;
  onMouseDown?: (event: React.MouseEvent) => void;
  onTouchStart?: (event: React.TouchEvent) => void;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  'aria-describedby'?: string | undefined;
}
/**
 * The handle of the group or thing it stands in: the page's Astryx button (`children`), given what makes it the handle
 * (its ref, dnd-kit's key events and, for a group, its pointer's, and how a handle is used as what describes it).
 * In the copy that follows the pointer it is drawn and given nothing.
 */
export function SortableHandle({ children }: { children: (props: SortableHandleProps) => ReactNode }) {
  const handle = useContext(HandleContext);
  const copy = useContext(OverlayContext);
  if (copy) return <>{children({ ref: () => undefined })}</>;
  if (!handle) return null;
  const listeners = (handle.listeners ?? {}) as Pick<SortableHandleProps, 'onMouseDown' | 'onTouchStart' | 'onKeyDown'>;
  return (
    <>
      {children({
        ref: handle.ref,
        ...(handle.kind === 'group' ? listeners : { onKeyDown: listeners.onKeyDown }),
        'aria-describedby': handle.describedBy,
      })}
    </>
  );
}

/** Whether this is the copy of what is carried, which follows the pointer: what its card draws raised. */
export function useSortableLifted(): boolean {
  return useContext(OverlayContext);
}
