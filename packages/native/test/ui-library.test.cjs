const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, fixture } = require('./browser.cjs');
let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

async function open(t, code, ratio = 1) {
  const f = await fixture(
    browser,
    `
    import * as UI from 'motmot-ui';
    import * as Layers from 'motmot-ui/layers';
    const app=M.createApp(canvas,{width:400,height:320,pixelRatio:${ratio}});
    Object.assign(window,{app,events:[]});
    ${code}
  `,
    false,
    ratio
  );
  t.after(f.close);
  return f.page;
}

for (const ratio of [1, 1.5, 2]) {
  test('default control pixels match the standalone layers at DPR ' + ratio, async (t) => {
    const page = await open(
      t,
      `
      const change=()=>{};
      const sample=legacy=><M.Column alignItems="start">
        {legacy ? <M.Control component={Layers.Button} props={{text:'Save 保存',action:change}} width={140} height={40}/>
          : <UI.Button width={140} height={40} onClick={change}>Save 保存</UI.Button>}
        {legacy ? <M.Control component={Layers.Input} props={{value:'输入 abc',onChange:change}} width={180} height={40}/>
          : <UI.Input value="输入 abc" onChange={change}/>}
        {legacy ? <M.Control component={Layers.Textarea} props={{value:'Line 1\\nLine 2',onChange:change}} width={180} height={82}/>
          : <UI.Textarea value={'Line 1\\nLine 2'} onChange={change}/>}
        {legacy ? <M.Control component={Layers.Switch} props={{value:true,onChange:change}} width={46} height={28}/>
          : <UI.Switch value={true} onChange={change}/>}
      </M.Column>;
      window.capture=legacy=>{app.render(sample(legacy));return canvas.toDataURL()};
    `,
      ratio
    );
    assert.equal(await page.evaluate(() => capture(true) === capture(false)), true);
  });

  test('button padding affects content, intrinsic size and hit box at DPR ' + ratio, async (t) => {
    const page = await open(
      t,
      `
      const render=(cls,width)=>app.render(<M.Column alignItems="start">
        <UI.Button key="save" className={cls} width={width} testId="btn" motion={false} onClick={()=>events.push(cls)}>Save</UI.Button>
      </M.Column>);
      window.inspect=(cls,width)=>{
        render(cls,width);
        const box=app.find('btn').measure();
        const pr=${ratio}, ctx=canvas.getContext('2d');
        const w=Math.round(box.width*pr), h=Math.round(box.height*pr);
        const data=ctx.getImageData(0,0,w,h).data;
        let start=w;
        for(let i=0;i<data.length;i+=4) if(data[i]>180 && data[i+3]>100) start=Math.min(start,(i/4)%w);
        return [box.width,box.height,start/pr];
      };
    `,
      ratio
    );
    const [base, padded, left, right] = await page.evaluate(() => [
      inspect(''),
      inspect('p-4'),
      inspect('pl-8', 140),
      inspect('pr-8', 140),
    ]);
    assert.deepEqual(padded.slice(0, 2), [base[0], 48]);
    assert.equal(base[1], 40);
    assert.ok(Math.abs(left[2] - right[2] - 16) < 1, JSON.stringify({ left, right }));
    await page.mouse.click(132, 20);
    assert.deepEqual(await page.evaluate(() => events), ['pr-8']);
  });
}

test('a keyed public component survives reorder, failed draft, offscreen changes and removal', async (t) => {
  const page = await open(
    t,
    `
    const count=M.signal(0);
    const mount=h=>{events.push('mount');return ()=>events.push('cleanup')};
    const Settings=M.component(()=>({id})=><UI.Button testId={id} height={40}
      onMount={id==='a'?mount:undefined} onClick={()=>events.push(id+count.value)}>{id}{count.value}</UI.Button>);
    const render=ids=>app.render(<M.ScrollView testId="list" height={80}>{ids.map(id=><Settings key={id} id={id}/>)}</M.ScrollView>);
    Object.assign(window,{count,render});render(['a','b','c','d']);
  `
  );
  const result = await page.evaluate(async () => {
    const first = app.find('a');
    render(['b', 'c', 'd', 'a']);
    count.value = 3;
    await app.flush();
    let error;
    try {
      render(['a', 'a']);
    } catch (e) {
      error = e.message;
    }
    const stable = first === app.find('a');
    first.scrollIntoView();
    const snap = app.snapshot();
    const item = snap.items.find((i) => i.name === 'a3');
    app.perform({ id: item.id, version: snap.version, action: 'press' });
    count.value = 4;
    render(['c', 'b']);
    await app.flush();
    const stale = app.perform({ id: item.id, version: snap.version, action: 'press' });
    app.unmount();
    return { stable, error, removed: !first.mounted, events, stale: stale.ok };
  });
  assert.equal(result.stable, true);
  assert.match(result.error, /Duplicate sibling key/);
  assert.deepEqual(result.events, ['mount', 'a3', 'cleanup']);
  assert.ok(result.removed && !result.stale);
});

test('input updates keep the same IME and selection; disposal removes the editor', async (t) => {
  const page = await open(
    t,
    `
    const change=v=>events.push(v);
    const draw=reverse=>app.render(<M.Column>{(reverse?['b','a']:['a','b']).map(id=>
      <UI.Input key={id} testId={id} value="abcde" onChange={change} className={reverse?'pl-8':'pr-8'}/>)}</M.Column>);
    window.draw=draw;draw(false);
  `
  );
  const result = await page.evaluate(() => {
    app.find('a').select(1, 3);
    const editor = document.activeElement;
    editor.dispatchEvent(new CompositionEvent('compositionstart'));
    editor.value = '拼音';
    draw(true);
    const state = [editor === document.activeElement, editor.value, app.find('a').measure().y];
    app.unmount();
    editor.dispatchEvent(new InputEvent('input'));
    return [...state, editor.isConnected, events];
  });
  assert.deepEqual(result, [true, '拼音', 40, false, []]);
});

test('the UI kit consumes resolved pointer colors and typography without a layout on hover', async (t) => {
  const p = await open(
    t,
    `
    const draw=disabled=>app.render(<M.Column>
      <UI.Button motion={false} disabled={disabled} onClick={()=>events.push('press')}
        className="w-40 h-12 bg-blue-600 hover:bg-red-600 active:bg-green-600 disabled:bg-gray-300">Save</UI.Button>
      <UI.Typography testId="title" width={100} lineHeight={24} text={'one\\ntwo'}/>
    </M.Column>);
    draw(false);
    Object.assign(window,{draw,read:()=>[...canvas.getContext('2d').getImageData(26,24,1,1).data,app.stats().layouts]});
  `
  );
  assert.equal(await p.evaluate(() => app.find('title').measure().height), 48);
  assert.deepEqual(await p.evaluate(() => read()), [37, 99, 235, 255, 1]);
  await p.mouse.move(26, 24);
  assert.deepEqual(await p.evaluate(() => read()), [220, 38, 38, 255, 1]);
  await p.mouse.down();
  assert.deepEqual(await p.evaluate(() => read()), [22, 163, 74, 255, 1]);
  await p.mouse.up();
  await p.evaluate(() => draw(true));
  await p.mouse.click(26, 24);
  assert.deepEqual(await p.evaluate(() => events), ['press']);
  assert.equal(await p.evaluate(() => app.snapshot().items.find((i) => i.name === 'Save').disabled), true);
});

test('layer signals repaint on flush and keyed moves preserve setup, cleanup and the last good draft', async (t) => {
  const page = await open(
    t,
    `
    const cells = new Map();
    const Chip = M.component('layer', ({node,signal,computed,props,onMount,onCleanup})=>{
      const n = signal(1);
      const twice = computed(()=>n.value*2);
      if(node instanceof Element) throw Error('legacy layer');
      onMount(()=>{
        const id=props.id;
        events.push('mount '+id);
        cells.set(id,n);
        return ()=>events.push('release '+id);
      });
      onCleanup(()=>events.push('cleanup '+props.id));
      return b=>b.rect([0,0,20,20],{fillStyle:twice.value===4?'#ff0000':'#0000ff'});
    },{width:20,height:20});
    const render=ids=>app.render(<M.Row>{ids.map(id=><Chip id={id} key={id} testId={id}/>)}</M.Row>);
    render(['a','b']);
    Object.assign(window,{render,cells});
  `
  );
  const result = await page.evaluate(async () => {
    const sample = () => [5, 25].map((x) => canvas.getContext('2d').getImageData(x, 5, 1, 1).data[0]);
    const old = cells.get('a'),
      start = sample(),
      layouts = app.stats().layouts;
    old.value = 2;
    await app.flush();
    const next = sample(),
      diff = app.stats().layouts - layouts;
    render(['b', 'a']);
    let error;
    try {
      render(['b', 'b']);
    } catch (e) {
      error = e.message;
    }
    const moved = sample();
    render(['b']);
    old.value = 10;
    render(['a', 'b']);
    await app.flush();
    const fresh = sample();
    app.unmount();
    app.unmount();
    return { start, next, moved, fresh, diff, events, error };
  });
  assert.deepEqual(result.start, [0, 0]);
  assert.deepEqual(result.next, [255, 0]);
  assert.deepEqual(result.moved, [0, 255]);
  assert.deepEqual(result.fresh, [0, 0]);
  assert.equal(result.diff, 0);
  assert.match(result.error, /Duplicate sibling key/);
  assert.deepEqual(result.events.slice(0, 5), ['mount a', 'mount b', 'release a', 'cleanup a', 'mount a']);
  assert.equal(result.events.length, 9);
});

test('layer setup failures, interrupted mount and cleanup errors release all resources exactly once', async (t) => {
  const page = await open(
    t,
    `
    window.run = phase=>{
      const log=[];
      const Item=M.component('layer',({onMount,onCleanup,signal})=>{
        const n=signal(0);
        onCleanup(()=>log.push('last'));
        onCleanup(()=>{log.push('cleanup');if(phase==='cleanup')throw Error('cleanup')});
        if(phase==='setup')throw Error('setup');
        onMount(()=>{log.push('mount');return ()=>log.push('release')});
        onMount(()=>{if(phase==='mount')throw Error('mount')});
        return ()=>{if(phase==='paint')n.value++};
      });
      const node=new Item.surface({width:10,height:10});
      let message;
      try { node.init({});node.destroy() } catch(e){ message=e.message }
      node.destroy();node.destroy();
      return {message,log};
    };
  `
  );
  for (const phase of ['setup', 'mount', 'paint', 'cleanup']) {
    const { message, log } = await page.evaluate((phase) => run(phase), phase);
    assert.match(message, phase === 'paint' ? /Cannot write state/ : new RegExp(phase));
    assert.deepEqual(
      log,
      phase === 'setup' ? ['cleanup', 'last'] : ['mount', 'release', 'cleanup', 'last']
    );
  }
});

test('disabling a focused layer tears down the IME and ignores late composition events', async (t) => {
  const page = await open(
    t,
    `
    const render=disabled=>app.render(<UI.Input value="原文" onChange={v=>events.push(v)} testId="field" disabled={disabled}/>);
    render(false);
    window.render=render;
  `
  );
  const data = await page.evaluate(async () => {
    const field = app.find('field');
    field.focus();
    const editor = document.activeElement;
    editor.dispatchEvent(new CompositionEvent('compositionstart'));
    render(true);
    editor.dispatchEvent(new CompositionEvent('compositionend', { data: '过期' }));
    await app.flush();
    const disabled = !editor.isConnected && !field.focus();
    render(false);
    const active = field.focus() && document.activeElement !== editor;
    app.unmount();
    return { events, disabled, active };
  });
  assert.deepEqual(data, { events: [], disabled: true, active: true });
});

test('flush waits for explicit layer invalidation and ignores stale callbacks after removal', async (t) => {
  const page = await open(
    t,
    `
    const Swatch = M.component('layer', ({invalidate, props, onMount}) => {
      let active = false;
      onMount(() => { window.toggle = () => { active = !active; void invalidate() } });
      return b => {
        events.push(props.color);
        b.rect([0,0,32,32], {fillStyle: active ? props.color : '#000'});
      };
    }, {width:32, height:32});
    window.render = color => app.render(color ? <Swatch color={color}/> : null);
    render('#ff0000');
  `
  );
  const result = await page.evaluate(async () => {
    const pixel = () => [...canvas.getContext('2d').getImageData(5, 5, 1, 1).data];
    const stale = toggle;
    toggle();
    await app.flush();
    const active = pixel();
    render('#00ff00');
    const changed = pixel();
    render(null);
    render('#0000ff');
    const count = events.length;
    stale();
    await app.flush();
    return { active, changed, fresh: pixel(), extra: events.length - count };
  });
  assert.deepEqual(result, {
    active: [255, 0, 0, 255],
    changed: [0, 255, 0, 255],
    fresh: [0, 0, 0, 255],
    extra: 0,
  });
});
