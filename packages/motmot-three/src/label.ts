import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { ThreeComponent, type ObjectContext } from './components';

export interface Label3DProps {
  /** A single line of text. Empty text hides the label. */
  text: string;
  /** Font size in world units. Defaults to 0.2. */
  height?: number;
  /** Opaque CSS color understood by Three.js. */
  color?: string;
  /** CSS font weight. Defaults to 600. */
  weight?: number;
  /** Pixels per em, from 8 to 512. Defaults to 96. */
  resolution?: number;
}

const plane = () => new PlaneGeometry();
const family = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const bounded = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;

/** Centered on the local XY plane, facing +Z. Labels never intercept a pick. */
export class Label3D extends ThreeComponent<Label3DProps> {
  render({ group, own, shared }: ObjectContext) {
    const canvas =
      typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) throw Error('Label3D requires a Canvas 2D context');
    const material = own(
      new MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const mesh = new Mesh(shared(plane), material);
    mesh.raycast = () => {};
    group.add(mesh);
    own({
      dispose() {
        material.alphaMap?.dispose();
        material.alphaMap = null;
        canvas.width = canvas.height = 1;
      },
    });

    let lastText = '',
      lastFont = '';
    let widthEm = 0,
      heightEm = 0;
    return () => {
      const { text, height = 0.2, color = '#172235', weight = 600, resolution = 96 } = this.props;
      mesh.visible = text.length > 0 && Number.isFinite(height) && height > 0;
      if (!mesh.visible) return;
      const size = bounded(resolution, 8, 512, 96);
      const font = `${bounded(weight, 1, 1000, 600)} ${size}px ${family}`;
      if (text !== lastText || font !== lastFont) {
        ctx.font = font;
        ctx.textAlign = 'left';
        const metrics = ctx.measureText(text);
        const {
          actualBoundingBoxLeft: left,
          actualBoundingBoxRight: right,
          actualBoundingBoxAscent: ascent,
          actualBoundingBoxDescent: descent,
        } = metrics;
        const pad = Math.max(2, Math.ceil(size * 0.08));
        const width = Math.ceil(Math.max(metrics.width, left + right)) + 2 * pad;
        const rows = Math.ceil(Math.max(size, ascent + descent)) + 2 * pad;
        widthEm = width / size;
        heightEm = rows / size;
        // Bound the backing store for long strings without altering world-space proportions.
        const ratio = Math.min(1, 2048 / Math.max(width, rows));
        const w = Math.ceil(width * ratio),
          h = Math.ceil(rows * ratio);
        if (!material.alphaMap || canvas.width !== w || canvas.height !== h) {
          // WebGL texture storage cannot be resized after the first upload.
          material.alphaMap?.dispose();
          canvas.width = w;
          canvas.height = h;
          material.alphaMap = new CanvasTexture(canvas);
          material.alphaMap.anisotropy = 4;
        } else material.alphaMap.needsUpdate = true;
        // A white-on-black coverage mask keeps mipmapped edges free of black
        // fringes and lets tint/scale change without repainting or uploading.
        ctx.setTransform(w / width, 0, 0, h / rows, 0, 0);
        ctx.clearRect(0, 0, width, rows);
        ctx.fillStyle = '#fff';
        ctx.font = font;
        ctx.textAlign = 'left';
        ctx.fillText(text, (width + left - right) / 2, (rows + ascent - descent) / 2);
        lastText = text;
        lastFont = font;
      }
      material.color.setStyle(color);
      mesh.scale.set(widthEm * height, heightEm * height, 1);
    };
  }
}
