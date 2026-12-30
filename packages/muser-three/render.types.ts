// Type-check the public declarations emitted by the package build.
import { Element, Muser, type Painter } from 'muser';
import { Mesh, BoxGeometry, MeshBasicMaterial } from 'three';
import {
  ThreeComponent,
  ThreeElement,
  ThreeStage,
  type ObjectContext,
  type SceneContext,
  BarSeries3D,
  Button3D,
  Knob3D,
  Label3D,
  Switch3D,
  bindControls,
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

new Muser([new Stage(), new Miniature(), new LegacyStage(), new Label()]);

class Console extends ThreeStage {
  render({ own }: SceneContext) {
    if (this.canvas instanceof HTMLCanvasElement) own(bindControls(this, this.canvas));
    return () => {
      this.child(Knob3D, 'gain', { value: 0.2, onChange: (gain) => this.setState({ gain }) });
      this.child(Switch3D, 'power', { checked: true });
      this.child(Label3D, 'caption', { text: '增益' });
      this.child(Button3D, 'key', { label: 'OK' });
      this.child(BarSeries3D, 'bars', { values: [0.1, 0.25, 0.9] as const });
      // @ts-expect-error checked must be a boolean.
      this.child(Switch3D, 'invalid', { checked: 'no' });
    };
  }
}
