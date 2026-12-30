// Retain one Muser panel across camera moves, resizing the presentation and
// moving the display out of the cabinet. Only its own data changes the texture.
import { Muser, pickAt } from 'muser';
import { ThreeStage } from '../src/index.ts';

export function mountDevice(definition, en, ratio, notify) {
  const { width, height, initial, Panel, size, props, build } = definition;
  const target = document.createElement('canvas');
  const frame = document.createElement('canvas');
  const ctx = frame.getContext('2d');
  const dpr = Math.min(3, Math.max(1.5, Math.ceil(ratio * 10) / 10));
  target.width = frame.width = Math.round(width * dpr);
  target.height = frame.height = Math.round(height * dpr);
  const gl = target.getContext('webgl2', { alpha: true, antialias: true });
  const fallback = () => flat(definition, frame, ctx, en, notify);
  if (!gl) return fallback();
  let live = true;
  class Device extends ThreeStage {
    state = { ...initial };
    render(context) {
      const texture = this.panel(Panel, { ...size, key: 'display' }, () => props(this.state, en, change));
      texture.anisotropy = 8;
      const update = build(context, texture, this);
      return () => update(this.state);
    }
    rendered() {
      // Snapshot before WebGL discards the drawing buffer. The site can
      // composite the last complete frame without rerendering this scene.
      ctx.clearRect(0, 0, frame.width, frame.height);
      ctx.drawImage(target, 0, 0, frame.width, frame.height);
    }
    updated() {
      this.rendered();
      if (live) notify();
    }
  }
  const device = new Device({ canvas: target, width, height, pixelRatio: dpr, alpha: true });
  const app = new Muser([device]);
  try {
    app.render();
  } catch (error) {
    live = false;
    app.destroy();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    console.warn('Using the 2D display', error);
    return fallback();
  }
  function change(patch) {
    if (live && !gl.isContextLost()) {
      void device.setState(patch).catch((error) => {
        if (live && !gl.isContextLost()) console.error(error);
      });
    }
  }
  return {
    frame,
    spatial: true,
    panel: device.childMap.display,
    get state() {
      return device.state;
    },
    change,
    accessory: definition.accessory && ((x, y) =>
      definition.accessory(device.pickObject(x * width, y * height)?.component)),
    pick(x, y) {
      return device.pickPanel(x * width, y * height);
    },
    destroy() {
      live = false;
      app.destroy();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      frame.width = target.width = 0;
    },
  };
}

// Preserve the same app, event coordinates and high resolution without WebGL.
function flat({ width, height, initial, Panel, size, props, paintFlat }, frame, ctx, en, notify) {
  const screen = document.createElement('canvas');
  const panel = new Panel({ ...size, canvas: screen });
  const app = new Muser([panel]);
  const state = { ...initial };
  let rect;
  function paint() {
    ctx.setTransform(frame.width / width, 0, 0, frame.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    rect = paintFlat(ctx, screen, state);
    ctx.restore();
    notify();
  }
  panel.rendered = panel.updated = paint;
  function change(patch) {
    const split = state.split;
    Object.assign(state, patch);
    app.render(props(state, en, change));
    if (split !== state.split) paint();
  }
  change({});
  return {
    frame,
    spatial: false,
    panel,
    state,
    change,
    pick(x, y) {
      if (rect)
        return pickAt(
          panel,
          ((x * width - rect.x) * size.width) / rect.w,
          ((y * height - rect.y) * size.height) / rect.h
        );
    },
    destroy() {
      app.destroy();
      frame.width = screen.width = 0;
    },
  };
}
