// Imported ONLY by the separate --profile build. One new isolated realm per
// trial. No clocks inside the component, entity, or instance loops.
import { Mot } from 'motmot/core';
import { Batches } from '../../src/batches.ts';

let commandStart, commandEnd, batchStart, batchEnd, drawStart, drawEnd;
let commands = 0,
  batches = 0,
  draws = 0;
const seen = new WeakSet();
for (const method of ['render', 'flush']) {
  const commit = Mot.prototype[method];
  Mot.prototype[method] = function (...args) {
    commands++;
    commandStart = performance.now();
    const result = commit.apply(this, args);
    commandEnd = performance.now();
    return result;
  };
}
const render = Batches.prototype.render;
Batches.prototype.render = function (renderer, ...args) {
  batches++;
  batchStart = performance.now();
  if (!seen.has(renderer)) {
    seen.add(renderer);
    const draw = renderer.render;
    renderer.render = function (...params) {
      draws++;
      drawStart = performance.now();
      const result = draw.apply(this, params);
      drawEnd = performance.now();
      return result;
    };
  }
  const result = render.call(this, renderer, ...args);
  batchEnd = performance.now();
  return result;
};
export function breakdown(start, submitted) {
  if (commands !== 1 || batches !== 1 || draws !== 1)
    throw Error('Expected one commit, one compositor pass and one renderer call');
  commands = batches = draws = 0;
  const draw = drawEnd - drawStart;
  const batch = batchEnd - batchStart;
  return {
    input: commandStart - start,
    commit: commandEnd - commandStart - batch,
    batch: batch - draw,
    draw,
    after: submitted - commandEnd,
  };
}
