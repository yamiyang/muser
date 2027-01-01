const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, fixture } = require('./browser.cjs');
let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());
async function open(t, code, ratio = 2) {
  const f = await fixture(
    browser,
    `
 import {Typography,Select} from 'motmot-ui/layers';
 const {View,Column,ScrollView,Row,Button,Text,Control,Pressable,Input,component}=M;
 const app=M.createApp(canvas,{width:400,height:320,pixelRatio:${ratio}});
 Object.assign(window,{app,events:[]});
 ${code}
 `
  );
  t.after(f.close);
  f.page.setDefaultTimeout(3000);
  return f.page;
}
test('MR-001 isolated intrinsic text beside 4000 rows skips full layout; wrapping still reflows', async (t) => {
  const page = await open(
    t,
    `
 const Counter=component(({signal})=>{
   const n=window.count=signal('0');
   return ()=><Text testId="value">{n.value}</Text>
 });
 const History=component(({onMount})=>{onMount(()=>{events.push('mount');return()=>events.push('cleanup')});
   return ()=> <ScrollView height={225} followEnd testId="list">{Array.from({length:4000},(_,i)=><Row key={i}><Text selectable>{'row '+i}</Text></Row>)}</ScrollView>
 });
 app.render(<Column flex={1}><History/><Counter/></Column>);
 `
  );
  const result = await page.evaluate(async () => {
    const before = app.stats(),
      top = app.find('list').scrollMetrics().scrollTop;
    for (let i = 1; i <= 20; i++) {
      count.value = String(i);
      await app.flush();
    }
    const after = app.stats();
    const stable = top === app.find('list').scrollMetrics().scrollTop;
    count.value = 'line one\nline two';
    await app.flush();
    const reflow = app.stats().layouts;
    app.selectAll();
    const text = app.selectedText();
    app.unmount();
    return [
      before.layouts,
      after.layouts,
      stable,
      reflow,
      text.includes('row 0'),
      text.includes('row 3999'),
      events,
    ];
  });
  assert.deepEqual(result, [1, 1, true, 2, true, true, ['mount', 'cleanup']]);
});
test('MR-002/004 percent containers align sibling edges across fractional DPR and skip zero surfaces', async (t) => {
  const page = await open(
    t,
    `
 const bad=window.bad=[];
 for(const C of [CanvasRenderingContext2D,OffscreenCanvasRenderingContext2D]){
  const copy=C.prototype.drawImage;C.prototype.drawImage=function(source,...args){
    if(!source.width||!source.height||args.some(v=>!Number.isInteger(v)))bad.push(args);
    return copy.call(this,source,...args)
  }
 }
 app.render(<Column padding={10}><Row width="92%"><Column flex={1} padding={9} backgroundColor="#222"><Row padding={6} justifyContent="space-between"><Text>left</Text><Button onClick={()=>{}}>right</Button></Row></Column></Row>
 <View width={0.2} height={10} borderRadius={2} backgroundColor="red"/>
 <Row height={20} testId="edge"><View width="33.33%" backgroundColor="red"/><View flex={1} backgroundColor="blue"/></Row></Column>);
 `
  );
  const result = await page.evaluate(() => {
    for (const pr of [1, 1.25, 1.5, 1.875, 2]) {
      app.resize(400, 320, pr);
      const box = app.find('edge').measure();
      const data = canvas
        .getContext('2d')
        .getImageData(
          Math.round(box.x * pr),
          Math.round((box.y + 10) * pr),
          Math.floor(box.width * pr) - 1,
          1
        ).data;
      if (data.some((v, i) => i % 4 === 3 && v < 255)) return 'gap ' + pr;
    }
    return bad.slice(0, 4);
  });
  assert.deepEqual(result, []);
});
test('MR-003 a tall nested bubble has viewport-sized surfaces and reaches its last child', async (t) => {
  const page = await open(
    t,
    `
 let max=0;
 window.OffscreenCanvas=new Proxy(OffscreenCanvas,{construct(C,args){max=Math.max(max,...args);return new C(...args)}});
 const render=()=>app.render(<ScrollView testId="sc" height={160}><Column backgroundColor="#123456" height={40000}><View height={39960}/><View backgroundColor="red" height={40}/></Column></ScrollView>);
 render();window.sizes=()=>max;
 `
  );
  const actual = await page.evaluate(() => {
    const pixel = (y) => [...canvas.getContext('2d').getImageData(15, y * 2, 1, 1).data];
    const before = pixel(120);
    app.find('sc').scrollToEnd();
    const end = pixel(142);
    app.find('sc').scrollTo(14000);
    return [before, end, pixel(120), sizes() <= 800];
  });
  assert.deepEqual(actual, [[18, 52, 86, 255], [255, 0, 0, 255], [18, 52, 86, 255], true]);
});
test('MR-006 child transitions keep actions visible, clicks, Tab, Space, disabled and touch', async (t) => {
  const p = await open(
    t,
    `
 const Message=component(({signal})=>{
  const hover=signal(false),open=signal(false);
  return ()=><Row height={60} onHoverChange={v=>{events.push(v);hover.value=v}}>
   <View width={120} onClick={e=>{if(e.pointerType==='touch')open.value=!open.value}}><Text>Hello</Text></View>
   {(open.value||hover.value)&&<Pressable label="Reply" width={100} onClick={()=>events.push('reply')}><Text>Reply</Text></Pressable>}
   <Pressable label="Copy" width={80} disabled onClick={()=>events.push('bad')}><Text>Copy</Text></Pressable>
  </Row>
 });app.render(<Message/>);`
  );
  const reply = p.getByRole('button', { name: 'Reply' });
  assert.equal(await reply.count(), 0);
  await p.mouse.move(30, 10);
  await reply.waitFor();
  await p.mouse.move(135, 15);
  await reply.click();
  await p.keyboard.press('Space');
  await p.mouse.click(245, 20);
  await p.mouse.move(360, 160);
  await reply.waitFor({ state: 'detached' });
  assert.deepEqual(await p.evaluate(() => events), [true, 'reply', 'reply', false]);
  await p.evaluate(() => {
    for (const type of ['pointerover', 'pointerdown', 'pointerup', 'click', 'pointerleave'])
      canvas.dispatchEvent(
        new PointerEvent(type, { pointerType: 'touch', clientX: 20, clientY: 8, detail: 1 })
      );
  });
  await reply.waitFor();
  await p.evaluate(() => canvas.focus());
  await p.keyboard.press('Tab');
  await p.keyboard.press('Enter');
  assert.deepEqual(await p.evaluate(() => events), [true, 'reply', 'reply', false, 'reply']);
});
test('MR-011 Typography single-line intrinsic measurement uses actual device font', async (t) => {
  const page = await open(
    t,
    `
 const label='Friday Chat 开发',font='500 14pr system-ui, sans-serif';
 const runs=window.runs=[];
 for(const C of [CanvasRenderingContext2D,OffscreenCanvasRenderingContext2D]){
 const draw=C.prototype.fillText;C.prototype.fillText=function(value,...args){runs.push(value);return draw.call(this,value,...args)}}
 app.render(<Row alignItems="center" gap={4}><Control testId="name" component={Typography} props={{text:label,font,maxLines:1,lineHeight:20}}/><Text testId="icon">🌱</Text></Row>);
 window.measure=()=>app.measureText(label,font);`,
    1.875
  );
  const result = await page.evaluate(() => [
    app.find('name').measure().width === measure(),
    app.find('icon').measure().x - measure(),
    runs,
  ]);
  assert.deepEqual(result.slice(0, 2), [true, 4]);
  assert.ok(result[2].includes('Friday Chat 开发'), result[2].join(','));
});
test('MR-005 rich runs share selection offsets, pointer hit areas, hover and keyboard links', async (t) => {
  const p = await open(
    t,
    `
 app.render(<Column><M.RichText width={148} lineHeight={24} runs={[
 {text:'文档',bold:true,onClick:()=>events.push('link')},{text:' and ',italic:true},{text:'foo()',code:true},
 {text:' 👩‍💻 跨行文字',strike:true,color:'red'}]}/><Text selectable>more</Text></Column>);
 `
  );
  const sample = () => p.evaluate(() => Array.from(canvas.getContext('2d').getImageData(2, 2, 1, 1).data));
  const before = await sample();
  await p.mouse.move(10, 10);
  await p.evaluate(() => app.flush());
  assert.notDeepEqual(await sample(), before);
  await p.mouse.click(10, 10);
  assert.deepEqual(await p.evaluate(() => events), ['link']);
  await p.mouse.move(180, 80);
  await p.keyboard.press('Tab');
  await p.keyboard.press('Enter');
  assert.deepEqual(await p.evaluate(() => events), ['link', 'link']);
  assert.deepEqual(
    await p.evaluate(() => app.perform({ version: app.snapshot().version, name: '文档', action: 'press' })),
    { ok: true }
  );
  const str = await p.evaluate(() => {
    app.selectAll();
    return app.selectedText();
  });
  assert.equal(str, '文档 and foo() 👩‍💻 跨行文字\nmore');
});
test('MR-007 dialog confines Tab and semantics, dismisses menu before dialog, restores opener', async (t) => {
  const p = await open(
    t,
    `
 const open=window.openDialog=M.signal(false);
 const Panel=component(()=>()=> <M.Dialog open={open.value} label="Form" height={140} width={280} onClose={()=>{events.push('close');open.value=false}}>
 <Control component={Select} height={40} props={{placeholder:'Options',value:'a',options:['a','b'],motion:false,onChange:()=>{}}}/>
 <Button onClick={()=>events.push('save')}>Save</Button>
 <View height={300}/><Button testId="end" onClick={()=>events.push('end')}>End</Button>
 </M.Dialog>);
 app.render(<Button key="open" testId="open" onClick={()=>{open.value=true;events.push('open')}}>Open</Button>,<Panel key="panel"/>);
 `
  );
  await p.getByRole('button', { name: 'Open' }).click();
  await p.getByRole('dialog').waitFor();
  assert.equal(await p.getByRole('button', { name: 'Open' }).count(), 0);
  assert.equal(await p.evaluate(() => app.find('open').focus()), false);
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  assert.equal(await p.getByRole('dialog').count(), 1);
  await p.keyboard.press('Tab');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Tab');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Tab');
  await p.keyboard.press('Shift+Tab');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  await p.getByRole('dialog').waitFor({ state: 'detached' });
  await p.keyboard.press('Enter');
  assert.deepEqual(await p.evaluate(() => events), ['open', 'save', 'end', 'end', 'close', 'open']);
});
test('MR-007 controlled disclosure uses lazy children and cleans each instance once', async (t) => {
  const p = await open(
    t,
    `
 const Child=component(({onMount,onCleanup})=>{onMount(()=>events.push('mounted'));onCleanup(()=>events.push('cleanup'));return ()=><Text>Details</Text>});
 const Demo=component(({signal})=>{const open=signal(false);
 return ()=><M.Collapse open={open.value} label="More" title={<Text>Title</Text>} onChange={v=>open.value=v}>
 {()=>{events.push('factory');return <Child/>}}
 </M.Collapse>});
 app.render(<Demo/>);`
  );
  assert.deepEqual(await p.evaluate(() => events), []);
  for (let i = 0; i < 2; i++) await p.getByRole('button', { name: 'More' }).click();
  assert.deepEqual(await p.evaluate(() => events), ['factory', 'mounted', 'cleanup']);
});
test('MR-008/010 utility precedence, corner clipping, single edge and grid row height', async (t) => {
  const p = await open(
    t,
    `
 app.render(<Column><View className="w-[60px] h-10 border-b-2 border-[#ff0000] overflow-hidden" style={{width:70}} width={80} borderTopLeftRadius={18} testId="clip">
 <View flex={1} className="bg-[#0000ff]"/></View>
 <M.Grid columns={2} className="gap-2"><View height={20}/><View height={36}/><Text testId="last">third</Text></M.Grid>
 </Column>);`
  );
  const data = await p.evaluate(() => {
    const pix = (x, y) => [...canvas.getContext('2d').getImageData(x * 2, y * 2, 1, 1).data];
    return [
      app.find('clip').measure().width,
      app.find('last').measure().y,
      pix(1, 1),
      pix(78, 1),
      pix(40, 39),
      pix(1, 20),
    ];
  });
  assert.deepEqual(data, [80, 84, [0, 0, 0, 0], [0, 0, 255, 255], [255, 0, 0, 255], [0, 0, 255, 255]]);
});
test('MR-009 labeled options activate as a row and expose checked and disabled states', async (t) => {
  const p = await open(
    t,
    `
 const Demo=component(({signal})=>{const check=signal(false),choice=signal('a');
 return ()=><Column width={200}><M.Checkbox label="Notify" description="A long explanation that should wrap onto a second line" checked={check.value} onChange={v=>check.value=v}/>
 <M.RadioGroup options={[{value:'a',label:'First'},{value:'b',label:'Next',description:'Accept'},{value:'c',label:'Never',disabled:true}]} value={choice.value} onChange={v=>choice.value=v}/></Column>});
 app.render(<Demo/>);`
  );
  await p.getByRole('checkbox', { name: 'Notify' }).click();
  await p.getByRole('radio', { name: 'Next' }).click();
  assert.deepEqual(
    await p.evaluate(() =>
      app
        .snapshot()
        .items.filter((i) => i.checked !== undefined)
        .map((i) => [i.name, i.checked, !!i.disabled])
    ),
    [
      ['Notify', true, false],
      ['First', false, false],
      ['Next', true, false],
      ['Never', false, true],
    ]
  );
});
test('MR-001 growing text above the viewport preserves keyed anchors and end pinning', async (t) => {
  const p = await open(
    t,
    `
 const data=window.data=M.signal('start');
 const Line=component(()=>()=> <Text lineHeight={20} selectable>{data.value}</Text>);
 const render=window.redraw=extra=>app.render(<ScrollView height={160} testId="log" maintainVisibleContentPosition followEnd>
 {extra&&<Text key="before" height={50}>new</Text>}
 <Column key="first"><Line/></Column>
 {Array.from({length:1000},(_,i)=><Text key={i} height={20} testId={'r'+i}>{i}</Text>)}
 </ScrollView>);
 render(false);`
  );
  const r = await p.evaluate(async () => {
    const s = app.find('log'),
      pos = () => app.find('r500').measure().y;
    s.scrollTo(10020);
    const a = pos();
    data.value = '1\n2\n3';
    await app.flush();
    const b = pos(),
      l = app.stats().layouts;
    redraw(true);
    const c = pos();
    s.scrollToEnd();
    data.value = 'a';
    await app.flush();
    const m = s.scrollMetrics();
    return [a, b, c, l, app.stats().layouts, m.scrollTop === m.scrollHeight - m.clientHeight];
  });
  assert.deepEqual(r, [0, 0, 0, 1, 2, true]);
});
test('MR-003 reports a lost 2D context once and cleans mounted state', async (t) => {
  const { page, close } = await fixture(
    browser,
    `
 const notices=window.notices=[];
 const app=M.createApp(canvas,{width:400,height:320,onError:e=>notices.push(e.message)});
 const item=M.component(({onCleanup})=>{
   onCleanup(()=>notices.push('cleanup'));
   return ({value})=><M.View backgroundColor={value} height={40}/>
 });
 app.render(item({value:'red'}));
 canvas.getContext('2d').isContextLost=()=>true;
 try{app.render(item({value:'blue'}))}catch(e){notices.push('throw '+e.message)}
 app.unmount();
 `
  );
  t.after(close);
  const notices = await page.evaluate(() => window.notices);
  assert.deepEqual(notices.sort(), ['Canvas 2D context lost', 'cleanup', 'throw Canvas 2D context lost']);
});
test('container events use local coordinates, stop bubbling and refresh handlers', async (t) => {
  const p = await open(
    t,
    `
 const render=window.render=v=>app.render(<View padding={10} onClick={()=>events.push('parent')}>
 <Row height={40} onClick={e=>{events.push([v,e.x,e.y]);if(v===1)e.stopPropagation()}}><Text>inside</Text></Row></View>);
 render(1);`
  );
  await p.mouse.click(14, 17);
  await p.evaluate(() => render(2));
  await p.mouse.click(14, 17);
  assert.deepEqual(await p.evaluate(() => events), [[1, 4, 7], [2, 4, 7], 'parent']);
});
test('a streamed mixed-font bubble in a flex row matches full layout and pixels', async (t) => {
  const p = await open(
    t,
    `
 const data=window.data=M.signal('a');
 const Bubble=component(({onCleanup})=>{onCleanup(()=>events.push('done'));
 return ()=><M.RichText testId="body" runs={[{text:'AI ',bold:true},{text:data.value,code:true}]}/>});
 app.render(<Column flex={1}>
   <ScrollView testId="list" flex={1} padding={5} gap={7} followEnd maintainVisibleContentPosition>
     {Array.from({length:30},(_,i)=><Text key={i}>earlier</Text>)}
     <Row alignItems="end" gap={8} key="last">
       <Column flex={1} padding={8} backgroundColor="#fae"><Bubble/><Text testId="time">12:00</Text></Column>
       <View testId="icon" width={30} height={30} backgroundColor="#0bf"/>
     </Row>
   </ScrollView><View height={42}/>
 </Column>);`
  );
  const result = await p.evaluate(async () => {
    const capture = () => [
      app.find('list').scrollMetrics(),
      ...['icon', 'time', 'body'].map((id) => app.find(id).measure()),
      canvas.toDataURL(),
    ];
    const checks = [];
    for (const v of ['streamed text 跨行 '.repeat(6), 'short']) {
      const l = app.stats().layouts;
      data.value = v;
      await app.flush();
      const before = capture();
      const local = l === app.stats().layouts;
      app.resize(400, 320, 2);
      checks.push([local, JSON.stringify(before) === JSON.stringify(capture())]);
    }
    app.unmount();
    return [checks, events];
  });
  assert.deepEqual(result, [
    [
      [true, true],
      [true, true],
    ],
    ['done'],
  ]);
});
test('documented Message and Settings work with real Chromium touch input', async (t) => {
  const source = require('node:fs').readFileSync(require.resolve('../docs/native-ui.md'), 'utf8');
  const examples = [...source.matchAll(/```tsx\n([\s\S]*?)```/g)].map((m) => m[1]);
  const message = examples.find((example) => example.includes('export const Message ='));
  const settings = examples.find((example) => example.includes('export function mountSettings('));
  assert.ok(message && settings);
  const touch = { newPage: (options) => browser.newPage({ ...options, hasTouch: true }) };
  const f = await fixture(
    touch,
    `
 ${message}
 ${settings}
 const app=M.createApp(canvas,{width:400,height:320});
 window.reply=0;
 app.render(<Message body="Message" reply={()=>window.reply++} copy={()=>{}}/>);
 window.settings=()=>{app.unmount();mountSettings(canvas)};
 `
  );
  t.after(f.close);
  const p = f.page;
  p.setDefaultTimeout(2200);
  const reply = p.getByRole('button', { name: 'Reply' });
  await p.touchscreen.tap(23, 20);
  await reply.waitFor();
  await reply.tap();
  assert.equal(await p.evaluate(() => window.reply), 1);
  await p.touchscreen.tap(23, 20);
  await reply.waitFor({ state: 'detached' });
  await p.evaluate(() => settings());
  await p.getByRole('button', { name: 'Settings' }).tap();
  await p.getByRole('button', { name: 'Notifications' }).tap();
  await p.getByRole('checkbox', { name: 'Alerts' }).waitFor();
});
test('incremental child painting preserves clipped corners and the border', async (t) => {
  const p = await open(
    t,
    `
 const color=window.color=M.signal('blue');
 const Graphic=component('canvas',()=>({ctx,width,height})=>{ctx.fillStyle=color.value;ctx.fillRect(0,0,width,height)});
 app.render(<View width={80} height={80} borderRadius={25} overflow="hidden" borderColor="red" borderWidth={3}><Graphic width={80} height={80}/></View>);`
  );
  const result = await p.evaluate(async () => {
    color.value = 'lime';
    await app.flush();
    const pixel = (x, y) => Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data);
    return [pixel(0, 0), pixel(80, 2), pixel(80, 80)];
  });
  assert.deepEqual(result, [
    [0, 0, 0, 0],
    [255, 0, 0, 255],
    [0, 255, 0, 255],
  ]);
});
test('nested fractional offsets keep full-width children flush with the parent edge', async (t) => {
  const p = await open(
    t,
    `
 app.render(<Row height={24} backgroundColor="red">
   <View width={1.4} backgroundColor="blue"/>
   <Column width={32.4} backgroundColor="red"><View flex={1} backgroundColor="blue"/></Column>
   <View flex={1} backgroundColor="blue"/>
 </Row>);`
  );
  const gaps = await p.evaluate(() => {
    const result = [];
    for (const pr of [1, 1.25, 1.5, 1.875, 2]) {
      app.resize(400, 320, pr);
      const row = canvas.getContext('2d').getImageData(0, 10, canvas.width, 1).data;
      if (row.some((v, i) => i % 4 === 0 && v !== 0)) result.push(pr);
    }
    return result;
  });
  assert.deepEqual(gaps, []);
});
test('paging through decorated rows releases old bitmaps while preserving keyed state', async (t) => {
  const p = await open(
    t,
    `
 const stores=window.stores=[];
 window.OffscreenCanvas=new Proxy(OffscreenCanvas,{construct(C,args){const c=new C(...args);stores.push(c);return c}});
 const Item=component(({signal,onCleanup})=>{
   const n=signal('ready');
   onCleanup(()=>events.push('cleanup'));
   return ({i})=><Column height={120} borderRadius={6} overflow="hidden" backgroundColor="#003399"><View height={100} backgroundColor="#ff3300"><Text>{n.value+i}</Text></View></Column>;
 });
 app.render(<ScrollView height={120} testId="sc">{Array.from({length:30},(_,i)=><Item key={i} i={i}/>)}</ScrollView>);`
  );
  const result = await p.evaluate(() => {
    const start = canvas.toDataURL(),
      s = app.find('sc');
    for (let i = 1; i < 30; i++) s.scrollTo(120 * i);
    s.scrollTo(0);
    const alive = stores.filter((c) => c.width && c.height).length;
    const before = events.length,
      match = canvas.toDataURL() === start;
    app.unmount();
    return { alive, before, after: events.length, match };
  });
  assert.equal(result.match, true);
  assert.equal(result.before, 0);
  assert.equal(result.after, 30);
  assert.ok(result.alive <= 6, JSON.stringify(result));
});
