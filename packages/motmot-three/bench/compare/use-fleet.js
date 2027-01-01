import { useLayoutEffect, useMemo } from 'react';
import { Color } from 'three';
import {
  aim,
  body,
  details,
  fleetLayout,
  initialView,
  paints,
  poseWheel,
  sky,
  trim,
  wheels,
  wheelShape,
} from '../../example/fleet-model.js';
import { steering, variedAngle, wheelAngle, yaw } from './fleet.js';

function assets(layout) {
  const shell = body();
  const base = paints[0]();
  const accents = details();
  const rubber = wheelShape();
  const dark = trim();
  // Material IDs break ties for shared depth, just as in the fleet demo.
  const colors = [base];
  for (const { props } of layout.vehicles) colors[props.paint] ??= paints[props.paint]();
  return {
    shells: colors.map((paint) => [shell, paint]),
    accents: [accents, dark],
    wheel: [rubber, dark],
    dispose() {
      for (const item of [shell, accents, rubber, dark, ...colors]) item?.dispose();
    },
  };
}

function turn(wheel, angle, steer = wheel.steer) {
  const { part, mesh } = wheel;
  wheel.steer = steer;
  wheel.angle = angle;
  poseWheel(mesh, part.side, part.axle, steer, angle);
  mesh.updateMatrixWorld();
}

export function useFleet(scene, camera, width, height) {
  const layout = useMemo(() => fleetLayout(width, height), [width, height]);
  const shared = useMemo(() => assets(layout), [layout]);
  const registry = useMemo(() => new Array(layout.vehicles.length * wheels.length), [layout]);
  useLayoutEffect(() => () => shared.dispose(), [shared]);
  useLayoutEffect(() => {
    const previous = scene.matrixWorldAutoUpdate;
    const background = scene.background;
    scene.background = new Color(sky);
    aim(camera, layout, initialView);
    // Cars are stationary. Compute their world transforms once on commit,
    // then propagate only the modified wheel transforms before each render.
    scene.updateMatrixWorld(true);
    scene.matrixWorldAutoUpdate = false;
    return () => {
      scene.matrixWorldAutoUpdate = previous;
      scene.background = background;
    };
  }, [scene, camera, layout]);

  function advance(phase, t) {
    if (phase === 'camera') aim(camera, layout, { ...initialView, yaw: yaw(t) });
    else if (phase === 'oneWheel') {
      const { angle, steer } = steering(t);
      turn(registry[initialView.focus * wheels.length], angle, steer);
    } else if (phase === 'allWheels') {
      const angle = wheelAngle(t);
      for (const wheel of registry) turn(wheel, angle);
    } else if (phase === 'variedWheels') {
      for (let i = 0; i < registry.length; i++) turn(registry[i], variedAngle(t, i));
    } else if (phase !== 'mount') throw Error('Unknown fleet phase: ' + phase);
  }
  return { layout, shared, registry, advance };
}
