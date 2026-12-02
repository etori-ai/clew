import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react';
import {
  Background,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import './tree-canvas-theme.css';
import { ArrowsPointingOutIcon, MinusIcon, PlusIcon } from '@heroicons/react/24/outline';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { VStack } from '@astryxdesign/core/Layout';
import { treeLayout } from './tree-layout';

/**
 * A tree on a surface that is dragged and zoomed (D162): the one place React Flow is imported, as `calendar.tsx` is
 * FullCalendar's. React Flow owns the surface, the lines between the items and the small overview; what stands on the
 * surface is whatever `renderItem` answers, which is Astryx components, and the zoom buttons are Astryx's. The surface
 * is themed in `tree-canvas-theme.css` with Astryx tokens alone, over React Flow's structural `base.css`.
 *
 * The caller says which items are drawn (`items`, a parent before what is under it) and the surface lays them out
 * (`treeLayout`) from the heights it measures, so a card may be as tall as what it says. Nothing is moved by hand on
 * the surface and nothing is selected: a reader drags or scrolls to move, pinches or uses the buttons to zoom, and
 * reaches every item's own controls with Tab, the surface following the focus. Dragging is never the only way (2.5.7).
 */
export interface TreeCanvasItem {
  id: string;
  parentId: string | null;
  /**
   * What the item's card is called as a group: its name and what the card says. React Flow marks its surface
   * `application` and that cannot be changed, so a screen reader reads the surface by the focus and not by the text,
   * and hears a card's facts through this name when the focus enters the card.
   */
  label: string;
}

interface TreeCanvasProps<T extends TreeCanvasItem> {
  /** What the surface is called. */
  label: string;
  /** The items that are drawn, a parent before the items under it. Keep the list the same between renders. */
  items: readonly T[];
  /** An item's card. Keep the function the same between renders. */
  renderItem: (item: T) => ReactNode;
  /** The item the surface goes to: when it changes, and once when the surface is first drawn. */
  at?: string | undefined;
  /** A number that grows when keyboard focus is to follow `at`: the reader asked for the item by name. */
  focus?: number;
  itemWidth?: number;
  /** A height of its own; without one the surface fills the height it is given. */
  height?: number;
}

const GAP_X = 72;
const GAP_Y = 16;
/** A card's height until it has been measured. */
const ESTIMATE = 148;
const START = { x: 32, y: 32, zoom: 0.85 };
const MOVE_MS = 250;

type ItemNode = Node<{ item: TreeCanvasItem }, 'item'>;

const RenderItem = createContext<(item: TreeCanvasItem) => ReactNode>(() => null);

function ItemNodeView({ data }: NodeProps<ItemNode>) {
  const render = useContext(RenderItem);
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      {render(data.item)}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
}

const nodeTypes = { item: ItemNodeView };

/** A move is not animated for a reader who has asked for less motion. */
const moveMs = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : MOVE_MS);

function Surface<T extends TreeCanvasItem>({
  label,
  items,
  at,
  focus = 0,
  itemWidth = 340,
}: Omit<TreeCanvasProps<T>, 'renderItem' | 'height'>) {
  const flow = useReactFlow<ItemNode>();
  const surface = useRef<HTMLDivElement>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<ItemNode>([]);
  // The heights React Flow has measured, kept for an item that is folded away and drawn again.
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  useEffect(() => {
    setHeights(before => {
      let next: Map<string, number> | undefined;
      for (const node of nodes) {
        const height = node.measured?.height;
        if (height && before.get(node.id) !== height) (next ??= new Map(before)).set(node.id, height);
      }
      return next ?? before;
    });
  }, [nodes]);
  const places = useMemo(
    () => treeLayout(items, { width: itemWidth, gapX: GAP_X, gapY: GAP_Y, height: id => heights.get(id) ?? ESTIMATE }),
    [items, itemWidth, heights],
  );
  useEffect(() => {
    const byId = new Map(items.map(item => [item.id, item]));
    setNodes(before => {
      const measured = new Map(before.map(node => [node.id, node.measured]));
      return places.flatMap(place => {
        const item = byId.get(place.id);
        if (!item) return [];
        const size = measured.get(place.id);
        return [
          {
            id: place.id,
            type: 'item' as const,
            position: { x: place.x, y: place.y },
            width: itemWidth,
            data: { item },
            // A card is a named group: React Flow gives a node its role only where the node itself takes the focus,
            // and here the focus is the card's own link and button.
            ariaRole: 'group' as const,
            ariaLabel: item.label,
            ...(size ? { measured: size } : {}),
          },
        ];
      });
    });
  }, [items, places, itemWidth, setNodes]);
  const edges = useMemo(() => {
    const drawn = new Set(items.map(item => item.id));
    return items.flatMap((item): Edge[] =>
      item.parentId !== null && drawn.has(item.parentId)
        ? [{ id: `${item.parentId}>${item.id}`, source: item.parentId, target: item.id, type: 'smoothstep' }]
        : [],
    );
  }, [items]);

  // The surface goes to `at` once every card has its measured height and stands where the layout puts it: before
  // that, the place is an estimate. `went` is what it has gone to, so that opening a branch later moves nothing.
  const [went, setWent] = useState<{ at: string | undefined; focus: number }>({ at: undefined, focus });
  useEffect(() => {
    if (!at || (went.at === at && went.focus === focus)) return;
    const node = nodes.find(candidate => candidate.id === at);
    const place = places.find(candidate => candidate.id === at);
    const settled =
      nodes.length === places.length &&
      nodes.every(candidate => {
        const height = candidate.measured?.height;
        return !!height && heights.get(candidate.id) === height;
      });
    if (!node || !place || !settled || node.position.x !== place.x || node.position.y !== place.y) return;
    // A reader who asks for the item it already stands at is taken there again.
    if (went.at !== at || went.focus !== focus)
      void flow.setCenter(place.x + itemWidth / 2, place.y + (node.measured?.height ?? ESTIMATE) / 2, {
        zoom: Math.max(flow.getZoom(), START.zoom),
        duration: moveMs(),
      });
    if (went.focus !== focus)
      surface.current
        ?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(at)}"] :is(a[href], button)`)
        ?.focus({ preventScroll: true });
    setWent({ at, focus });
  }, [at, focus, went, nodes, places, heights, itemWidth, flow]);

  /** A card whose control takes keyboard focus outside what is seen is brought into view (2.4.7, 2.4.11). */
  const reveal = (event: FocusEvent<HTMLDivElement>) => {
    const target: EventTarget = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
    const id = target.closest<HTMLElement>('.react-flow__node')?.dataset.id;
    const node = id ? flow.getNode(id) : undefined;
    const box = surface.current?.getBoundingClientRect();
    if (!node || !box) return;
    const { x, y, zoom } = flow.getViewport();
    const width = (node.measured?.width ?? itemWidth) * zoom;
    const height = (node.measured?.height ?? ESTIMATE) * zoom;
    const left = node.position.x * zoom + x;
    const top = node.position.y * zoom + y;
    if (left >= 0 && top >= 0 && left + width <= box.width && top + height <= box.height) return;
    void flow.setCenter(node.position.x + width / zoom / 2, node.position.y + height / zoom / 2, {
      zoom,
      duration: moveMs(),
    });
  };

  return (
    <ReactFlow
      ref={surface}
      className="clew-tree-canvas"
      aria-label={label}
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      nodeTypes={nodeTypes}
      onFocus={reveal}
      defaultViewport={START}
      minZoom={0.1}
      maxZoom={1.5}
      // The wheel and two fingers move the surface as they scroll a page; a pinch, or the wheel with Ctrl, zooms.
      panOnScroll
      zoomOnDoubleClick={false}
      nodesDraggable={false}
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      disableKeyboardA11y
      deleteKeyCode={null}
    >
      <Background />
      <MiniMap pannable zoomable ariaLabel="Översikt över ytan" />
      <Panel position="bottom-left">
        <VStack gap={1}>
          <IconButton
            size="sm"
            label="Zooma in"
            tooltip="Zooma in"
            icon={<Icon icon={PlusIcon} />}
            onClick={() => void flow.zoomIn({ duration: moveMs() })}
          />
          <IconButton
            size="sm"
            label="Zooma ut"
            tooltip="Zooma ut"
            icon={<Icon icon={MinusIcon} />}
            onClick={() => void flow.zoomOut({ duration: moveMs() })}
          />
          <IconButton
            size="sm"
            label="Visa allt"
            tooltip="Visa allt"
            icon={<Icon icon={ArrowsPointingOutIcon} />}
            onClick={() => void flow.fitView({ padding: 0.1, duration: moveMs() })}
          />
        </VStack>
      </Panel>
    </ReactFlow>
  );
}

export function TreeCanvas<T extends TreeCanvasItem>({ renderItem, height, ...surface }: TreeCanvasProps<T>) {
  return (
    <VStack height={height ?? '100%'} width="100%">
      <RenderItem.Provider value={renderItem as (item: TreeCanvasItem) => ReactNode}>
        <ReactFlowProvider>
          <Surface {...surface} />
        </ReactFlowProvider>
      </RenderItem.Provider>
    </VStack>
  );
}
