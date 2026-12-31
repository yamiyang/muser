import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type ColorRepresentation,
} from 'three';
import { ThreeComponent, type ObjectContext } from './components';
import { Label3D } from './label';
import type { ThreeStage } from './index';
import { Pad3D, Segmented3D, Slider3D, isGrip, padReach, segmentWidth, sliderReach } from './instruments';
import { accent, cap, dark, motion, plastic, unit, white } from './control-parts';

const ring = () => new CylinderGeometry(0.43, 0.45, 0.065, 64).rotateX(Math.PI / 2);
const dial = () => new CylinderGeometry(0.373, 0.391, 0.31, 80).rotateX(Math.PI / 2);
const rim = () => new CylinderGeometry(0.36, 0.375, 0.025, 80).rotateX(Math.PI / 2);
const notch = () => new BoxGeometry(0.028, 0.166, 0.008);
const tick = () => new BoxGeometry(0.015, 0.064, 0.008);
const groove = () => new BoxGeometry(0.015, 0.016, 0.252);
const sweep = Math.PI * 1.5;

export interface Knob3DProps {
  /** Normalized value, from zero at 7:30 to one at 4:30. */
  value: number;
  color?: ColorRepresentation;
  onChange?: (value: number) => void;
}

export class Knob3D extends ThreeComponent<Knob3DProps> {
  render({ group, shared, own }: ObjectContext) {
    const base = new Mesh(shared(ring), shared(dark));
    base.position.z = 0.03;
    const rotor = new Group();
    const blueFinish = shared(accent);
    const body = new Mesh(shared(dial), blueFinish);
    const top = new Mesh(shared(rim), body.material);
    const mark = new Mesh(shared(notch), shared(white));
    body.position.z = 0.215;
    top.position.z = 0.382;
    mark.position.set(0, 0.256, 0.395);
    rotor.add(body, top, mark);
    group.add(base, rotor);
    const ribs = Array.from({ length: 48 }, (_, i) => {
      const a = (i * Math.PI) / 24;
      const rib = new Mesh(shared(groove), body.material);
      rib.rotation.z = a;
      rib.position.set(-Math.sin(a) * 0.383, Math.cos(a) * 0.383, 0.208);
      rotor.add(rib);
      return rib;
    });
    for (let i = 0; i <= 20; i++) {
      const a = sweep * (i / 20 - 0.5);
      const line = new Mesh(shared(tick), shared(dark));
      line.rotation.z = a;
      line.position.set(-Math.sin(a) * 0.526, Math.cos(a) * 0.526, 0.006);
      if (i % 5) line.scale.y = 0.48;
      group.add(line);
    }
    let custom: MeshStandardMaterial | undefined;
    return () => {
      const { value, color } = this.props;
      rotor.rotation.z = sweep * (0.5 - unit(value));
      const material = color === undefined ? blueFinish : (custom ??= own(plastic(color)));
      if (color !== undefined) material.color.set(color);
      if (body.material !== material) {
        body.material = top.material = material;
        for (const rib of ribs) rib.material = material;
      }
    };
  }
}

const bezel = () => cap(1.05, 0.535, 0.2675, 0.045);
const track = () => cap(0.98, 0.463, 0.2315, 0.019);
const thumb = () => new CylinderGeometry(0.195, 0.22, 0.109, 64).rotateX(Math.PI / 2);
const idle = () => plastic(0x565d6a);

export interface Switch3DProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
}

export class Switch3D extends ThreeComponent<Switch3DProps> {
  state = { travel: 0 };
  created() {
    this.state.travel = Number(Boolean(this.props.checked));
  }
  render({ group, shared }: ObjectContext) {
    const base = new Mesh(shared(bezel), shared(dark));
    const off = shared(idle),
      on = shared(accent);
    const bed = new Mesh(shared(track), off);
    const handle = new Mesh(shared(thumb), shared(white));
    bed.position.z = 0.064;
    handle.position.z = 0.157;
    group.add(base, bed, handle);
    let target = this.state.travel;
    let stop: (() => void) | undefined;
    return () => {
      const next = Number(Boolean(this.props.checked));
      if (next !== target) {
        stop?.();
        target = next;
        if (motion()) stop = this.smoothState({ travel: next }, 145);
        else this.state.travel = next;
      }
      const u = this.state.travel;
      handle.position.x = (u * u * (3 - 2 * u) - 0.5) * 0.514;
      bed.material = u < 0.5 ? off : on;
    };
  }
}

const socket = () => cap(0.815, 0.715, 0.114, 0.057);
const key = () => cap(0.72, 0.62, 0.082, 0.146);
export interface Button3DProps {
  /** Short legend printed on the moving face. */
  label?: string;
  labelColor?: string;
  color?: ColorRepresentation;
  onPress?: () => void;
}

export class Button3D extends ThreeComponent<Button3DProps> {
  state = { pressure: 0 };
  private stop?: () => void;

  /** Also usable with alternative input devices. Activation happens on release. */
  press(down: boolean) {
    if (this.disposed) return;
    this.stop?.();
    if (down || !motion()) void this.setState({ pressure: Number(down) });
    else this.stop = this.smoothState({ pressure: 0 }, 95);
  }

  render({ group, shared, own }: ObjectContext) {
    const base = new Mesh(shared(socket), shared(dark));
    const blueFinish = shared(accent);
    const button = new Mesh(shared(key), blueFinish);
    group.add(base, button);
    let custom: MeshStandardMaterial | undefined;
    return () => {
      const { color, label, labelColor } = this.props;
      button.material = color === undefined ? blueFinish : (custom ??= own(plastic(color)));
      if (color !== undefined) button.material.color.set(color);
      button.position.z = 0.074 - 0.103 * this.state.pressure;
      if (label) {
        const face = this.child(Label3D, 'face', {
          text: label,
          height: Math.min(0.21, 0.78 / Array.from(label).length),
          weight: 750,
          color: labelColor ?? '#ffffff',
        });
        face.group.position.z = button.position.z + 0.167;
      }
    };
  }
}

type Control = Knob3D | Button3D | Switch3D | Slider3D | Pad3D | Segmented3D;
interface Gesture {
  control: Control;
  pointer: number;
  move?: (event: PointerEvent) => void;
  segment?: { index: number; label: string };
}

function snap(value: number, step?: number) {
  if (value <= 0 || value >= 1 || !step || !Number.isFinite(step) || step <= 0 || step > 1) return value;
  const multiple = Math.round(value / step);
  if (!Number.isFinite(multiple)) return value;
  const snapped = unit(Number((multiple * step).toPrecision(14)));
  return 1 - value < Math.abs(value - snapped) ? 1 : snapped;
}

function segmentAt(control: Segmented3D, x: number) {
  const count = control.props.options.length;
  return Math.min(count - 1, Math.floor(unit(x / segmentWidth + 0.5) * count));
}

/** Bind once per canvas with own(bindControls(stage, canvas)). Use touch-action:
 * none on drag surfaces. Pointer positions are CSS pixels, independent of DPR. */
export function bindControls(stage: ThreeStage, canvas: HTMLCanvasElement) {
  const point = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = ((e.clientX - r.left) * stage.config.width) / r.width;
    const y = ((e.clientY - r.top) * stage.config.height) / r.height;
    return { x, y };
  };
  const hit = (e: PointerEvent) => {
    const p = point(e);
    if (p) return stage.pickObject(p.x, p.y);
  };
  let active: Gesture | undefined;
  function down(e: PointerEvent) {
    if (active || e.button !== 0 || !e.isPrimary) return;
    // Commit a previous discrete input before reading controlled props. A
    // second tap can arrive before the frame requested by the first tap.
    stage.view.frames.flush();
    const pick = hit(e);
    const control = pick?.component;
    if (
      !pick ||
      !(
        control instanceof Knob3D ||
        control instanceof Switch3D ||
        control instanceof Button3D ||
        control instanceof Slider3D ||
        control instanceof Pad3D ||
        control instanceof Segmented3D
      )
    )
      return;
    if (control instanceof Segmented3D && !control.props.options.length) return;
    canvas.setPointerCapture(e.pointerId);
    active = { control, pointer: e.pointerId };
    if (control instanceof Button3D) control.press(true);
    else if (control instanceof Knob3D) {
      const value = unit(control.props.value);
      active.move = (next) => {
        control.props.onChange?.(unit(value + (next.clientX - e.clientX + e.clientY - next.clientY) / 160));
      };
    } else if (control instanceof Segmented3D) {
      const index = segmentAt(control, control.group.worldToLocal(pick.hit.point.clone()).x);
      active.segment = { index, label: control.props.options[index] };
    } else if (control instanceof Slider3D || control instanceof Pad3D) {
      const start = control.group.worldToLocal(pick.hit.point.clone());
      const slider = control instanceof Slider3D;
      const reach = slider ? sliderReach : padReach;
      // Grabbing a handle off-center must not make it jump. A press on
      // the rail or bed, by contrast, seeks to the absolute pointer value.
      const grabbed = isGrip(pick.mesh);
      let lastX = unit(slider ? control.props.value : control.props.value.x);
      let lastY = slider ? 0 : unit(control.props.value.y);
      const dx = grabbed ? start.x - (lastX * 2 - 1) * reach : 0;
      const dy = grabbed ? start.y - (lastY * 2 - 1) * reach : 0;
      const seek = (x: number, y: number) => {
        const u = unit((x - dx) / (2 * reach) + 0.5);
        if (control instanceof Slider3D) {
          const value = snap(u, control.props.step);
          if (Math.abs(value - lastX) < 1e-9) return;
          lastX = value;
          control.props.onChange?.(value);
        } else {
          const v = unit((y - dy) / (2 * reach) + 0.5);
          if (Math.abs(u - lastX) < 1e-9 && Math.abs(v - lastY) < 1e-9) return;
          lastX = u;
          lastY = v;
          control.props.onChange?.({ x: u, y: v });
        }
      };
      active.move = (event) => {
        const p = point(event);
        if (!p) return;
        const local = stage.controlPoint(p.x, p.y, control.group, start.z);
        if (local) seek(local.x, local.y);
      };
      if (!grabbed) seek(start.x, start.y);
    }
  }
  function move(e: PointerEvent) {
    if (active?.pointer !== e.pointerId || active.control.disposed) return;
    active.move?.(e);
  }
  function reset() {
    if (!active) return;
    const { control, pointer } = active;
    active = undefined;
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    if (control instanceof Button3D) control.press(false);
  }
  function end(e: PointerEvent) {
    if (active?.pointer !== e.pointerId) return;
    const { control, move, segment } = active;
    if (e.type === 'pointerup' && !move) stage.view.frames.flush();
    reset();
    if (e.type !== 'pointerup' || control.disposed || move) return;
    const pick = hit(e);
    if (!pick || pick.component !== control) return;
    if (control instanceof Switch3D) control.props.onChange?.(!control.props.checked);
    else if (control instanceof Button3D) control.props.onPress?.();
    else if (control instanceof Segmented3D && segment) {
      const index = segmentAt(control, control.group.worldToLocal(pick.hit.point.clone()).x);
      if (
        index === segment.index &&
        control.props.options[index] === segment.label &&
        index !== control.props.value
      )
        control.props.onChange?.(index);
    }
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  canvas.addEventListener('pointerdown', down, options);
  canvas.addEventListener('pointermove', move, options);
  canvas.addEventListener('pointerup', end, options);
  canvas.addEventListener('pointercancel', end, options);
  canvas.addEventListener('lostpointercapture', end, options);
  return {
    dispose() {
      events.abort();
      reset();
    },
  };
}
