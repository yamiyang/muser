const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, fixture } = require('./browser.cjs');
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());
async function open(t, src, ratio = 1) {
  const f = await fixture(browser, src, false, ratio);
  t.after(f.close);
  return f.page;
}

for (const dpr of [1, 1.5, 2])
  test('automatic batching matches isolated painter pixels at DPR ' + dpr, async (t) => {
    const page = await open(
      t,
      `
    const {Row,Column,component,signal}=M;
    const copy=document.createElement('canvas');
    document.body.append(copy);
    const create=(c,enabled)=>{
      const app=M.createApp(c,{width:400,height:240,painterBatching:enabled});
      const values=Array.from({length:10},()=>signal(0));
      const counts=values.map(()=>0);
      const bad=[];
      const Tile=component('canvas', ()=>({ctx:c,props:{id},pixelRatio:r,width,height})=>{
        counts[id]++;
        const v=values[id].value;
        c.fillStyle=v%2?'#30c':'#ffcc88';
        c.fillRect(-5,-5,100,25);
        c.beginPath(); c.moveTo(0,0); c.arcTo(40,0,40,40,5); c.lineTo(22,33);
        c.closePath(); c.fillStyle='rgba(102,221,51,.7)'; c.fill();
        if(id%3!==0){c.strokeStyle='#153'; c.lineWidth=1.5; c.stroke();}
        c.font='12px monospace'; c.textAlign='center'; c.textBaseline='middle';
        c.fillStyle=id===9?'invalid-color':'#fff';c.fillText(String(id)+String(v),20,14);
        if(id===1){
          if(c.canvas.getContext('2d')!==c)bad.push('context identity');
          if(c.canvas.width!==40*r || c.getTransform().a!==r || c.getTransform().e!==0)bad.push('dimensions');
          const before=c.getImageData(1,1,1,1).data[3];if(!before)bad.push('readback');
          c.clearRect(0,0,8,8);
        }
        if(id===2){
          c.save();c.translate(5,4);c.rotate(Math.PI/6);c.fillRect(0,0,16,16);c.restore();
        }
        if(id===3&&v>0){
          c.globalCompositeOperation='destination-out'; c.fillRect(-10,1,48,10);
        }
        if(id===4){
          const g=c.createLinearGradient(0,0,40,0);g.addColorStop(0,'red');g.addColorStop(1,'blue');
          c.fillStyle=g; c.fillRect(0,2,40,20);
        }
        if(id===5){
          const path=new Path2D();path.rect(3,3,9,9);c.fill(path);
          c.beginPath(); c.rect(0,0,12,12); c.clip();c.fillRect(-8,-8,20,20);
        }
        if(id===6){
          c.beginPath();c.moveTo(0,4);c.bezierCurveTo(10,2,22,30,25,20);c.quadraticCurveTo(32,8,39,12);c.stroke();
        }
        if(id===7){
          try{c.arcTo(0,0,1,1,-3);bad.push('missing exception')}catch(e){if(e.name!=='IndexSizeError')bad.push('wrong exception')}
        }
        if(id===8){
          c.setTransform(1,0,0,1,0,0);c.putImageData(new ImageData(3,3),1,1);
        }
      });
      const draw=(ids,gap=0)=>app.render(Row({height:36,gap,children:ids.map(id=>Tile({id,key:id,width:40,height:36}))}));
      return {app,counts,c,bad,values,draw};
    }
    Object.assign(window,{a:create(canvas,true),b:create(copy,false)});
  `,
      dpr
    );
    const outcome = await page.evaluate(async () => {
      const fits = [];
      function compare() {
        const bytes = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const x = bytes(a.c),
          y = bytes(b.c);
        let errors = 0,
          max = 0;
        for (let i = 0; i < x.length; i++)
          if (x[i] !== y[i]) {
            errors++;
            max = Math.max(max, Math.abs(x[i] - y[i]));
          }
        fits.push([errors, max]);
      }
      const ids = a.values.map((_, i) => i);
      for (const run of [a, b]) run.draw(ids);
      compare();
      const first = a.app.stats();
      const change = async (...dirty) => {
        for (const run of [a, b]) for (const n of dirty) run.values[n].value++;
        await Promise.all([a.app.flush(), b.app.flush()]);
        compare();
      };
      await change(0);
      const sparse = a.app.stats();
      await change(1, 2, 3, 4, 6, 8);
      await change(...ids);
      // Apply exactly the same reversed order to both apps.
      for (const run of [a, b]) run.draw([...ids].reverse());
      compare();
      for (const run of [a, b]) run.app.resize(400, 240, 2);
      compare();
      for (const run of [a, b]) run.draw(ids.slice(0, 5), 0.25);
      compare();
      for (const run of [a, b]) run.draw([3]);
      await change(3);
      for (const run of [a, b]) run.app.unmount();
      return { fits, bad: [...a.bad, ...b.bad], first, sparse };
    });
    assert.deepEqual(outcome.bad, []);
    assert.ok(outcome.first.batchedPainters >= 3);
    assert.equal(outcome.sparse.draws - outcome.first.draws, 1);
    assert.equal(outcome.sparse.replays - outcome.first.replays, 9);
    assert.equal(outcome.sparse.layouts, outcome.first.layouts);
    assert.deepEqual(
      outcome.fits,
      outcome.fits.map(() => [0, 0])
    );
  });

test('a shared surface preserves keyed state, hit coordinates, rollback, pending deletion and cleanup', async (t) => {
  const p = await open(
    t,
    `
    const {component,Row}=M, starts=[],stops=[],values=new Map(),draws=[],hits=[];
    const app=M.createApp(canvas);
    const tile=component('canvas', ({signal,onCleanup,onMount})=>{
      const n=signal(0);
      let key;
      onMount(()=>{starts.push(key);values.set(key,n)});
      onCleanup(()=>stops.push(key));
      return ({props,ctx})=>{
        key=props.id;
        draws.push([key,n.value]);
        ctx.fillStyle=n.value?'red':'blue';
        ctx.fillRect(0,0,40,40);
      };
    });
    const Item=component(()=>({id})=>tile({id,width:40,height:40,onClick:e=>hits.push([id,e.x,e.y])}));
    const render=ids=>app.render(Row({height:40,children:ids.map(id=>Item({key:id,id}))}));
    render(['a','b','c']);
    Object.assign(window,{app,values,starts,stops,draws,hits,render});
  `,
    2
  );
  await p.mouse.click(54, 18);
  const result = await p.evaluate(async () => {
    const a = values.get('a'),
      b = values.get('b');
    const pixel = (x) =>
      Array.from(
        document
          .querySelector('canvas')
          .getContext('2d')
          .getImageData(x * 2, 8, 1, 1).data
      );
    let failed = false;
    try {
      render(['c', 'b', 'b']);
    } catch {
      failed = true;
    }
    a.value++;
    await app.flush();
    const first = pixel(12);
    render(['b', 'c', 'a']);
    const moved = pixel(98);
    b.value++;
    await Promise.resolve();
    render(['c', 'a']);
    await app.flush();
    const alive = values.get('a') === a;
    a.value++;
    await app.flush();
    render(['a', 'b', 'c']);
    const fresh = values.get('b') !== b;
    const stale = pixel(54);
    app.unmount();
    app.unmount();
    return { hits, first, moved, alive, fresh, stale, starts: starts.sort(), stops: stops.sort(), failed };
  });
  assert.deepEqual(result, {
    hits: [['b', 14, 18]],
    first: [255, 0, 0, 255],
    moved: [255, 0, 0, 255],
    alive: true,
    fresh: true,
    stale: [0, 0, 255, 255],
    starts: ['a', 'b', 'b', 'c'],
    stops: ['a', 'b', 'b', 'c'],
    failed: true,
  });
});

test('a throwing batch releases all scopes and permits a new canvas owner', async (t) => {
  const p = await open(
    t,
    `
    const x=M.signal(0),cleanup=[],errors=[];
    const app=M.createApp(canvas,{onError:e=>errors.push(e.message)});
    const Tile=M.component('canvas', ({onCleanup})=>{
      onCleanup(()=>cleanup.push('released'));
      return ({ctx,props})=>{
        ctx.fillRect(0,0,20,20);
        if(x.value&&props.fail)throw Error('failed draw');
      };
    });
    app.render(M.Row({children:[Tile({fail:false,width:24,height:24}),Tile({fail:true,width:24,height:24})]}));
    Object.assign(window,{x,cleanup,app,errors});
  `
  );
  assert.deepEqual(
    await p.evaluate(async () => {
      x.value++;
      let rejected;
      try {
        await app.flush();
      } catch (err) {
        rejected = err.message;
      }
      const newApp = M.createApp(document.querySelector('canvas'));
      newApp.unmount();
      return { cleanup, errors, rejected };
    }),
    { cleanup: ['released', 'released'], errors: ['failed draw'], rejected: 'failed draw' }
  );
});

test('batched scrolled rows paint the latest hidden state without remounting, including partial clipping', async (t) => {
  const p = await open(
    t,
    `
    const values=Array.from({length:8},()=>M.signal(0));
    const list=M.createApp(canvas,{width:100,height:100});
    const starts=[],ends=[],draws=[];
    const Tile=M.component('canvas', ({onCleanup,onMount})=>{
      let i;
      onMount(()=>starts.push(i));
      onCleanup(()=>ends.push(i));
      return ({ctx,props})=>{
        i=props.id;
        const n=values[i].value;
        draws.push([i,n]);
        ctx.fillStyle=n===2?'blue':'red';
        ctx.fillRect(-10,-10,100,50);
      }
    });
    list.render(M.ScrollView({testId:'list',height:60,children:values.map((_,i)=>Tile({id:i,key:i,width:40,height:20}))}));
    Object.assign(window,{values,list,starts,ends,draws});
  `
  );
  const result = await p.evaluate(async () => {
    const scroll = list.find('list');
    const first = list.stats();
    const pixel = (y) => Array.from(canvas.getContext('2d').getImageData(5, y, 1, 1).data);
    scroll.scrollTo(80);
    const before = draws.length;
    values[0].value++;
    await list.flush();
    values[0].value++;
    await list.flush();
    const hidden = draws.length;
    scroll.scrollTo(5);
    const partial = [pixel(0), pixel(14), pixel(15), pixel(60)];
    scroll.scrollTo(0);
    const visible = pixel(5);
    list.unmount();
    return {
      first,
      before,
      hidden,
      visible,
      partial,
      starts: starts.length,
      ends: ends.length,
      edits: draws.filter((d) => !d[0]),
    };
  });
  assert.equal(result.first.batchedPainters, 3);
  assert.equal(result.hidden, result.before);
  assert.equal(result.starts, 8);
  assert.equal(result.ends, 8);
  assert.deepEqual(result.edits, [
    [0, 0],
    [0, 2],
  ]);
  const blue = [0, 0, 255, 255];
  assert.deepEqual(result.partial, [blue, blue, [255, 0, 0, 255], [0, 0, 0, 0]]);
  assert.deepEqual(result.visible, blue);
});

test('overlapping siblings and document styles retain native compositing and text metrics', async (t) => {
  const p = await open(t, '', 1.5);
  const checks = await p.evaluate(() => {
    const all = [];
    for (const mode of ['overlap', 'root', 'isolated']) {
      const pixels = [];
      for (const painterBatching of [true, false]) {
        const c = document.createElement('canvas');
        document.body.append(c);
        c.style.font = '32px monospace';
        c.style.color = 'gold';
        c.dir = 'rtl';
        const app = M.createApp(c, { width: 100, height: 100, painterBatching });
        const Tile = M.component('canvas', () => ({ ctx }) => {
          ctx.fillStyle = 'currentColor';
          ctx.fillRect(0, 16, 10, 4);
          ctx.fillStyle = 'red';
          ctx.fillRect(0.5, 2, 15, 17);
          ctx.fillStyle = 'invalid-color';
          ctx.font = '1em sans-serif';
          ctx.fillText('123', 0, 10);
        });
        const children = [0, 1].map((i) =>
          Tile({
            key: i,
            width: 32,
            height: 24,
            ...(mode === 'overlap' ? { position: 'absolute', left: i * 10, top: 2 } : {}),
          })
        );
        if (mode === 'root') app.render(...children);
        else app.render(M.Row({ height: 40, children }));
        if (painterBatching) all.push(app.stats().batchedPainters);
        pixels.push(c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
        app.unmount();
        c.remove();
      }
      all.push(pixels[0].every((n, i) => n === pixels[1][i]));
    }
    return all;
  });
  assert.deepEqual(checks, [0, true, 0, true, 2, true]);
});

test('shared label runs isolate invalid assignments, private reads and different paths with the same fill', async (t) => {
  const p = await open(t, '');
  const checks = await p.evaluate(async () => {
    const out = [];
    for (const ratio of [1, 1.5, 2]) {
      const runs = [true, false].map((painterBatching) => {
        const c = document.createElement('canvas');
        document.body.append(c);
        const app = M.createApp(c, { width: 320, height: 32, pixelRatio: ratio, painterBatching });
        const step = M.signal(0);
        const Tile = M.component('canvas', () => ({ ctx, props: { id } }) => {
          const n = id === 2 ? step.value : 0;
          ctx.fillStyle = '#264';
          ctx.beginPath();
          ctx.rect(0, 0, id === 3 ? 10 : 32 - n * 2, 24);
          ctx.fill();
          if (id === 4) ctx.getTransform();
          if (id === 5) {
            ctx.fillText('default', 2, 19);
            return;
          }
          ctx.font = id === 6 ? 'invalid-font' : 'bold 14px monospace';
          ctx.fillStyle = id === 7 ? 'invalid-color' : n ? '#529afa' : '#fff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (id === 7) ctx.fillText('outside', 30, 5);
          ctx.fillText('字' + id, 16, 12);
        });
        app.render(
          M.Row({
            height: 32,
            children: Array.from({ length: 10 }, (_, id) => Tile({ id, key: id, width: 32, height: 24 })),
          })
        );
        return { c, app, step };
      });
      for (let j = 0; j < 3; j++) {
        for (const { app, step } of runs) {
          step.value = j;
          await app.flush();
        }
        const [a, b] = runs.map(({ c }) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
        const { draws, batchedPainters } = runs[0].app.stats();
        out.push(a.every((v, i) => v === b[i]) && draws === 10 + j && batchedPainters >= 9);
      }
      for (const { app, c } of runs) {
        app.unmount();
        c.remove();
      }
    }
    return out;
  });
  assert.deepEqual(checks, Array(9).fill(true));
});
