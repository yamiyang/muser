import { Element, Muser, type Brush } from 'muser';
import { Sculpture } from './art';
import { Entrance } from './entrance';
import { ParticleField } from './particles';
import type { EffectFrame, Setup } from './remote';

class Effect extends Element<EffectFrame> {
  entrance?: Entrance;
  field?: ParticleField;

  render() {
    return ({ ctx }: Brush) => {
      const props = this.props;
      ctx.scale(this.PR, this.PR);
      if (props.kind === 'entrance') this.entrance!.paint(ctx, props.bg, props.time);
      else {
        ctx.fillStyle = props.bg;
        ctx.fillRect(0, 0, this.config.width, this.config.height);
        this.field!.paint(ctx, props.time, props.x, props.y, props.pressed, props.reduced, props.release);
      }
    };
  }
}

const config = { canvas: 'layer', width: 1, height: 1, alpha: true, cache: false };
const layer = self.name === 'muser-sculpture' ? new Sculpture(config) : new Effect(config);
// WorkerBridge attaches the named surface and renders synchronously before the frame is handed back.
new Muser([layer]);
self.addEventListener('message', ({ data }: MessageEvent) => {
  if (data.event === 'setup') {
    const { width, height, pr, pixels, dark, bar } = data.data as Setup;
    layer.config.pixelRatio = pr;
    layer.resize(width, height);
    if (layer instanceof Effect) {
      if (bar !== undefined) layer.entrance = new Entrance(pixels, width, height, bar);
      else layer.field = new ParticleField(pixels!, width, height, !!dark);
    }
  } else if (data.event === 'render') {
    const bitmap = (layer.canvas as OffscreenCanvas).transferToImageBitmap();
    const count = layer instanceof Effect ? layer.field?.count ?? 0 : 0;
    self.postMessage({ event: 'frame', data: { bitmap, count } }, { transfer: [bitmap] });
  }
});
