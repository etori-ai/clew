/**
 * Where the items of a tree stand on a surface that is read from the left (D162): an item one step to the right of the
 * item it is under, and the items under one item in a column that starts at that item's top. Opening an item therefore
 * moves neither it nor anything above it, and forty items under one are read downwards from it. Every item that is given
 * is placed: which items are drawn is the caller's, and an item whose parent is not among them starts a tree of its own.
 * Pure, so that it is tested without a browser.
 */
export interface TreeLayoutItem {
  id: string;
  parentId: string | null;
}

export interface TreeLayoutMeasure {
  /** Every item's width. */
  width: number;
  /** The room between an item and the column of items under it. */
  gapX: number;
  /** The room between two items in a column. */
  gapY: number;
  /** An item's height: as measured where it has been drawn, and an estimate until then. */
  height: (id: string) => number;
}

export interface TreePlace {
  id: string;
  x: number;
  y: number;
}

/** The places in reading order: an item before the items under it, and those in the order they were given. */
export function treeLayout(items: readonly TreeLayoutItem[], measure: TreeLayoutMeasure): TreePlace[] {
  const given = new Set(items.map(item => item.id));
  const under = new Map<string | null, TreeLayoutItem[]>();
  for (const item of items) {
    const parent =
      item.parentId !== null && item.parentId !== item.id && given.has(item.parentId) ? item.parentId : null;
    const siblings = under.get(parent);
    if (siblings) siblings.push(item);
    else under.set(parent, [item]);
  }
  const places: TreePlace[] = [];
  const placed = new Set<string>();
  /** Places the item and what is under it from `top`, and answers where the room it took ends. */
  const place = (item: TreeLayoutItem, depth: number, top: number): number => {
    placed.add(item.id);
    places.push({ id: item.id, x: depth * (measure.width + measure.gapX), y: top });
    let end = top + measure.height(item.id);
    let next = top;
    for (const child of under.get(item.id) ?? []) {
      // A parent link that leads back to an item already placed is a fault in the data, and is not followed twice.
      if (placed.has(child.id)) continue;
      const childEnd = place(child, depth + 1, next);
      end = Math.max(end, childEnd);
      next = childEnd + measure.gapY;
    }
    return end;
  };
  let top = 0;
  for (const root of under.get(null) ?? []) top = place(root, 0, top) + measure.gapY;
  // Items whose parent links lead round in a ring have no top among them: the first of them given starts the tree.
  for (const item of items) if (!placed.has(item.id)) top = place(item, 0, top) + measure.gapY;
  return places;
}
