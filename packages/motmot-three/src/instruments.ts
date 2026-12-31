import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  type ColorRepresentation,
} from 'three';
import { ThreeComponent, type ObjectContext } from './components';
import { accent, cap, dark, motion, plastic, unit, white } from './control-parts';
import { Label3D } from './label';

export interface ControlTheme3D {
  accent?: ColorRepresentation;
  surface?: ColorRepresentation;
  track?: ColorRepresentation;
  ink?: ColorRepresentation;
}

interface FinishProps {
  /** Overrides theme.accent on this control only. */
  color?: ColorRepresentation;
  theme?: ControlTheme3D;
}

// Keep untouched finishes batchable. A custom tint occupies at most one
// additional material per role, even when the user edits colors every frame.
function tint({ own, shared }: ObjectContext, factory: () => MeshStandardMaterial) {
  const standard = shared(factory);
  const glows = standard.emissiveIntensity > 0 && standard.emissive.getHex() !== 0;
  let local: MeshStandardMaterial | undefined;
  return (color?: ColorRepresentation) => {
    if (color === undefined) return standard;
    local ??= own(standard.clone());
    local.color.set(color);
    if (glows) local.emissive.copy(local.color);
    return local;
  };
}

const graphite = () => plastic(0x343e51);
const muted = () => plastic(0x525e71);
const luminous = () =>
  new MeshStandardMaterial({
    color: 0x244bff,
    emissive: 0x244bff,
    emissiveIntensity: 0.9,
    roughness: 0.23,
  });
const collar = () => new CylinderGeometry(0.12, 0.12, 0.044, 48).rotateX(Math.PI / 2);
const lens = () => new CylinderGeometry(0.076, 0.093, 0.063, 48).rotateX(Math.PI / 2);
export interface Indicator3DProps extends FinishProps {
  active: boolean;
}

/** An illuminated status lamp. Diameter 0.24, facing +Z. */
export class Indicator3D extends ThreeComponent<Indicator3DProps> {
  render(ctx: ObjectContext) {
    const surface = tint(ctx, dark);
    const on = tint(ctx, luminous);
    const off = tint(ctx, muted);
    const frame = new Mesh(ctx.shared(collar), surface());
    const light = new Mesh(ctx.shared(lens), off());
    frame.position.z = 0.022;
    light.position.z = 0.071;
    ctx.group.add(frame, light);
    return () => {
      const { active, color, theme } = this.props;
      frame.material = surface(theme?.surface);
      light.material = active ? on(color ?? theme?.accent) : off(theme?.track);
    };
  }
}

const progressBed = () => cap(2.364, 0.144, 0.072, 0.032);
const progressFill = () => cap(2.264, 0.048, 0.024, 0.017);
export interface Progress3DProps extends FinishProps {
  /** Normalized completion, from left to right. */
  value: number;
}

/** A 2.4 × 0.18 read-only meter with a fixed left edge. */
export class Progress3D extends ThreeComponent<Progress3DProps> {
  render(ctx: ObjectContext) {
    const rail = tint(ctx, graphite);
    const active = tint(ctx, accent);
    const base = new Mesh(ctx.shared(progressBed), rail());
    const fill = new Mesh(ctx.shared(progressFill), active());
    base.position.z = 0.018;
    fill.position.z = 0.067;
    ctx.group.add(base, fill);
    return () => {
      const { theme, color, value } = this.props;
      base.material = rail(theme?.track ?? theme?.surface);
      fill.material = active(color ?? theme?.accent);
      const u = unit(value);
      fill.visible = u > 0;
      fill.scale.x = u || 1;
      fill.position.x = (u - 1) * 1.15;
    };
  }
}

const sliderBase = () => cap(2.364, 0.404, 0.202, 0.044);
const sliderRail = () => cap(1.964, 0.036, 0.018, 0.014);
const puck = () => new CylinderGeometry(0.141, 0.158, 0.093, 48).rotateX(Math.PI / 2);
const dot = () => new CylinderGeometry(0.052, 0.052, 0.009, 32).rotateX(Math.PI / 2);
const blade = () => new BoxGeometry(1, 1, 0.006);
const padBase = () => cap(1.764, 1.764, 0.157, 0.036);
const padBed = () => cap(1.622, 1.622, 0.111, 0.013);

// A grazing ray may hit the side of a handle, at the same depth as its
// rail. Identify the moving meshes by identity rather than a Z threshold.
const grips = new WeakSet<Mesh>();
export const isGrip = (mesh: Mesh) => grips.has(mesh);
const handleZ = 0.205;
export const sliderReach = 1;
export const padReach = 0.7;
export interface Slider3DProps extends FinishProps {
  value: number;
  /** Optional spacing in normalized units. Both endpoints remain accessible. */
  step?: number;
  onChange?: (value: number) => void;
}

/** A controlled horizontal fader, 2.4 × 0.44. */
export class Slider3D extends ThreeComponent<Slider3DProps> {
  render(ctx: ObjectContext) {
    const surface = tint(ctx, dark);
    const track = tint(ctx, muted);
    const active = tint(ctx, accent);
    const ink = tint(ctx, white);
    const base = new Mesh(ctx.shared(sliderBase), surface());
    const rail = new Mesh(ctx.shared(sliderRail), track());
    const fill = new Mesh(ctx.shared(sliderRail), active());
    const handle = new Mesh(ctx.shared(puck), ink());
    const pin = new Mesh(ctx.shared(blade), active());
    grips.add(handle).add(pin);
    base.position.z = 0.018;
    rail.position.z = 0.087;
    fill.position.z = 0.105;
    handle.position.z = handleZ - 0.0465;
    pin.position.z = handleZ + 0.004;
    pin.scale.set(0.025, 0.148, 1);
    ctx.group.add(base, rail, fill, handle, pin);
    return () => {
      const { value, color, theme } = this.props;
      const u = unit(value);
      base.material = surface(theme?.surface);
      rail.material = track(theme?.track);
      fill.material = pin.material = active(color ?? theme?.accent);
      handle.material = ink(theme?.ink);
      fill.visible = u > 0;
      fill.scale.x = u || 1;
      fill.position.x = (u - 1) * sliderReach;
      handle.position.x = pin.position.x = (2 * u - 1) * sliderReach;
    };
  }
}

export interface PadValue3D {
  x: number;
  y: number;
}
export interface Pad3DProps extends FinishProps {
  /** Both axes run from 0 to 1. The origin is the lower left. */
  value: PadValue3D;
  onChange?: (value: PadValue3D) => void;
}

/** A 1.8 × 1.8 XY surface with a grid and moving crosshairs. */
export class Pad3D extends ThreeComponent<Pad3DProps> {
  render(ctx: ObjectContext) {
    const surface = tint(ctx, dark);
    const track = tint(ctx, graphite);
    const ink = tint(ctx, white);
    const active = tint(ctx, accent);
    const frame = new Mesh(ctx.shared(padBase), surface());
    const bed = new Mesh(ctx.shared(padBed), track());
    frame.position.z = 0.018;
    bed.position.z = 0.073;
    ctx.group.add(frame, bed);
    const rule = (vertical: boolean, thickness: number, z: number) => {
      const line = new Mesh(ctx.shared(blade), ctx.shared(muted));
      line.scale.set(vertical ? thickness : 1.48, vertical ? 1.48 : thickness, 1);
      line.position.z = z;
      ctx.group.add(line);
      return line;
    };
    for (let i = -2; i <= 2; i++) {
      rule(true, 0.009, 0.109).position.x = (i * padReach) / 2;
      rule(false, 0.009, 0.109).position.y = (i * padReach) / 2;
    }
    const vertical = rule(true, 0.022, 0.117);
    const horizontal = rule(false, 0.022, 0.117);
    const handle = new Mesh(ctx.shared(puck), ink());
    const mark = new Mesh(ctx.shared(dot), active());
    grips.add(handle).add(mark);
    ctx.group.add(handle, mark);
    return () => {
      const { value, color, theme } = this.props;
      frame.material = surface(theme?.surface);
      bed.material = track(theme?.track);
      handle.material = ink(theme?.ink);
      vertical.material = horizontal.material = mark.material = active(color ?? theme?.accent);
      const x = (2 * unit(value.x) - 1) * padReach;
      const y = (2 * unit(value.y) - 1) * padReach;
      vertical.position.x = x;
      horizontal.position.y = y;
      handle.position.set(x, y, handleZ - 0.0465);
      mark.position.set(x, y, handleZ + 0.005);
    };
  }
}

const strip = () => cap(2.364, 0.524, 0.175, 0.05);
const selector = () => cap(0.714, 0.388, 0.114, 0.036);
export const segmentWidth = 2.3;
export const segmentZ = 0.153;
export interface Segmented3DProps extends FinishProps {
  /** Replace this array when labels or order change. Empty means no selection. */
  options: readonly string[];
  /** Zero-based selected index. */
  value: number;
  onChange?: (index: number) => void;
}

function selected({ options, value }: Segmented3DProps) {
  return Math.max(0, Math.min(options.length - 1, Number.isFinite(value) ? Math.round(value) : 0));
}
function position(index: number, count: number) {
  return count ? ((index + 0.5) / count - 0.5) * segmentWidth : 0;
}

/** A 2.4 × 0.56 controlled selection strip. */
export class Segmented3D extends ThreeComponent<Segmented3DProps> {
  state = { travel: 0 };
  created() {
    this.state.travel = position(selected(this.props), this.props.options.length);
  }
  render(ctx: ObjectContext) {
    const surface = tint(ctx, dark);
    const active = tint(ctx, accent);
    const base = new Mesh(ctx.shared(strip), surface());
    const thumb = new Mesh(ctx.shared(selector), active());
    base.position.z = 0.018;
    thumb.position.z = 0.094;
    ctx.group.add(base, thumb);
    const text = new Color();
    let target = this.state.travel;
    let count = this.props.options.length;
    let stop: (() => void) | undefined;
    return () => {
      const { options, color, theme } = this.props;
      const n = options.length;
      const next = position(selected(this.props), n);
      if (next !== target || count !== n) {
        stop?.();
        if (n === count && motion()) stop = this.smoothState({ travel: next }, 155);
        else this.state.travel = next;
        target = next;
        count = n;
      }
      base.material = surface(theme?.surface ?? theme?.track);
      thumb.material = active(color ?? theme?.accent);
      thumb.visible = n > 0;
      if (!n) return;
      const width = segmentWidth / n;
      thumb.position.x = this.state.travel;
      thumb.scale.x = (width * 0.94) / 0.75;
      const normal = text.set(theme?.ink ?? 0xe7ebf2).getStyle();
      const { r, g, b } = thumb.material.color;
      const contrast = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.38 ? '#111827' : '#ffffff';
      for (let i = 0; i < n; i++) {
        const label = options[i];
        const x = position(i, n);
        const child = this.child(Label3D, String(i), {
          text: label,
          height: Math.min(0.192, (width * 0.78) / Math.max(1, Array.from(label).length)),
          color: Math.abs(thumb.position.x - x) < width / 2 ? contrast : normal,
          weight: 650,
        });
        child.group.position.set(x, 0, segmentZ);
      }
    };
  }
}
