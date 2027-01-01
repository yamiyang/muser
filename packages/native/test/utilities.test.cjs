const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { style, Kinyo } = require('motmot');
const { chromium, fixture } = require('./browser.cjs');
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser.close());
async function open(t, script) {
  const f = await fixture(
    browser,
    `
 const {Column,Row,View,Text,RichText,Pressable,Grid,component}=M;
 const app=window.app=M.createApp(canvas,{width:400,height:320,pixelRatio:1});
 window.pixel=(x,y)=>[...canvas.getContext('2d').getImageData(x,y,1,1).data];
 window.events=[];
 ${script}
 `
  );
  t.after(f.close);
  f.page.setDefaultTimeout(3000);
  return f.page;
}
test('the main package and Kinyo namespace expose the same style helper', () => {
  assert.equal(Kinyo.style, style);
  assert.deepEqual(style('px-2'), { paddingLeft: 8, paddingRight: 8 });
});

test('the style helper composes with JSX style, className and direct props', async (t) => {
  const page = await open(
    t,
    `
    import { style } from 'motmot';
    app.render(<View testId="card" className="bg-red-500 size-8"
      style={style('bg-blue-600 size-10')} width={60} />);
  `
  );
  const result = await page.evaluate(() => {
    const { width, height } = app.find('card').measure();
    return [width, height, pixel(50, 35)];
  });
  assert.deepEqual(result, [60, 40, [37, 99, 235, 255]]);
});

test('supports fractions, negative offsets, flex, edge and type shorthands with deterministic overrides', () => {
  assert.deepEqual(style('size-8 w-1/2 basis-1/4 -mx-1.5 py-px absolute inset-0 -right-[2px] top-1/2'), {
    width: '50%',
    height: 32,
    flexBasis: '25%',
    marginLeft: -6,
    marginRight: -6,
    paddingTop: 1,
    paddingBottom: 1,
    position: 'absolute',
    left: 0,
    right: -2,
    top: '50%',
    bottom: 0,
  });
  assert.deepEqual(
    style(
      'rounded-t-lg rounded-br-[14px] border-y-2 border-b-0 text-xl/7 font-black italic line-through text-right'
    ),
    {
      borderTopLeftRadius: 8,
      borderTopRightRadius: 8,
      borderBottomRightRadius: 14,
      borderTopWidth: 2,
      borderBottomWidth: 0,
      fontSize: 20,
      lineHeight: 28,
      fontWeight: 900,
      fontStyle: 'italic',
      textDecoration: 'line-through',
      textAlign: 'right',
    }
  );
  assert.deepEqual(style('px-8 p-0 rounded-l-xl rounded-none border-y-4 border flex-1 flex-none'), {
    padding: 0,
    borderRadius: 0,
    borderWidth: 1,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
  });
  assert.deepEqual(style('self-center justify-evenly shrink grow-0 gap-[1.25rem] min-w-full max-h-[50%]'), {
    alignSelf: 'center',
    justifyContent: 'space-evenly',
    flexShrink: 1,
    flexGrow: 0,
    gap: 20,
    minWidth: '100%',
    maxHeight: '50%',
  });
});
test('resolves all 242 swatches, alpha and theme combinations without leaking cache mutations', () => {
  const names =
    'slate gray zinc stone neutral red orange amber yellow lime green emerald teal cyan sky blue indigo violet purple fuchsia pink rose'.split(
      ' '
    );
  for (const name of names)
    for (const stop of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950])
      assert.match(style('text-' + name + '-' + stop).color, /^#[0-9a-f]{6}$/);
  const value =
    'bg-black/50 border-indigo-500/25 text-[#3c8]/75 dark:text-white md:dark:hover:bg-emerald-500 active:bg-rose-600';
  const base = style(value);
  assert.deepEqual(base, { backgroundColor: '#00000080', borderColor: '#6366f140', color: '#33cc88bf' });
  base.color = 'red';
  assert.equal(style(value).color, '#33cc88bf');
  assert.equal(style(value, { width: 768, dark: true, hover: true }).backgroundColor, '#10b981');
  assert.equal(
    style(value, { width: 768, dark: true, hover: true, active: true }).backgroundColor,
    '#e11d48'
  );
  for (const token of [
    'bg-constructor',
    'constructor',
    'w-1/0',
    'p-[-1px]',
    'bg-red-500/101',
    'foo:p-2',
    'hover:py-1',
    'text-[0px]',
    'w-[oops]',
    'px-1/2',
    '-p-1',
  ])
    assert.throws(
      () => style(token),
      (err) => err instanceof TypeError && err.message.includes(token)
    );
});
test('hover and active repaint group descendants with no layout, stale capture or remount', async (t) => {
  const p = await open(
    t,
    `
 const Item=component(({onMount,onCleanup})=>{
  onMount(()=>events.push('mount'));onCleanup(()=>events.push('cleanup'));
  return ()=><Row className="group bg-white hover:bg-blue-600 active:bg-rose-600 h-12">
    <View className="size-10 bg-slate-100 group-hover:bg-emerald-500 group-active:bg-black"/>
    <View className="size-10 group-hover:bg-blue-500" backgroundColor="#ffff00"/>
  </Row>
 });
 app.render(<Item/>);`
  );
  const sample = () =>
    p.evaluate(async () => {
      await app.flush();
      return [pixel(12, 12), pixel(55, 12), pixel(98, 12), app.stats().layouts];
    });
  const yellow = [255, 255, 0, 255];
  const base = await sample();
  assert.deepEqual(base, [[241, 245, 249, 255], yellow, [255, 255, 255, 255], 1]);
  await p.mouse.move(14, 10);
  const hover = [[16, 185, 129, 255], yellow, [37, 99, 235, 255], 1];
  assert.deepEqual(await sample(), hover);
  await p.mouse.move(54, 11);
  assert.deepEqual(await sample(), hover);
  await p.mouse.down();
  assert.deepEqual(await sample(), [[0, 0, 0, 255], yellow, [225, 29, 72, 255], 1]);
  await p.mouse.move(540, 220);
  await p.mouse.up();
  assert.deepEqual(await sample(), base);
  const touch = await p.evaluate(async () => {
    const send = (type) =>
      canvas.dispatchEvent(
        new PointerEvent(type, { pointerType: 'touch', pointerId: 11, clientX: 20, clientY: 11 })
      );
    send('pointerdown');
    await app.flush();
    const down = pixel(12, 12);
    send('pointercancel');
    await app.flush();
    const cancel = pixel(12, 12);
    app.unmount();
    return [down, cancel, events];
  });
  assert.deepEqual(touch, [[0, 0, 0, 255], base[0], ['mount', 'cleanup']]);
});
test('responsive padding, grid gaps, color scheme and Pressable disabled state follow the current canvas', async (t) => {
  const p = await open(
    t,
    `
 const off=window.off=M.signal(false);
 const Demo=component(()=>()=> <Column>
   <Pressable disabled={off.value} testId="button" label="Send" onClick={()=>events.push('send')}
     className="group h-12 p-1 md:p-3 bg-white dark:bg-zinc-900 hover:bg-blue-500 disabled:bg-gray-300">
     <View testId="content" className="size-4 bg-black group-disabled:bg-red-500"/>
   </Pressable>
   <Grid columns={2} className="gap-1 md:gap-4">
     <View height={12}/><View height={12} testId="second"/><View height={12} testId="third"/>
   </Grid>
 </Column>);
 app.render(<Demo/>);`
  );
  const layout = () =>
    p.evaluate(() =>
      ['button', 'content', 'second', 'third'].map((id) => {
        const { x, y, width } = app.find(id).measure();
        return [x, y, width];
      })
    );
  assert.deepEqual(await layout(), [
    [0, 0, 400],
    [4, 4, 16],
    [202, 48, 198],
    [0, 64, 198],
  ]);
  await p.evaluate(() => app.resize(800, 320));
  assert.deepEqual(await layout(), [
    [0, 0, 800],
    [12, 12, 16],
    [408, 48, 392],
    [0, 76, 392],
  ]);
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.waitForFunction(() => pixel(100, 30)[0] === 24);
  await p.mouse.move(70, 22);
  assert.deepEqual(await p.evaluate(() => pixel(100, 30)), [59, 130, 246, 255]);
  await p.evaluate(async () => {
    off.value = true;
    await app.flush();
  });
  await p.mouse.click(72, 20);
  assert.deepEqual(await p.evaluate(() => [pixel(100, 30), pixel(15, 15), events]), [
    [209, 213, 219, 255],
    [239, 68, 68, 255],
    [],
  ]);
  await p.evaluate(() => app.unmount());
  await p.emulateMedia({ colorScheme: 'light' });
});
test('aligned text uses the same positions for glyphs, pointer selection and inline link semantics', async (t) => {
  const p = await open(
    t,
    `
 app.render(<Column>
 <Text selectable className="w-full text-center text-[20px]/8 font-mono underline">abcdef</Text>
 <RichText className="w-full text-right italic text-lg/8" runs={[{text:'go ',bold:true},{text:'Link',onClick:()=>events.push('go')}]}/>
 </Column>);`
  );
  const info = await p.evaluate(() => {
    const link = app.snapshot().items.find((i) => i.role === 'link');
    const width = app.measureText('abcdef', '400 20pr ui-monospace, monospace');
    return { link: link.bounds, width };
  });
  assert.ok(info.link.x > 345 && Math.abs(info.link.x + info.link.width - 400) < 0.01);
  await p.mouse.click(22, 48);
  assert.deepEqual(await p.evaluate(() => events), []);
  await p.mouse.click(386, 48);
  assert.deepEqual(await p.evaluate(() => events), ['go']);
  await p.mouse.move(200 - info.width / 2, 16);
  await p.mouse.down();
  await p.mouse.move(200, 16, { steps: 4 });
  await p.mouse.up();
  assert.equal(await p.evaluate(() => app.selectedText()), 'abc');
  assert.ok(await p.evaluate(() => pixel(190, 30)[3] > 0));
});
test('container typography cascades through cached surfaces and nested controls keep explicit colors', async (t) => {
  const p = await open(
    t,
    `
 app.render(<Column className="text-red-500 text-xl/8 font-mono underline hover:text-blue-600">
   <View backgroundColor="#fff"><Column><Text testId="first">plain</Text>
    <Text color="#123456">fixed</Text>
    <RichText className="text-center" runs={[{text:'middle'}]}/>
   </Column></View>
 </Column>);`
  );
  const sample = () =>
    p.evaluate(async () => {
      await app.flush();
      return [
        app.find('first').measure().height,
        pixel(4, 30),
        pixel(4, 62),
        pixel(201, 94),
        app.stats().layouts,
      ];
    });
  const base = [32, [239, 68, 68, 255], [18, 52, 86, 255], [239, 68, 68, 255], 1];
  assert.deepEqual(await sample(), base);
  await p.mouse.move(50, 16);
  assert.deepEqual(await sample(), [32, [37, 99, 235, 255], [18, 52, 86, 255], [37, 99, 235, 255], 1]);
  await p.mouse.move(38, 150);
  assert.deepEqual(await sample(), base);
});
test('independent grid axes, raw node APIs and responsive overrides agree with full layout', async (t) => {
  const p = await open(
    t,
    `
 app.render(<Grid columns={2} className="gap-x-1 gap-y-3 md:gap-5">
 {M.view({className:"h-4 bg-green-500"})}
 <View testId="b" height={16}/><View testId="c" height={16}/></Grid>);`
  );
  const data = await p.evaluate(() => {
    const read = () => [app.find('b').measure().x, app.find('c').measure().y, pixel(2, 2)];
    const narrow = read();
    app.resize(800, 320);
    return [narrow, read()];
  });
  assert.deepEqual(data, [
    [202, 28, [34, 197, 94, 255]],
    [410, 36, [34, 197, 94, 255]],
  ]);
});
test('unknown variants abort drafts, retained keyed nodes use current classes and clean up once', async (t) => {
  const p = await open(
    t,
    `
 const Item=component(({onCleanup})=>{
   onCleanup(()=>events.push('cleanup'));
   return ({c})=><View testId="box" className={c}/>;
 });
 const render=window.render=c=>app.render(<Item key="id" c={c}/>);
 render('bg-white h-10 hover:bg-blue-600');
 `
  );
  await p.mouse.move(12, 12);
  const data = await p.evaluate(async () => {
    const original = app.find('box');
    const start = pixel(20, 20);
    let failure = '';
    try {
      render('bg-slate-100 hover:w-1/2');
    } catch (e) {
      failure = e.message;
    }
    const afterError = pixel(20, 20);
    render('bg-white h-10 hover:bg-red-500');
    const afterChange = pixel(20, 20);
    const same = original === app.find('box');
    app.unmount();
    return [start, afterError, afterChange, same, events, failure];
  });
  assert.deepEqual(data.slice(0, 5), [
    [37, 99, 235, 255],
    [37, 99, 235, 255],
    [239, 68, 68, 255],
    true,
    ['cleanup'],
  ]);
  assert.match(data[5], /hover:w-1\/2/);
});
