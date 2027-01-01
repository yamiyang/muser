// Both paths share the public demo's geometry, camera, layout and poses.
// Only the hand-written path owns instance buffers and update ranges.
import {
  aim,
  body,
  configureFleet,
  COUNT,
  details,
  initialView,
  paints,
  poseCar,
  poseWheel,
  trim,
  wheels,
  wheelShape,
} from '../../example/fleet-model.js';

const width = 1280;
const height = 900;
const selected = initialView.focus * wheels.length;

export const yaw = (t) => 0.12 * Math.sin(t * 0.32);
export const steering = (t) => ({ steer: 0.5 * Math.sin(t * 0.6), angle: t * 0.31 });
export const wheelAngle = (t) => 1.4 + t * 0.16;
// A prime stride permutes the slots. Each of the 4,000 wheels has its own speed.
export const variedAngle = (t, index) =>
  1.4 + t * (0.08 + 0.16 * (((index * 1543) % (COUNT * wheels.length)) / (COUNT * wheels.length)));

function mountMot(canvas, runtime) {
  if (runtime.mountLegacy) return runtime.mountLegacy(canvas, runtime);
  const { Mot, Fleet, batching = true } = runtime;
  const stage = Fleet({ canvas, width, height, pixelRatio: 1 });
  stage.batching = batching;
  const app = new Mot([stage]);
  app.render();
  const parts = Array.from({ length: COUNT * wheels.length }, (_, i) =>
    stage.api.wheel(Math.floor(i / wheels.length), wheels[i % wheels.length].key)
  );
  return {
    step(phase, t) {
      if (phase === 'camera') stage.api.move({ yaw: yaw(t) });
      else if (phase === 'oneWheel') {
        const state = steering(t);
        parts[selected].steer.value = state.steer;
        parts[selected].angle.value = state.angle;
      } else if (phase === 'allWheels') {
        const angle = wheelAngle(t);
        for (const wheel of parts) wheel.angle.value = angle;
      } else if (phase === 'variedWheels') {
        for (let i = 0; i < parts.length; i++) parts[i].angle.value = variedAngle(t, i);
      } else throw Error('Unknown fleet phase: ' + phase);
      app.flush();
    },
    get stats() {
      return { ...stage.stats, frame: stage.framesRendered };
    },
    destroy() {
      app.destroy();
    },
  };
}

export function fleet(THREE) {
  function create(scene, camera) {
    const layout = configureFleet(scene, width, height);
    const view = { ...initialView };
    aim(camera, layout, view);

    // All camera poses are overviews that fit the entire fleet.
    // No per-mesh culling is necessary in the manual implementations.
    function instances(geometry, material, count) {
      const batch = new THREE.InstancedMesh(geometry, material, count);
      batch.frustumCulled = false;
      batch.matrixAutoUpdate = false;
      return batch;
    }
    const sizes = new Uint32Array(paints.length);
    for (const { props } of layout.vehicles) sizes[props.paint]++;
    const geometry = body();
    // Preserve material creation order for equal-depth faces.
    const shells = new Map();
    const base = paints[0]();
    const accent = trim();
    const extras = instances(details(), accent, COUNT);
    const tires = instances(wheelShape(), accent, COUNT * wheels.length);
    tires.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const car = new THREE.Object3D();
    const parents = [];
    for (const { props } of layout.vehicles) {
      const { x, z, paint } = props;
      let shell = shells.get(paint);
      if (!shell) {
        shell = instances(geometry, paint === 0 ? base : paints[paint](), sizes[paint]);
        shell.count = 0;
        shells.set(paint, shell);
      }
      poseCar(car, x, z);
      car.updateMatrix();
      shell.setMatrixAt(shell.count++, car.matrix);
      extras.setMatrixAt(parents.length, car.matrix);
      parents.push(car.matrix.clone());
    }

    // In the bulk phase wheels at the same axle and side share their angle.
    // The previously steered wheel keeps its independent steering offset.
    const scratch = new THREE.Object3D();
    const world = new THREE.Matrix4();
    const local = wheels.map(() => new THREE.Matrix4());
    let steer = 0;
    function transform(index, steeringAngle, angle) {
      const { side, axle } = wheels[index];
      poseWheel(scratch, side, axle, steeringAngle, angle);
      scratch.updateMatrix();
      return scratch.matrix;
    }
    function writeSelected(angle) {
      const parent = parents[initialView.focus];
      tires.setMatrixAt(selected, world.multiplyMatrices(parent, transform(0, steer, angle)));
    }
    function writeAll(angle) {
      for (let j = 0; j < local.length; j++) local[j].copy(transform(j, 0, angle));
      let slot = 0;
      for (let i = 0; i < parents.length; i++)
        for (let j = 0; j < local.length; j++)
          tires.setMatrixAt(slot++, world.multiplyMatrices(parents[i], local[j]));
      if (steer !== 0) writeSelected(angle);
    }
    function writeVaried(t) {
      let slot = 0;
      for (let i = 0; i < parents.length; i++) {
        for (let j = 0; j < wheels.length; j++) {
          const matrix = transform(j, slot === selected ? steer : 0, variedAngle(t, slot));
          tires.setMatrixAt(slot++, world.multiplyMatrices(parents[i], matrix));
        }
      }
    }
    writeAll(0);
    const objects = [...shells.values(), extras, tires];
    return {
      objects,
      step(phase, t) {
        if (phase === 'camera') {
          view.yaw = yaw(t);
          aim(camera, layout, view);
        } else if (phase === 'oneWheel') {
          const state = steering(t);
          steer = state.steer;
          writeSelected(state.angle);
          tires.instanceMatrix.addUpdateRange(selected * 16, 16);
          tires.instanceMatrix.needsUpdate = true;
        } else if (phase === 'allWheels') {
          writeAll(wheelAngle(t));
          tires.instanceMatrix.needsUpdate = true;
        } else if (phase === 'variedWheels') {
          writeVaried(t);
          tires.instanceMatrix.needsUpdate = true;
        } else throw Error('Unknown fleet phase: ' + phase);
      },
      destroy() {
        for (const object of objects) object.dispose();
        for (const shell of shells.values()) shell.material.dispose();
        geometry.dispose();
        extras.geometry.dispose();
        tires.geometry.dispose();
        accent.dispose();
      },
    };
  }
  return { width, height, phases: ['camera', 'oneWheel', 'allWheels', 'variedWheels'], mountMot, create };
}
