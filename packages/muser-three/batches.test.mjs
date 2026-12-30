import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = `
  import { ThreeComponent, ThreeStage } from './src/index.ts';
  import { Muser } from 'muser';
  import { Mesh, MeshBasicMaterial, PlaneGeometry, InstancedMesh } from 'three';

  const red = () => new MeshBasicMaterial({color: 0xff0000});
  const quad = () => new PlaneGeometry(.65,.65);
  class Part extends ThreeComponent {
    state={scale:1};
    renders=0;
    createObject({group,shared}){
      this.mesh=new Mesh(shared(quad),shared(red));
      group.add(this.mesh);
      return ()=>{
        this.renders++;
        this.mesh.scale.setScalar(this.state.scale);
      }
    }
  }

  class Assembly extends ThreeComponent {
    renders=0;
    createObject(){
      return ()=>{
        this.renders++;
        this.child(Part,'part',{});
      }
    }
  }

  class World extends ThreeStage {
    state={count:4, layer:0, height:0};
    renders=0;
    createScene({camera,scene}){
      this.scene=scene;
      camera.position.z=1/Math.tan(camera.fov*Math.PI/360);
      return ()=>{
        this.renders++;
        camera.position.y=this.state.height;
        camera.layers.set(this.state.layer);
        for(let i=0;i<this.state.count;i++){
          const unit=this.child(Assembly,String(i),{});
          unit.group.position.x=i-1.5;
          unit.childMap.part.mesh.layers.set(this.state.layer);
        }
      }
    }
  }

  export function mount(){
    const canvas = document.createElement('canvas');
    const stage = new World({canvas,width:320,height:160,pixelRatio:1});
    const app=new Muser([stage]);
    const frames=[];
    let bytes=0, draws=0, recycled=0;
    const proto=WebGL2RenderingContext.prototype;
    const upload=proto.bufferSubData;
    proto.bufferSubData=function(target,offset,source,start,length){
      if(target===this.ARRAY_BUFFER) bytes+=(length??source.length)*source.BYTES_PER_ELEMENT;
      return upload.apply(this,arguments);
    };
    for(const fn of ['drawArrays','drawElements','drawElementsInstanced','drawArraysInstanced']){
      const original=proto[fn];
      proto[fn]=function(...args){ draws++; return original.apply(this,args); }
    }
    const release=InstancedMesh.prototype.dispose;
    InstancedMesh.prototype.dispose=function(){recycled++;return release.call(this)};
    stage.rendered=stage.updated=()=>{
      const gl=canvas.getContext('webgl2');
      const rgba = new Uint8Array(320*160*4);
      gl.readPixels(0,0,320,160,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      if(draws!==stage.stats.calls || gl.getError()!==gl.NO_ERROR)throw Error('native draw mismatch');
      const bits=[40,120,200,280].map(x=>rgba[(80*320+x)*4]>0?'1':'0').join('');
      frames.push({...stage.stats,bytes,bits,recycled});
      bytes=draws=0;
    };
    app.render();
    return {stage,app,frames,part:(i)=>stage.childMap[i].childMap.part,recycled:()=>recycled,
      resetCounts:()=>{bytes=draws=0}};
  }
`;
let browser, script;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'batches',
  });
  script = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => browser?.close());

async function run(t, fn) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: script });
  return page.evaluate(fn);
}

test('one descendant uploads exactly one matrix without executing its parent or sibling declarations', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, part, frames } = batches.mount();
    await part(2).setState({ scale: 0.5 });
    const renders = [stage.renders, stage.childMap[2].renders, part(2).renders, part(3).renders];
    await stage.setState({ height: 0.1 });
    await Promise.all([part(0).setState({ scale: 0.7 }), part(3).setState({ scale: 0.75 })]);
    app.destroy();
    return { renders, frames };
  });
  assert.deepEqual(result.renders, [1, 1, 2, 1]);
  assert.deepEqual(
    result.frames.map((f) => [f.calls, f.triangles, f.updatedInstances, f.bytes]),
    [
      [1, 8, 4, 0],
      [1, 8, 1, 64],
      [1, 8, 0, 0],
      [1, 8, 2, 128],
    ]
  );
});

test('camera layers, visibility, clipping, eviction and regrowth follow the original objects', async (t) => {
  const frames = await run(t, async () => {
    const { stage, app, part, frames } = batches.mount();
    await stage.setState({ layer: 3 });
    part(0).mesh.layers.disableAll();
    part(1).group.visible = false;
    await stage.invalidate();
    part(3).group.position.x = 20;
    await stage.invalidate();
    part(3).group.position.x = 0;
    part(1).group.visible = true;
    await stage.setState({ count: 0 });
    await stage.setState({ count: 4 });
    stage.batching = false;
    await stage.invalidate();
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => [f.calls, f.bits]),
    [
      [1, '1111'],
      [1, '1111'],
      [1, '1011'],
      [1, '1010'],
      [0, '0000'],
      [1, '1111'],
      [4, '1111'],
    ]
  );
});

test('unsafe draws stay native and a thrown custom callback restores the scene', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, part, frames, resetCounts } = batches.mount();
    const list = stage.scene.children;
    const mesh = part(0).mesh;
    mesh.material.transparent = true;
    await stage.invalidate();
    mesh.material.transparent = false;
    mesh.scale.x = -1;
    await stage.invalidate();
    mesh.scale.x = 1;
    mesh.renderOrder = 1;
    await stage.invalidate();
    mesh.renderOrder = 0;
    const original = mesh.onBeforeRender;
    mesh.onBeforeRender = () => {
      throw Error('native error');
    };
    const error = await stage.invalidate().catch((e) => e.message);
    const stable =
      stage.scene.children === list &&
      list.length === 4 &&
      mesh.parent === part(0).group &&
      stage.scene.matrixWorldAutoUpdate;
    resetCounts();
    mesh.onBeforeRender = original;
    await stage.invalidate();
    app.destroy();
    return { stable, error, frames };
  });
  assert.equal(result.stable, true);
  assert.equal(result.error, 'native error');
  assert.deepEqual(
    result.frames.map((f) => [f.calls, f.instances]),
    [
      [1, 4],
      [4, 0],
      [2, 3],
      [2, 3],
      [1, 4],
    ]
  );
});

test('growing, retiring and destroying batches releases each temporary mesh exactly once', async (t) => {
  const counts = await run(t, async () => {
    const { stage, app, recycled } = batches.mount();
    const sample = [recycled()];
    await stage.setState({ count: 1 });
    sample.push(recycled());
    await stage.setState({ count: 2 });
    await stage.setState({ count: 4 });
    sample.push(recycled());
    app.destroy();
    app.destroy();
    return [...sample, recycled()];
  });
  assert.deepEqual(counts, [0, 1, 2, 3]);
});

test('a failed independent branch does not destroy another branch’s previous component', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, part, frames } = batches.mount();
    const left = part(0);
    const right = part(3);
    const bad = () => {
      throw Error('broken sibling');
    };
    right.updated = bad;
    const failed = await Promise.allSettled([left.setState({ scale: 0.7 }), right.setState({ scale: 0.5 })]);
    right.updated = undefined;
    await right.setState({ scale: 0.5 });
    const output = [
      failed.map((r) => r.status),
      part(0) === left,
      part(3) === right,
      frames.map((f) => f.updatedInstances),
    ];
    app.destroy();
    return output;
  });
  assert.deepEqual(result, [['rejected', 'rejected'], true, true, [4, 2]]);
});

test('recovering WebGL rebinds the batch with the latest independent transform', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, part, frames } = batches.mount();
    const node = part(1);
    await node.setState({ scale: 0.4 });
    const canvas = stage.canvas;
    const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if (!ext) {
      app.destroy();
      return null;
    }
    const restored = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('restore timed out')), 8000);
      canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 50), {
        once: true,
      });
      canvas.addEventListener(
        'webglcontextrestored',
        () => {
          requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve();
          });
        },
        { once: true }
      );
    });
    ext.loseContext();
    await restored;
    const ok = part(1) === node && node.state.scale === 0.4;
    await node.setState({ scale: 0.8 });
    app.destroy();
    return [ok, frames.map((f) => [f.calls, f.bits])];
  });
  if (!result) return t.skip('No WEBGL_lose_context');
  assert.deepEqual(result, [true, Array(4).fill([1, '1111'])]);
});
