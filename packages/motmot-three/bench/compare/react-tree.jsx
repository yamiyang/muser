// Same Car / Wheel React hierarchy as FiberTree. React DOM owns lifetimes;
// each component explicitly creates and attaches its Three.js objects.
import { useLayoutEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Group, Mesh } from 'three';
import { poseCar, poseWheel, wheels } from '../../example/fleet-model.js';
import { useFleet } from './use-fleet.js';
import { world } from './direct.js';

function mesh(args) {
  const object = new Mesh(...args);
  object.frustumCulled = false;
  return object;
}
function Wheel({ part, parent, index, shared, registry }) {
  useLayoutEffect(() => {
    const node = mesh(shared.wheel);
    poseWheel(node, part.side, part.axle, 0, 0);
    parent.add(node);
    registry[index] = { part, mesh: node, angle: 0, steer: 0 };
    return () => {
      registry[index] = null;
      parent.remove(node);
    };
  }, [parent, part, shared, registry, index]);
  return null;
}

function Car({ scene, vehicle, shared, index, registry }) {
  const group = useMemo(() => {
    const node = new Group();
    poseCar(node, vehicle.x, vehicle.z);
    node.add(mesh(shared.shells[vehicle.paint]), mesh(shared.accents));
    return node;
  }, [vehicle, shared]);
  useLayoutEffect(() => {
    scene.add(group);
    return () => scene.remove(group);
  }, [scene, group]);
  return wheels.map((part, i) => (
    <Wheel
      key={part.key}
      part={part}
      parent={group}
      index={index * wheels.length + i}
      shared={shared}
      registry={registry}
    />
  ));
}

export function reactTree(canvas, spec) {
  const root = createRoot(document.getElementById('host'));
  const { renderer, scene, camera } = world(canvas, spec);
  let update;
  function Fleet() {
    const { layout, shared, registry, advance } = useFleet(scene, camera, spec.width, spec.height);
    useLayoutEffect(() => {
      update = advance;
    }, [advance]);
    return layout.vehicles.map(({ key, props }, index) => (
      <Car key={key} scene={scene} vehicle={props} shared={shared} registry={registry} index={index} />
    ));
  }
  flushSync(() => root.render(<Fleet />));
  renderer.render(scene, camera);
  return {
    step(phase, t) {
      update(phase, t);
      renderer.render(scene, camera);
    },
    get stats() {
      return renderer.info.render;
    },
    destroy() {
      root.unmount();
      renderer.dispose();
    },
  };
}
