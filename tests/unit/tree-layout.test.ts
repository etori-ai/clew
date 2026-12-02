import { describe, expect, test } from 'bun:test';
import { treeLayout, type TreeLayoutItem } from '../../packages/ui/src/tree-layout';

const item = (id: string, parentId: string | null = null): TreeLayoutItem => ({ id, parentId });
const measure = (heights: Record<string, number> = {}) => ({
  width: 300,
  gapX: 60,
  gapY: 10,
  height: (id: string) => heights[id] ?? 100,
});
const at = (places: ReturnType<typeof treeLayout>, id: string) => {
  const place = places.find(candidate => candidate.id === id);
  if (!place) throw new Error(`${id} is not placed`);
  return [place.x, place.y];
};

describe('the tree canvas lays a tree out from the left (D162)', () => {
  test('every item under another stands one step to the right, in a column from that item’s top', () => {
    const places = treeLayout([item('a'), item('b', 'a'), item('c', 'a'), item('d', 'a')], measure());
    expect(places.map(place => place.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(at(places, 'a')).toEqual([0, 0]);
    expect(at(places, 'b')).toEqual([360, 0]);
    expect(at(places, 'c')).toEqual([360, 110]);
    expect(at(places, 'd')).toEqual([360, 220]);
  });

  test('all forty items under one are placed, none left out, and none on another', () => {
    const many = Array.from({ length: 40 }, (_, index) => item(`u${index}`, 'top'));
    const places = treeLayout([item('top'), ...many], measure());
    expect(places).toHaveLength(41);
    expect(new Set(places.map(place => place.y).slice(1)).size).toBe(40);
    expect(at(places, 'u39')).toEqual([360, 39 * 110]);
  });

  test('an item that is opened stays where it was, and so does everything above it', () => {
    const closed = [item('a'), item('b', 'a'), item('c', 'a'), item('d', 'a')];
    const opened = [item('a'), item('b', 'a'), item('c', 'a'), item('c1', 'c'), item('c2', 'c'), item('d', 'a')];
    const before = treeLayout(closed, measure());
    const after = treeLayout(opened, measure());
    for (const id of ['a', 'b', 'c']) expect(at(after, id)).toEqual(at(before, id));
    expect(at(after, 'c1')).toEqual([720, 110]);
    expect(at(after, 'c2')).toEqual([720, 220]);
    // What comes after the opened item gives room to what it opened.
    expect(at(after, 'd')).toEqual([360, 330]);
  });

  test('a card takes the height it was measured to, whether it is the item or what is under it that is taller', () => {
    const items = [item('a'), item('b', 'a'), item('b1', 'b'), item('c', 'a')];
    // The item is taller than the one item under it: the next starts under the item.
    expect(at(treeLayout(items, measure({ b: 400 })), 'c')).toEqual([360, 410]);
    // What is under it is taller: the next starts under that.
    expect(at(treeLayout(items, measure({ b1: 400 })), 'c')).toEqual([360, 410]);
  });

  test('an item whose parent is not drawn starts a tree of its own under the first', () => {
    const places = treeLayout([item('a'), item('a1', 'a'), item('lone', 'gone')], measure());
    expect(at(places, 'lone')).toEqual([0, 110]);
  });

  test('parent links that lead round in a ring place every item once', () => {
    const places = treeLayout([item('a', 'b'), item('b', 'a'), item('self', 'self')], measure());
    expect(places.map(place => place.id)).toEqual(['self', 'a', 'b']);
    expect(at(places, 'self')).toEqual([0, 0]);
    expect(at(places, 'a')).toEqual([0, 110]);
    expect(at(places, 'b')).toEqual([360, 110]);
  });
});
