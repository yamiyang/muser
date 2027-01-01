import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';

// All three manual hosts receive the exact same mutable Three.js model.
export function world(canvas, { width, height }) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(width, height, false);
  const camera = new PerspectiveCamera(45, width / height, 0.1, 1000);
  camera.position.z = 5;
  return { renderer, camera, scene: new Scene() };
}

export function direct(canvas, spec) {
  const { renderer, scene, camera } = world(canvas, spec);
  const model = spec.create(scene, camera);
  for (const object of model.objects) scene.add(object);
  renderer.render(scene, camera);
  return {
    step(phase, t) {
      model.step(phase, t);
      renderer.render(scene, camera);
    },
    get stats() {
      return renderer.info.render;
    },
    destroy() {
      model.destroy();
      renderer.dispose();
    },
  };
}
