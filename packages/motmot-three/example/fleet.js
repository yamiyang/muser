// The public example declares ordinary vehicles and wheels. Kinyo alone
// decides which draws can share GPU resources and instance buffers.
import { Mesh } from 'three';
import { mot as component } from '../src/index.ts';
import {
  aim,
  body,
  configureFleet,
  details,
  initialView,
  paints,
  poseCar,
  poseWheel,
  positionOf,
  trim,
  wheels,
  wheelShape,
} from './fleet-model.js';

export { COUNT, COLORS } from './fleet-model.js';

export const Wheel = component('three', ({ group, shared, signal, expose }) => {
  const angle = signal(0);
  const steer = signal(0);
  expose({ angle, steer });
  group.add(new Mesh(shared(wheelShape), shared(trim)));
  return ({ side, axle }) => {
    poseWheel(group, side, axle, steer.value, angle.value);
  };
});

export const Car = component('three', ({ group, child, signal, shared, expose, find }) => {
  const paint = signal(null);
  const shell = new Mesh(shared(body), shared(paints[0]));
  group.add(shell, new Mesh(shared(details), shared(trim)));
  expose({ paint, wheel: (key) => find(Wheel, key).api });
  return ({ x, z, paint: initial }) => {
    poseCar(group, x, z);
    shell.material = shared(paints[paint.value ?? initial]);
    for (const { key, side, axle } of wheels) child(Wheel, key, { side, axle });
  };
});

export const Fleet = component('scene', ({ scene, camera, config, child, signal, expose, find }) => {
  const layout = configureFleet(scene, config.width, config.height);
  const view = signal({ ...initialView });
  const car = (index) => find(Car, 'car-' + index);
  expose({
    camera, view, car,
    wheel: (index, key = 'FL') => car(index).api.wheel(key),
    color: (index) => car(index).api.paint.value ?? layout.vehicles[index].props.paint,
    positionOf: (index) => positionOf(index, layout),
    move: (patch) => view.update((previous) => ({ ...previous, ...patch })),
  });
  return () => {
    for (const { key, props } of layout.vehicles) child(Car, key, props);
    aim(camera, layout, view.value);
  };
});
