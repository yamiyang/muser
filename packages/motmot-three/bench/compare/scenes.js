import { motion as swarm } from '../motion.js';
import { corridor as warehouse } from '../corridor.js';
import { churn as replacements, transparent as layers } from '../churn.js';

// Reuse the camera, assets and edits from the original pixel-audited scenes.
// The host owns its render loop. The manual model only changes Three objects,
// while a Kinyo update submits the scene through the framework's own flush.
function scenario(factory, THREE) {
  const { name, width, height, create } = factory({ THREE });
  return {
    width,
    height,
    phases: [name],
    mountMot(canvas, api) {
      const session = factory({ ...api, THREE });
      session.mount(canvas, 'motmot');
      return {
        step(phase, t) {
          session.step(t);
        },
        get stats() {
          return session.stats;
        },
        destroy: session.destroy,
      };
    },
    create(scene, camera) {
      const model = create(scene, camera);
      return {
        objects: model.objects,
        step(phase, t) {
          model.step(t);
        },
        destroy: model.destroy,
      };
    },
  };
}

export const motion = (THREE) => scenario(swarm, THREE);
export const corridor = (THREE) => scenario(warehouse, THREE);
export const churn = (THREE) => scenario(replacements, THREE);
export const transparent = (THREE) => scenario(layers, THREE);
export { mixed } from './mixed.js';
