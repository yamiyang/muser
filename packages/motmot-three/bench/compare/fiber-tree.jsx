// Same business hierarchy as Fleet. Deliberately keep the wheels as ordinary
// JSX meshes here; the separate instanced Fiber trial measures manual batching.
import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { poseCar, poseWheel, wheels } from '../../example/fleet-model.js';
import { useFleet } from './use-fleet.js';
function Wheel({ part, index, args, registry }) {
  const state = useRef({ part, mesh: null, steer: 0, angle: 0 });
  function attach(mesh) {
    const wheel = state.current;
    wheel.mesh = mesh;
    registry[index] = mesh ? wheel : null;
    if (mesh) poseWheel(mesh, part.side, part.axle, wheel.steer, wheel.angle);
  }
  return <mesh args={args} ref={attach} frustumCulled={false} />;
}

function Car({ vehicle, index, shared, registry }) {
  const { x, z, paint } = vehicle;
  function attach(group) {
    if (group) poseCar(group, x, z);
  }
  return (
    <group ref={attach} dispose={null}>
      <mesh args={shared.shells[paint]} frustumCulled={false} />
      <mesh args={shared.accents} frustumCulled={false} />
      {wheels.map((part, i) => (
        <Wheel
          key={part.key}
          part={part}
          index={index * wheels.length + i}
          args={shared.wheel}
          registry={registry}
        />
      ))}
    </group>
  );
}

export function FleetTree({ control }) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const { width, height } = useThree((s) => s.size);
  const { layout, shared, registry, advance } = useFleet(scene, camera, width, height);
  useFrame(() => advance(control.current.phase, control.current.t));

  return layout.vehicles.map(({ key, props }, index) => (
    <Car key={key} vehicle={props} index={index} shared={shared} registry={registry} />
  ));
}
