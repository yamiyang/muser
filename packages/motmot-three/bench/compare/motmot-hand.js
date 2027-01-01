// Control experiment: run the very same mutable Three model as the Fiber
// useFrame host. One stage owns the whole model and makes one state change
// per input. No individual component or lifecycle per logical mesh here.
import { Mot } from 'motmot/core';
import { ThreeStage } from '../../src/index.ts';

export function hand(canvas, spec) {
  class Host extends ThreeStage {
    state = { command: null };
    render({ scene, camera, own }) {
      const model = spec.create(scene, camera);
      own({ dispose: () => model.destroy() });
      for (const object of model.objects) scene.add(object);
      return () => {
        const command = this.state.command;
        if (command) model.step(command.phase, command.t);
      };
    }
  }
  const stage = new Host({ canvas, width: spec.width, height: spec.height, pixelRatio: 1 });
  const app = new Mot([stage]);
  app.render();
  return {
    step(phase, t) {
      stage.setState({ command: { phase, t } });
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
