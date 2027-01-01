import { Group, Mesh } from 'three';
import { useLayoutEffect, useMemo } from 'react';
import { createRoot, extend, useFrame, useThree } from '@react-three/fiber';
import { world } from './direct.js';

function Batches({ control, spec }) {
  const scene = useThree((s) => s.scene),
    camera = useThree((s) => s.camera);
  const model = useMemo(() => spec.create(scene, camera), [spec, scene, camera]);
  useLayoutEffect(() => () => model.destroy(), [model]);
  useFrame(() => {
    const { phase, t } = control.current;
    if (phase !== 'mount') model.step(phase, t);
  });
  return model.objects.map((object) => <primitive object={object} key={object.uuid} dispose={null} />);
}

export async function fiber(canvas, spec, Content = Batches) {
  const { renderer, camera, scene } = world(canvas, spec);
  if (Content !== Batches) extend({ Group, Mesh });
  const root = createRoot(canvas);
  await root.configure({
    gl: renderer,
    scene,
    camera,
    flat: true,
    dpr: 1,
    frameloop: 'never',
    size: { width: spec.width, height: spec.height, top: 0, left: 0 },
  });
  const control = { current: { phase: 'mount', t: 0 } };
  const store = root.render(<Content control={control} spec={spec} />);
  let time = 0;
  // Use Fiber's subscribers and renderer, advancing exactly once per input.
  store.getState().advance(time);
  return {
    step(phase, t) {
      control.current.phase = phase;
      control.current.t = t;
      store.getState().advance((time += 1 / 60));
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
