// Type-check the public declarations emitted by the package build.
import { Element, Mot, type Painter } from 'motmot/core';
import { Mesh, BoxGeometry, MeshBasicMaterial } from 'three';
import {
  ThreeComponent,
  ThreeElement,
  ThreeStage,
  type ObjectContext,
  type SceneContext,
  BarSeries3D,
  Button3D,
  Indicator3D,
  Knob3D,
  Label3D,
  Pad3D,
  Progress3D,
  Segmented3D,
  Slider3D,
  Switch3D,
  bindControls,
  type ControlTheme3D,
} from './dist';

const material = () => new MeshBasicMaterial();
class Part extends ThreeComponent<{ x: number }> {
  render({ group, shared, own }: ObjectContext) {
    group.add(new Mesh(own(new BoxGeometry()), shared(material)));
    return () => {
      group.position.x = this.props.x;
    };
  }
}

class Stage extends ThreeStage {
  render({ scene, camera }: SceneContext) {
    scene.add(camera);
    return () => {
      this.child(Part, 'part', { x: 1 });
      // @ts-expect-error The child's prop type must survive context adaptation.
      this.child(Part, 'invalid', { x: 'one' });
    };
  }
}

class Miniature extends ThreeElement {
  render(context: SceneContext) {
    // @ts-expect-error A root context has a scene, not a component group.
    context.group.clear();
    return () => {};
  }
}

class LegacyPart extends ThreeComponent {
  protected createObject({ group }: ObjectContext) {
    return () => group.position.set(1, 2, 3);
  }
}
class LegacyStage extends ThreeStage {
  protected createScene({ camera }: SceneContext) {
    camera.position.z = 5;
    return () => this.child(LegacyPart, 'part', {});
  }
}

class Label extends Element<{ text: string }> {
  render(element: this): Painter {
    return () => {
      element.props.text.toUpperCase();
    };
  }
}

new Mot([new Stage(), new Miniature(), new LegacyStage(), new Label()]);

class Console extends ThreeStage {
  render({ own }: SceneContext) {
    if (this.canvas instanceof HTMLCanvasElement) own(bindControls(this, this.canvas));
    const theme: ControlTheme3D = { surface: 0x131527, accent: '#356aff' };
    return () => {
      this.child(Knob3D, 'gain', { value: 0.2, onChange: (gain) => this.setState({ gain }) });
      this.child(Switch3D, 'power', { checked: true });
      this.child(Label3D, 'caption', { text: '增益' });
      this.child(Button3D, 'key', { label: 'OK' });
      this.child(BarSeries3D, 'bars', { values: [0.1, 0.25, 0.9] as const });
      this.child(Slider3D, 'fader', {
        value: 0.4,
        step: 0.1,
        theme,
        onChange: (level) => this.setState({ level }),
      });
      this.child(Segmented3D, 'mode', {
        options: ['A', 'B'] as const,
        value: 1,
        onChange: (index) => index.toFixed(),
      });
      this.child(Pad3D, 'pan', {
        value: { x: 0.2, y: 0.5 },
        onChange: (p) => this.setState({ x: p.x, y: p.y }),
      });
      this.child(Indicator3D, 'power-led', { active: true, color: 0xff0033 });
      this.child(Progress3D, 'loading', { value: 0.5, theme });
      // @ts-expect-error The pad reports a pair of coordinates, not a scalar.
      this.child(Pad3D, 'bad-pad', { value: 0.2 });
      // @ts-expect-error The selected value is an index.
      this.child(Segmented3D, 'bad-mode', { value: 'B', options: ['A', 'B'] });
      // @ts-expect-error checked must be a boolean.
      this.child(Switch3D, 'invalid', { checked: 'no' });
    };
  }
}

// Declare typed, stateful components with the functional renderer.
import { component } from './dist';
import type { Signal } from 'motmot/core';
const Moving = component<{ x: number }, { angle: Signal<number> }>(
  'three',
  ({ signal, expose, group }) => {
    const angle = signal(0);
    expose({ angle });
    return ({ x }) => {
      group.position.x = x;
      group.rotation.z = angle.value;
    };
  },
  { instance: true }
);
const World = component('scene', ({ camera, child, find }) => {
  camera.position.z = 10;
  return () => {
    const part = child(Moving, 'wheel', { x: 1 }, { instance: true });
    // @ts-expect-error The instance policy is a boolean and is separate from user props.
    child(Moving, 'invalid-policy', { x: 1 }, { instance: 'true' });
    const active: Signal<number> = find(Moving, 'wheel')?.api.angle ?? part.api.angle;
    // @ts-expect-error The signal must retain its number type.
    active.value = 'zero';
    // @ts-expect-error A signal component receives its declared props.
    child(Moving, 'bad', { x: false });
  };
});
const world = World({ width: 200, height: 200 });
new Mot([world]);
void world.whenRendered();
