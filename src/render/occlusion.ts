import type { RenderNode } from './node';
import { haveOverlay, orderedDisjoint, type Placement, type Position } from './renderTree';
import { RenderDirty as D } from './dirty';
import { placementChanges } from './properties';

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

/** Index the committed placement order. A move or reorder invalidates the index. */
export class OcclusionIndex {
  private rank = new Map<RenderNode, number>();
  private grid?: Map<string, number[]>;
  private large: number[] = [];
  private disjoint = false;
  private memo = new WeakMap<RenderNode, Position & { rank: number; transparent: boolean; exposed: boolean }>();
  constructor(private items: Placement[], private barrier: number) {
    this.disjoint = orderedDisjoint(items);
    items.forEach((p, i) => {
      this.rank.set(p.child, this.rank.has(p.child) ? -1 : i);
      // A bounded rotation still blocks overlapping siblings and is never
      // an eligible direct target. Unknown effects remain global barriers.
      if (p.radians !== 0) this.disjoint = false;
      if (!p.plain || (p.radians !== 0 && !p.footprint)) this.barrier = Math.max(this.barrier, i + 1);
    });
    if (this.disjoint || items.length <= 32) return;
    const grid: Map<string, number[]> = (this.grid = new Map());
    items.forEach((p, i) => {
      if (
        buckets(p.footprint ?? p, (key) => {
          const indices = grid.get(key);
          if (indices) indices.push(i);
          else grid.set(key, [i]);
          return false;
        }) === undefined
      )
        this.large.push(i);
    });
  }
  generation = {};

  // No entry is published until all bounds and ranks have been checked.
  // Even when reusing the grid, cached Direct patches need fresh hit maps.
  rebind(items: Placement[], barrier: number) {
    if (barrier !== -1 || this.barrier !== -1 || items.length !== this.items.length) return false;
    for (let i = 0; i < items.length; i++) {
      const a = this.items[i],
        b = items[i];
      if (placementChanges(a, b) & (D.Bounds | D.Order | D.Structure)) return false;
    }
    this.items = items;
    this.generation = {};
    return true;
  }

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
        if (!seeds.has(other) && haveOverlay(p.footprint ?? p, other.footprint ?? other)) seeds.add(other);
        return false;
      };
      const grid = this.grid;
      if (grid && this.large.some(visit)) return;
      const result = grid && buckets(p.footprint ?? p, (key) => grid.get(key)?.some(visit) ?? false);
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
    const blocked = (j: number) =>
      j !== i && (transparent || j > i) && haveOverlay(box, this.items[j].footprint ?? this.items[j]);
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
