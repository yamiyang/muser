const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture, chromium } = require('./browser.cjs');
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
});

async function open(t, code, dpr = 1) {
  const f = await fixture(
    browser,
    `
   const {component,Column,Row,Text,Button,Paint,ScrollView}=M;
   const app=M.createApp(canvas,{onError:e=>window.errors.push(e.message)});
   const pixel=(x,y)=>Array.from(canvas.getContext('2d').getImageData(x*devicePixelRatio,y*devicePixelRatio,1,1).data);
   Object.assign(window,{app,pixel,errors:[],events:[]});
   ${code}
  `,
    false,
    dpr
  );
  t.after(f.close);
  return f.page;
}
test('mixed TS and JSX: 100 signal writes repaint one painter, with zero component renders or layouts', async (t) => {
  const page = await open(
    t,
    `
   const Meter=component('canvas', ({signal,onMount,computed})=>{
     const pos=signal(0);
     const x=computed(()=>pos.value*2);
     onMount(()=>{window.pos=pos;events.push('mounted');return ()=>events.push('unmounted');});
     return ({ctx,props,width,height,pixelRatio})=>{
       events.push([props.id,width,height,pixelRatio]);
       ctx.fillStyle=props.color;
       ctx.fillRect(props.id===1?x.value:0,0,10,height);
       ctx.translate(500,0);
     };
   });
   const Group=component(()=>()=>M.column({style:{flex:1}},
     <Meter id={1} color="red" height={40}/>,
     Meter({id:2,height:40,color:'blue'}),
     <Paint height={20} render={({ctx})=>{ctx.fillStyle='lime';ctx.fillRect(0,0,30,20)}}/>,
     component({height:20,render:({ctx})=>{ctx.fillStyle='blue';ctx.fillRect(0,0,30,20);}})));
   const App=component(()=>()=> <Column flex={1}>{Group()}</Column>);
   app.render(App());
 `,
    2
  );
  const result = await page.evaluate(async () => {
    const a = app.stats(),
      initial = pixel(3, 5);
    for (let i = 1; i <= 100; i++) pos.value = i;
    await app.flush();
    const b = app.stats();
    return {
      a,
      b,
      initial,
      after: pixel(3, 5),
      newPixel: pixel(202, 5),
      peer: pixel(2, 50),
      third: pixel(2, 90),
      fourth: pixel(2, 110),
      events,
    };
  });
  assert.deepEqual(result.initial, [255, 0, 0, 255]);
  assert.equal(result.after[3], 0);
  assert.deepEqual(result.newPixel, [255, 0, 0, 255]);
  assert.deepEqual(result.peer, [0, 0, 255, 255]);
  assert.deepEqual(result.third, [0, 255, 0, 255]);
  assert.deepEqual(result.fourth, result.peer);
  assert.equal(result.b.layouts, result.a.layouts);
  assert.equal(result.b.renders, result.a.renders);
  assert.equal(result.b.draws - result.a.draws, 1);
  assert.equal(result.events.filter((e) => e[0] === 2).length, 1);
  assert.deepEqual(result.events[0], [1, 400, 40, 2]);
});
test('keyed setup, state and dynamic subscriptions follow a reorder and clean up exactly once', async (t) => {
  const page = await open(
    t,
    `
   const models=new Map();
   const Item=component(({signal,computed,onMount,onCleanup})=>{
     const n=signal(0),other=signal(5),alt=signal(false);
     const value=computed(()=>alt.value?other.value:n.value);
     onCleanup(()=>events.push('clean'));
     onMount(()=>()=>events.push('stop '+value.value));
     return ({id})=>{
       models.set(id,{n,other,alt});
       return <Text testId={id} height={24}>{id} {value.value}</Text>
     };
   });
   window.draw=ids=>app.render(<Column>{ids.map(id=><Item key={id} id={id}/>)}</Column>);
   Object.assign(window,{models});
   draw(['a','b']);
 `
  );
  const result = await page.evaluate(async () => {
    const a = models.get('a'),
      b = models.get('b'),
      h = app.find('a');
    a.n.value = 3;
    await app.flush();
    draw(['b', 'a']);
    const stable = app.find('a') === h && models.get('b').n === b.n && models.get('a').n === a.n;
    const y = h.measure().y;
    a.alt.value = true;
    await app.flush();
    const count = app.stats().renders;
    a.n.value = 50;
    await app.flush();
    const obsolete = app.stats().renders - count;
    a.other.value = 7;
    await app.flush();
    const current = app.stats().renders - count;
    draw(['b']);
    a.other.value = 77;
    draw(['a', 'b']);
    const newKey = models.get('a').n.value;
    const clean = events.slice();
    app.unmount();
    app.unmount();
    return { stable, obsolete, current, y, clean, events, newKey, stale: a.other.value, dead: h.mounted };
  });
  assert.deepEqual(result, {
    stable: true,
    obsolete: 0,
    current: 1,
    y: 24,
    clean: ['stop 7', 'clean'],
    events: ['stop 7', 'clean', 'stop 0', 'clean', 'stop 0', 'clean'],
    newKey: 0,
    stale: 7,
    dead: false,
  });
});
test('keyed painter state stays live offscreen, new props reach the next draw, and deletion cancels a pending frame', async (t) => {
  const page = await open(
    t,
    `
  const Meter=component('canvas', ({signal,onMount})=>{
    const x=signal(0);
    onMount(()=>{events.push('start');window.x=x;return ()=>events.push('stop')});
    return ({ctx,props})=>{events.push('draw '+x.value);ctx.fillStyle=props.ink;ctx.fillRect(x.value,0,12,20);};
  });
  window.draw=(ink)=>app.render(<ScrollView testId="list" height={40}><Meter key="p" height={40} ink={ink}/><Text height={80}>End</Text></ScrollView>);
  draw('red');
 `
  );
  const result = await page.evaluate(async () => {
    app.find('list').scrollToEnd();
    x.value = 10;
    await app.flush();
    draw('blue');
    x.value = 20;
    await app.flush();
    const hidden = events.slice();
    app.find('list').scrollTo(0);
    const back = pixel(25, 5);
    x.value = 30;
    await Promise.resolve();
    app.render();
    await app.flush();
    return { hidden, back, events };
  });
  assert.deepEqual(result.hidden, ['draw 0', 'start']);
  assert.deepEqual(result.back, [0, 0, 255, 255]);
  assert.deepEqual(result.events, ['draw 0', 'start', 'draw 20', 'stop']);
});
test('failed declaration rolls back setup and reads; cleanup exceptions do not skip siblings', async (t) => {
  const page = await open(
    t,
    `
   const Crash=component(({onMount,onCleanup})=>{
     onMount(()=>events.push('bad mount'));
     onCleanup(()=>events.push('rollback'));
     return ()=> <Column><Text key="a">dup</Text><Text key="a">dup</Text></Column>;
   });
   const Model=component(({signal,onMount,onCleanup})=>{
     const fail=signal(false),value=signal('ok');
     onMount(()=>{Object.assign(window,{fail,value});return ()=>{throw Error('bad cleanup')}})
     onCleanup(()=>events.push('final'));
     return ()=>fail.value?<Crash/>:<Text testId={value.value}>{value.value}</Text>;
   });
   app.render(<Model/>);
 `
  );
  const result = await page.evaluate(async () => {
    const old = app.find('ok');
    fail.value = true;
    await app.flush();
    const retained = app.find('ok') === old && old.mounted;
    value.value = 'changed';
    await app.flush();
    fail.value = false;
    await app.flush();
    const restored = !!app.find('changed');
    app.unmount();
    return { events, errors, retained, restored };
  });
  assert.deepEqual(result, {
    events: ['rollback', 'rollback', 'final'],
    errors: ['Duplicate sibling key: a', 'Duplicate sibling key: a', 'bad cleanup'],
    retained: true,
    restored: true,
  });
});
test('pointer capture uses logical coordinates through scroll offsets and a CSS-scaled canvas', async (t) => {
  const page = await open(
    t,
    `
    const record=({x,y,width,height})=>events.push([x,y,width,height]);
    app.render(<ScrollView height={100} testId="list"><Text height={100}>One</Text><Paint
       height={40} marginLeft={10} onPointerDown={record} onPointerUp={record} draw={()=>{}}/></ScrollView>);
    app.find('list').scrollToEnd();
    canvas.style.width='800px';canvas.style.height='640px';
 `,
    2
  );
  await page.mouse.move(40, 150);
  await page.mouse.down();
  await page.mouse.move(100, 260);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => events), [
    [10, 15, 390, 40],
    [40, 70, 390, 40],
  ]);
});
test('an invalid component draft cannot swallow another painter update from the same batch', async (t) => {
  const page = await open(
    t,
    `
  const color=M.signal('red'),bad=M.signal(false);
  Object.assign(window,{color,bad});
  const Tile=component('canvas', ()=>({ctx})=>{
    ctx.fillStyle=color.value;
    ctx.fillRect(0,0,20,20);
    events.push(color.value);
  });
  const Label=component(()=>()=>{
    if(bad.value)throw Error('invalid label');
    return <Text testId="old">label</Text>;
  });
  app.render(<Column><Tile height={20}/><Label/></Column>);
 `
  );
  const result = await page.evaluate(async () => {
    const old = app.find('old');
    color.value = 'blue';
    bad.value = true;
    await app.flush();
    const tile = pixel(5, 5);
    bad.value = false;
    await app.flush();
    return { tile, retained: app.find('old') === old, errors, events };
  });
  assert.deepEqual(result, {
    tile: [0, 0, 255, 255],
    retained: true,
    errors: ['invalid label'],
    events: ['red', 'blue'],
  });
});
test('a component handle tracks changes of root kind; changing factory with the same key remounts', async (t) => {
  const page = await open(
    t,
    `
   const wrap=({ref,onMount,signal})=>{
     const child=ref(), big=signal(false);
     onMount(h=>{
       events.push(['mount',child.current.mounted,h.measure().height]);
       Object.assign(window,{h,child,big});
       return ()=>events.push(['release',h.mounted]);
     });
     return ({children})=>big.value?<Column height={52} ref={child}>{children}</Column>:<Text height={20} ref={child}>ok</Text>;
   };
   const A=component(wrap), B=component(wrap);
   app.render(<A key={0}>Text</A>);
   window.replace=()=>app.render(B({key:0,children:'Text'}));
 `
  );
  const result = await page.evaluate(async () => {
    const first = h,
      leaf = child.current;
    big.value = true;
    await app.flush();
    const swapped = [first.mounted, first.measure().height, leaf.mounted, child.current.mounted];
    const stale = big;
    replace();
    stale.value = false;
    const current = [first.mounted, h.mounted, stale.value, big.value];
    app.unmount();
    return { swapped, current, events };
  });
  assert.deepEqual(result, {
    swapped: [true, 52, false, true],
    current: [false, true, true, false],
    events: [
      ['mount', true, 20],
      ['release', false],
      ['mount', true, 20],
      ['release', false],
    ],
  });
});
test('fixed text edits skip layout; an intrinsic edit measures once and moves the next row', async (t) => {
  const page = await open(
    t,
    `
  const fixed=M.signal('a'),intrinsic=M.signal('b');
  Object.assign(window,{fixed,intrinsic});
  const Fixed=component(()=>()=>M.text(fixed.value,{style:{height:20}}));
  const Auto=component(()=>()=> <Text lineHeight={20}>{intrinsic.value}</Text>);
  app.render(<Column width={120}><Fixed/>{Auto()}<Text testId="last">last</Text></Column>);
 `
  );
  const result = await page.evaluate(async () => {
    const y = () => app.find('last').measure().y;
    const before = app.stats();
    fixed.value = 'many lines of text '.repeat(3);
    await app.flush();
    const mid = app.stats(),
      first = y();
    intrinsic.value = 'a\nb\nc';
    await app.flush();
    const after = app.stats();
    return {
      first,
      last: y(),
      layouts: [mid.layouts - before.layouts, after.layouts - mid.layouts],
      renders: [mid.renders - before.renders, after.renders - mid.renders],
    };
  });
  assert.deepEqual(result, { first: 40, last: 80, layouts: [0, 1], renders: [1, 1] });
});
test('two app roots share external signals but own independent state and subscriptions', async (t) => {
  const page = await open(
    t,
    `
   const shared=M.signal(0), other=M.createApp(document.createElement('canvas'));
   const Widget=component(({signal,onCleanup})=>{
     const n=signal(0);
     onCleanup(()=>events.push('release'));
     return ({id})=>{
       window[id]=n;
       events.push(id+':'+n.value+':'+shared.value);
       return <Text height={18}>{id}</Text>;
     };
   });
   app.render(<Widget id="aa"/>);
   other.render(Widget({id:'bb'}));
   Object.assign(window,{other,shared});
 `
  );
  const result = await page.evaluate(async () => {
    aa.value = 2;
    shared.value = 1;
    await Promise.all([app.flush(), other.flush()]);
    app.unmount();
    shared.value = 2;
    aa.value = 3;
    await other.flush();
    other.unmount();
    return { events, stale: aa.value };
  });
  assert.deepEqual(result, {
    events: ['aa:0:0', 'bb:0:0', 'aa:2:1', 'bb:0:1', 'release', 'bb:0:2', 'release'],
    stale: 2,
  });
});
test('the first successful commit after a failed batch catches up every affected component', async (t) => {
  const page = await open(
    t,
    `
   const key=M.signal('first'),bad=M.signal(false);
   Object.assign(window,{key,bad});
   const Read=component(()=>()=> <Text testId={key.value} height={20}>read</Text>);
   const Flaky=component(()=>()=>{
     if(bad.value)throw Error('aborted');
     return <Text height={20}>stable</Text>;
   });
   app.render(<Column><Read/><Flaky/></Column>);
 `
  );
  const result = await page.evaluate(async () => {
    key.value = 'second';
    bad.value = true;
    await app.flush();
    const first = !!app.find('first');
    bad.value = false;
    await app.flush();
    return { first, second: !!app.find('second'), errors };
  });
  assert.deepEqual(result, { first: true, second: true, errors: ['aborted'] });
});
test('plain props passed from a component to a painter patch without layout, including direct returns', async (t) => {
  const page = await open(
    t,
    `
  const a=M.signal('red'),b=M.signal('green');
  Object.assign(window,{a,b});
  const Tile=component('canvas', ({onMount})=>{
    onMount(()=>events.push('mount'));
    return ({ctx,props})=>{ctx.fillStyle=props.ink;ctx.fillRect(0,0,20,20);};
  });
  const Top=component(()=>()=>Tile({ink:a.value,height:20}));
  const Bottom=component(()=>()=> <Column><Tile height={20} ink={b.value}/></Column>);
  window.draw=()=>app.render(<Column><Top/><Bottom/></Column>);
  draw();
 `
  );
  const result = await page.evaluate(async () => {
    const before = app.stats();
    a.value = 'blue';
    await app.flush();
    b.value = 'red';
    await app.flush();
    const after = app.stats();
    draw();
    return {
      colors: [pixel(2, 2), pixel(2, 22)],
      events,
      layouts: after.layouts - before.layouts,
      renders: after.renders - before.renders,
      draws: after.draws - before.draws,
    };
  });
  assert.deepEqual(result, {
    colors: [
      [0, 0, 255, 255],
      [255, 0, 0, 255],
    ],
    events: ['mount', 'mount'],
    layouts: 0,
    renders: 2,
    draws: 2,
  });
});
test('dragging from one painter to another never clicks the release target', async (t) => {
  const page = await open(
    t,
    `
   app.render(<Column>
    <Paint height={50} draw={()=>{}} onPointerDown={()=>events.push('down')} onPointerUp={()=>events.push('up')} onClick={()=>events.push('first')}/>
    <Paint height={50} draw={()=>{}} onClick={()=>events.push('second')}/>
   </Column>);
 `
  );
  for (const [y1, y2] of [
    [10, 80],
    [80, 10],
  ]) {
    await page.mouse.move(10, y1);
    await page.mouse.down();
    await page.mouse.move(10, y2);
    await page.mouse.up();
  }
  await page.mouse.click(10, 80);
  assert.deepEqual(await page.evaluate(() => events), ['down', 'up', 'second']);
});
test('independent dirty siblings share one submission; dirty parents supply new props before children run', async (t) => {
  const page = await open(
    t,
    `
  const value=M.signal(1),labelId=M.signal('old');
  Object.assign(window,{value,labelId});
  const Child=component(()=>({id})=>{
    events.push(id+' '+value.value);
    return <Text height={20}>{id} {value.value}</Text>;
  });
  const Owner=component(()=>()=> <Column><Child id={labelId.value}/></Column>);
  app.render(<Column><Owner/><Child id="other"/></Column>);
 `
  );
  const result = await page.evaluate(async () => {
    const a = app.stats();
    value.value = 2;
    await app.flush();
    const b = app.stats();
    value.value = 3;
    labelId.value = 'new';
    await app.flush();
    return { frames: b.frames - a.frames, layouts: b.layouts - a.layouts, events };
  });
  assert.deepEqual(result, {
    frames: 1,
    layouts: 0,
    events: ['old 1', 'other 1', 'old 2', 'other 2', 'new 3', 'other 3'],
  });
});
test('a drawing failure cancels future work and permits a new owner for the canvas', async (t) => {
  const page = await open(
    t,
    `
  const source=M.signal(1);
  window.source=source;
  const Bad=component('canvas', ({onCleanup})=>{
    onCleanup(()=>events.push('released'));
    return ()=>{if(source.value===2)source.value=3;events.push('draw')};
  });
  app.render(<Bad height={18}/>);
 `
  );
  const result = await page.evaluate(async () => {
    source.value = 2;
    let rejection;
    try {
      await app.flush();
    } catch (e) {
      rejection = e.message;
    }
    source.value = 4;
    await app.flush();
    const next = M.createApp(canvas);
    next.render(M.text('ok'));
    next.unmount();
    return { events, errors, rejection };
  });
  assert.deepEqual(result.events, ['draw', 'released']);
  assert.match(result.rejection, /Cannot write state/);
  assert.deepEqual(result.errors, [result.rejection]);
});
test('2,400 dirty items share a frame; 50 rounds of insertion, deletion, reversal and scrolling retain identities', async (t) => {
  const page = await open(
    t,
    `
 const models=new Map();
 const meter={start:0,end:0};
 const Item=M.component(({onMount,signal,onCleanup})=>{
   const n=signal(0);
   onMount(()=>{meter.start++;return ()=>{meter.end++;}});
   return ({id})=>{
     models.set(id,n);
     return <Text height={24} testId={String(id)}>{id} {n.value}</Text>;
   };
 });
 const draw=ids=>app.render(<ScrollView height={240} testId="scroll">{ids.map(id=>Item({key:id,id}))}</ScrollView>);

 Object.assign(window,{app,models,meter,draw});
 `
  );
  const out = await page.evaluate(async () => {
    let ids = Array.from({ length: 2400 }, (_, i) => i);
    draw(ids);
    const first = app.stats();
    for (const state of models.values()) state.value++;
    await app.flush();
    const after = app.stats();
    let seed = 123;
    function random() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed;
    }
    for (let round = 0; round < 50; round++) {
      const pos = random() % ids.length,
        old = ids[pos],
        prior = models.get(old);
      const token = String(old);
      const ref = app.find(token);
      ids.splice(pos, 1);
      models.delete(old);
      ids.splice(random() % ids.length, 0, 2400 + round);
      ids.reverse();
      const i = random() % ids.length;
      const row = models.has(ids[i]) ? ids[i] : ids[(i + 1) % ids.length];
      const same = models.get(row);
      same.value += 3;
      draw(ids);
      prior.value = 1000;
      await app.flush();
      if (same !== models.get(row) || prior.value === 1000 || ref.mounted || app.find(token))
        throw Error('keyed instance mismatch');
      const firstVisible = random() % 2390;
      app.find('scroll').scrollTo(firstVisible * 24);
      if (app.find(String(ids[firstVisible])).measure().y !== 0) throw Error('wrong placement after reorder');
    }
    app.unmount();
    return {
      renders: after.renders - first.renders,
      layouts: after.layouts - first.layouts,
      frames: after.frames - first.frames,
      visibleRows: after.paintedText - first.paintedText,
      ...meter,
    };
  });

  assert.deepEqual(out, { renders: 2400, layouts: 0, frames: 1, visibleRows: 10, start: 2450, end: 2450 });
});

test('detached preview forwards pointer coordinates in logical pixels at DPR 2', async (t) => {
  const page = await open(t, `
    const detached = document.createElement('canvas');
    const preview = M.createApp(detached, { width: 300, height: 180, pixelRatio: 2 });
    preview.render(<Column padding={12}>
      <Paint height={140} draw={() => {}} onClick={({x, y}) => events.push([x, y])} />
    </Column>);
    detached.dispatchEvent(new MouseEvent('click', { clientX: 47, clientY: 80 }));
    preview.unmount();
  `);
  assert.deepEqual(await page.evaluate(() => events), [[35, 68]]);
});

test('Kinyo and named imports expose the same native API', async (t) => {
  const page = await open(t, `
    const Active = M.Kinyo.component(({signal}) => {
      const label = signal('Ready');
      return () => M.Kinyo.Text({ children: label.value });
    });
    app.render(Active());
  `);
  assert.deepEqual(await page.evaluate(() => ({
    shared: ['component', 'createApp', 'signal'].every(name => M.Kinyo[name] === M[name]),
    removed: ['mot', 'Mot', 'painter', 'Component', 'state'].filter(name => name in M),
    mounted: app.stats().renders,
  })), { shared: true, removed: [], mounted: 1 });
});
