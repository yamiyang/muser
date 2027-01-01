// Frozen class-based control for comparison against previous kernels.
import { variedAngle, steering, wheelAngle, yaw } from './fleet.js';
import { Mesh } from 'three';
import { ThreeComponent, ThreeStage } from '../../src/index.ts';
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
  positionOf,
  trim,
  wheels,
  wheelShape,
} from '../../example/fleet-model.js';

export { COUNT, COLORS } from '../../example/fleet-model.js';

export class Wheel extends ThreeComponent {
  state = { steer: 0, angle: 0 };
  render({ group, shared }) {
    group.add(new Mesh(shared(wheelShape), shared(trim)));
    return () => {
      const { side, axle } = this.props;
      poseWheel(group, side, axle, this.state.steer, this.state.angle);
    };
  }
}

export class Car extends ThreeComponent {
  state = { paint: null };
  render({ group, shared }) {
    const shell = new Mesh(shared(body), shared(paints[0]));
    group.add(shell, new Mesh(shared(details), shared(trim)));
    return () => {
      const { x, z, paint } = this.props;
      poseCar(group, x, z);
      shell.material = shared(paints[this.state.paint ?? paint]);
      for (const { key, side, axle } of wheels) this.child(Wheel, key, { side, axle });
    };
  }
}

export class Fleet extends ThreeStage {
  state = { ...initialView };

  positionOf(index) {
    return positionOf(index, this);
  }

  car(index) {
    return this.childMap['car-' + index];
  }
  wheel(index, key = 'FL') {
    return this.car(index).childMap[key];
  }

  render({ scene, camera }) {
    this.camera = camera;
    const layout = configureFleet(scene, this.config.width, this.config.height);
    this.columns = layout.columns;
    this.rows = layout.rows;
    return () => {
      for (const { key, props } of layout.vehicles) this.child(Car, key, props);
      aim(camera, layout, this.state);
    };
  }
}

const width = 1280;
const height = 900;
const selected = initialView.focus * wheels.length;
export function mountLegacy(canvas, { Mot, batching = true }) {
  const stage = new Fleet({ canvas, width, height, pixelRatio: 1 });
  stage.batching = batching;
  const app = new Mot([stage]);
  app.render();
  const parts = Array.from({ length: COUNT * wheels.length }, (_, i) =>
    stage.wheel(Math.floor(i / wheels.length), wheels[i % wheels.length].key)
  );
  return {
    step(phase, t) {
      if (phase === 'camera') stage.setState({ yaw: yaw(t) });
      else if (phase === 'oneWheel') parts[selected].setState(steering(t));
      else if (phase === 'allWheels') {
        const change = { angle: wheelAngle(t) };
        for (const wheel of parts) wheel.setState(change);
      } else if (phase === 'variedWheels') {
        for (let i = 0; i < parts.length; i++) parts[i].setState({ angle: variedAngle(t, i) });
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
