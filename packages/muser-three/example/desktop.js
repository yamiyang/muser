import { DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Button3D, Knob3D, Indicator3D, ThreeComponent } from '../src/index.ts';
import { classic } from './classic.js';
import { mountDevice } from './device.js';

// A removable transport for the Classic. Only the preview mounts these children.
// The CRT and the hardware read the same state, including playback speed.
class Transport extends ThreeComponent {
  render({ group, own }) {
    function layer(z, w, h, d, r, color) {
      const mesh = new Mesh(
        own(new RoundedBoxGeometry(w, h, d, 4, r)),
        own(new MeshStandardMaterial({ color, roughness: 0.54 }))
      );
      mesh.position.z = z;
      group.add(mesh);
    }
    layer(-0.24, 5.26, 1.5, 0.26, 0.12, 0xa8a69e);
    layer(-0.145, 5.28, 1.51, 0.05, 0.02, 0x433f39);
    layer(-0.08, 5.33, 1.55, 0.21, 0.1, 0xede8d9);
    const position = (node, x, y, w, h = w) => {
      node.group.position.set(x, y, 0.041);
      node.group.scale.set(w, h, 1.12);
    };
    return () => {
      const { playing, level, previous, play, next, speed } = this.props;
      position(
        this.child(Button3D, 'previous', {
          color: 0xd2d1c7,
          label: '◀◀',
          labelColor: '#151719',
          onPress: previous,
        }),
        -1.97,
        0,
        1.18,
        1.58
      );
      position(
        this.child(Button3D, 'play', {
          color: 0x163fff,
          label: playing ? 'II' : '▶',
          onPress: play,
        }),
        -0.657,
        0,
        1.88,
        1.58
      );
      position(
        this.child(Button3D, 'next', {
          color: 0xd2d1c7,
          label: '▶▶',
          labelColor: '#151719',
          onPress: next,
        }),
        0.663,
        0,
        1.18,
        1.58
      );
      position(
        this.child(Knob3D, 'speed', {
          color: 0x282b32,
          value: level / 100,
          onChange: speed,
        }),
        1.875,
        0,
        1.24
      );
      position(this.child(Indicator3D, 'light', { active: playing, color: 0x10dc6c }), 1.29, 0.54, 0.55);
    };
  }
}

const desktop = {
  ...classic,
  build(context, texture, stage) {
    const monitor = new Group();
    // Keep the original camera and glass animation. The keyboard stays on
    // the desk when the user rotates the computer to examine the back.
    const sync = classic.build({ ...context, scene: monitor }, texture);
    const key = new DirectionalLight(0xfff7e5, 2.55);
    key.position.set(-2, 4, 5);
    context.scene.add(monitor, key, new HemisphereLight(0xffffff, 0x8095e9, 1.6));
    const actions = {
      previous: () => stage.setState({ track: (stage.state.track + 2) % 3 }),
      play: () => stage.setState({ playing: !stage.state.playing }),
      next: () => stage.setState({ track: (stage.state.track + 1) % 3 }),
      speed: (v) => stage.setState({ level: Math.round(v * 100) }),
    };
    return (state) => {
      const rest = 1 - state.split;
      sync(state);
      monitor.scale.setScalar(1 - 0.16 * rest);
      monitor.position.set(0.2 * rest, 0.78 * rest, 0);
      const { group } = stage.child(Transport, 'transport', {
        playing: state.playing,
        level: state.level,
        ...actions,
      });
      group.visible = rest > 0;
      group.position.set(-0.32, -2.42 - 3.2 * state.split, 1.37);
      group.rotation.set(-0.77, -0.29, -0.055, 'YXZ');
      group.scale.setScalar(0.94);
    };
  },
  accessory(node) {
    if (node instanceof Button3D) return node;
    if (node instanceof Knob3D) return node;
  },
};
export function createDesktop(en, ratio, notify) {
  return mountDevice(desktop, en, ratio, notify);
}
