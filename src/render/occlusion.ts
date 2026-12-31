import type { RenderNode } from './node';
import { haveOverlay, orderedDisjoint, type Placement, type Position } from './renderTree';

// Small lists are cheaper to scan. On a large canvas, a query only visits
// touched buckets and oversized placements. Never allocate a grid the size of
// the canvas, or expand a very large rectangle into millions of entries.
const bucketSize = 64;
function buckets(box: Position, visit: (key: string) => boolean): boolean | undefined {
  const left = Math.floor(box.x / bucketSize),
    top = Math.floor(box.y / bucketSize);
  const right = Math.ceil((box.x + box.w) / bucketSize);
  const bottom = Math.ceil((box.y + box.h) / bucketSize);
  if (
    !Number.isSafeInteger(left) ||
    !Number.isSafeInteger(top) ||
    !Number.isSafeInteger(right) ||
    !Number.isSafeInteger(bottom) ||
    (right - left) * (bottom - top) > 64 ||
    right <= left ||
    bottom <= top
  )
    return;
  for (let x = left; x < right; x++) for (let y = top; y < bottom; y++) if (visit(x + ',' + y)) return true;
  return false;
}

/** Index one committed painter, not the component definitions or the order of
 * childMap keys. Every new paint replaces this index, including moves/reorders. */
export class OcclusionIndex {
  private rank = new Map<RenderNode, number>();
  private grid?: Map<string, number[]>;
  private large: number[] = [];
  private disjoint = false;
  private memo = new WeakMap<RenderNode, Position & { rank: number; transparent: boolean; exposed: boolean }>();
  constructor(private items: Placement[], private barrier: number) {
    this.disjoint = orderedDisjoint(items);
    if (!this.disjoint && items.length > 32) this.grid = new Map();
    items.forEach((p, i) => {
      this.rank.set(p.child, this.rank.has(p.child) ? -1 : i);
      // Arbitrary effects, slots and rotations can extend beyond nominal bounds.
      if (!p.plain || p.radians) this.barrier = Math.max(this.barrier, i + 1);
      const grid = this.grid;
      if (
        grid &&
        buckets(p, (key) => {
          const indices = grid.get(key);
          if (indices) indices.push(i);
          else grid.set(key, [i]);
          return false;
        }) === undefined
      )
        this.large.push(i);
    });
  }
  readonly generation = {};

  get independent() {
    return this.disjoint && this.barrier < 0;
  }

  locate(child: RenderNode) {
    const rank = this.rank.get(child);
    return rank === undefined || rank < 0 ? undefined : this.items[rank];
  }

  // Close the dirty set over intersections in both directions. A later
  // transparent cover may itself overlap a third, initially clean surface.
  // Abort pathological dense graphs rather than doing unbounded pair tests.
  connected(seeds: Set<Placement>) {
    if (this.disjoint) return seeds;
    let budget = Math.max(512, this.items.length * 16);
    for (const p of seeds) {
      const visit = (i: number) => {
        if (--budget < 0) return true;
        const other = this.items[i];
        if (!seeds.has(other) && haveOverlay(p, other)) seeds.add(other);
        return false;
      };
      const grid = this.grid;
      if (grid && this.large.some(visit)) return;
      const result = grid && buckets(p, (key) => grid.get(key)?.some(visit) ?? false);
      if (result) return;
      if (result === undefined) for (let i = 0; i < this.items.length; i++) if (visit(i)) return;
    }
    return seeds;
  }

  // box is the updated descendant's footprint in this parent's coordinates.
  // Earlier siblings only matter when clearing a transparent target.
  exposed(placement: Placement, target: RenderNode, box: Position, transparent: boolean) {
    if (this.barrier >= 0 && (transparent || this.rank.get(placement.child)! < this.barrier)) return false;
    if (
      this.disjoint &&
      box.x >= placement.x &&
      box.y >= placement.y &&
      box.x + box.w <= placement.x + placement.w &&
      box.y + box.h <= placement.y + placement.h
    )
      return true;
    // A deeper sub-rectangle can move while this parent stays cached.
    const i = this.rank.get(placement.child)!;
    const previous = this.memo.get(target);
    if (
      previous &&
      previous.rank === i &&
      previous.transparent === transparent &&
      previous.x === box.x &&
      previous.y === box.y &&
      previous.w === box.w &&
      previous.h === box.h
    )
      return previous.exposed;
    const blocked = (j: number) => j !== i && (transparent || j > i) && haveOverlay(box, this.items[j]);
    let hit: boolean | undefined;
    const grid = this.grid;
    if (grid) hit = this.large.some(blocked) || buckets(box, (key) => grid.get(key)?.some(blocked) ?? false);
    if (hit === undefined) {
      hit = false;
      for (let j = transparent ? 0 : i + 1; j < this.items.length; j++)
        if (blocked(j)) {
          hit = true;
          break;
        }
    }
    this.memo.set(target, { x: box.x, y: box.y, w: box.w, h: box.h, rank: i, transparent, exposed: !hit });
    return !hit;
  }
}
