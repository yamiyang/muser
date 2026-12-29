import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

async function mount(t, source) {
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const result = await build({
    stdin: { contents: source, loader: 'jsx', resolveDir: process.cwd() },
    jsx: 'automatic',
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    // Linked packages must use the application's copy of React, just as in Vite.
    alias: {
      react: resolve('node_modules/react'),
      'react-dom': resolve('node_modules/react-dom'),
    },
  });
  await page.setContent('<style>body{margin:0} canvas{display:block}</style><main></main>');
  await page.evaluate(() => {
    window.historyOfFrames = [];
  });
  await page.addScriptTag({ content: result.outputFiles[0].text });
  await page.waitForFunction(() => window.historyOfFrames.length > 0);
  return page;
}

test('A keyed, stateful card moves without repainting its cached contents or losing context', async (t) => {
  const page = await mount(
    t,
    `
    import { createContext, useContext, useLayoutEffect, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { Canvas, View, Text } from 'muser-react';

    const Palette = createContext('#000000');
    window.lifecycle = [];
    function Card({ name }) {
      const color = useContext(Palette);
      const [count,setCount] = useState(0);
      useLayoutEffect(() => {
        lifecycle.push('mount ' + name);
        return () => { lifecycle.push('remove ' + name) };
      }, []);
      return <View width={100} height={80}
        style={{backgroundColor: count ? color : '#eeeeee'}}
        onClick={() => setCount(count + 1)}>
        <Text height={40}>{name} {count}</Text>
      </View>;
    }
    function App() {
      const [names,setNames] = useState(['a','b']);
      return <Palette.Provider value="#e53f21">
        <Canvas width={200} height={80} contexts={[Palette]} onFrame={f=>historyOfFrames.push(f)}>
          <View width={200} height={80} flexDirection="row">
            {names.map(name => <Card key={name} name={name}/>)}
          </View>
        </Canvas>
        <button onClick={() => setNames(['b','a'])}>Move</button>
        <button onClick={() => setNames(['a'])}>Remove</button>
      </Palette.Provider>
    }
    window.root = createRoot(document.querySelector('main'));
    root.render(<App/>);
  `
  );
  const colors = () =>
    page.evaluate(() => {
      const c = document.querySelector('canvas').getContext('2d');
      return [50, 150].map((x) => [...c.getImageData(2 * x, 120, 1, 1).data]);
    });
  const grey = [238, 238, 238, 255],
    red = [229, 63, 33, 255];
  assert.deepEqual(await colors(), [grey, grey]);
  await page.mouse.click(20, 55);
  await page.waitForFunction(() => historyOfFrames.length === 2);
  assert.deepEqual(await colors(), [red, grey]);
  await page.getByText('Move', { exact: true }).click();
  await page.waitForFunction(() => historyOfFrames.length === 3);
  assert.deepEqual(await colors(), [grey, red]);
  assert.deepEqual(await page.evaluate(() => historyOfFrames.map((f) => [f.nodes, f.paints, f.reused])), [
    [5, 5, 0],
    [5, 3, 2],
    [5, 1, 4],
  ]);
  assert.deepEqual(await page.evaluate(() => lifecycle), ['mount a', 'mount b']);
  await page.getByText('Remove').click();
  await page.waitForFunction(() => historyOfFrames.length === 4);
  assert.deepEqual(await colors(), [red, [0, 0, 0, 0]]);
  await page.evaluate(() => root.unmount());
  await page.waitForFunction(() => lifecycle.length === 4);
  assert.deepEqual(await page.evaluate(() => lifecycle), ['mount a', 'mount b', 'remove b', 'remove a']);
  assert.equal(await page.locator('canvas').count(), 0);
});

const controls = `
  import { useLayoutEffect, useState } from 'react';
  import { createRoot, View, Input, Select, Slider, Switch, Table } from 'muser-react';
  const rows = Array.from({length:1000}, (_,id)=>({id}));
  const columns = { id: {label:'ID', width:300} };
  function Form() {
    const [name,setName] = useState('');
    const [choice,setChoice] = useState('A');
    const [volume,setVolume] = useState(0);
    const [enabled,setEnabled] = useState(false);
    const [selected,setSelected] = useState(null);
    useLayoutEffect(() => { window.values = {name,choice,volume,enabled,selected} });
    useLayoutEffect(() => () => { window.cleanedUp = true }, []);
    return <View width={320} height={340} padding={10} gap={10}>
      <Input height={40} value={name} onChange={setName}/>
      <Select height={40} value={choice} options={['A','B']} onChange={setChoice}/>
      <Slider height={40} value={volume} step={5} onChange={setVolume}/>
      <Switch width={50} height={28} value={enabled} onChange={setEnabled}/>
      <Table height={120} data={rows} dataConfig={columns} scrollTop={400} onRowClick={setSelected}/>
    </View>;
  }
  const canvas = document.createElement('canvas');
  document.querySelector('main').append(canvas);
  window.root = createRoot(canvas,{ width:320,height:340,onFrame:f=>historyOfFrames.push(f) });
  root.render(<Form/>);
`;

test('Controlled widgets edit React state and the scrolled table reports the original row', async (t) => {
  const page = await mount(t, controls);
  await page.mouse.click(40, 30);
  await page.locator('textarea').waitFor({ state: 'attached' });
  await page.keyboard.insertText('中文 👩‍💻');
  await page.waitForFunction(() => values.name === '中文 👩‍💻');
  await page.mouse.click(40, 80);
  const popup = page.locator('body > canvas');
  await popup.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await popup.waitFor({ state: 'detached' });
  await page.waitForFunction(() => values.choice === 'B');
  await page.mouse.click(160, 130);
  await page.waitForFunction(() => values.volume === 50);
  await page.mouse.click(35, 174);
  await page.waitForFunction(() => values.enabled);
  await page.mouse.click(60, 258);
  await page.waitForFunction(() => values.selected === 11);
  assert.deepEqual(await page.evaluate(() => values), {
    name: '中文 👩‍💻',
    choice: 'B',
    volume: 50,
    enabled: true,
    selected: 11,
  });
  assert.equal(await page.locator('textarea').count(), 0);
  await page.mouse.click(40, 80);
  await popup.waitFor();
  await page.evaluate(() => root.unmount());
  await popup.waitFor({ state: 'detached' });
  assert.ok(await page.evaluate(() => window.cleanedUp));
});

test('Unmount releases the native editor and canvas listeners even with active input', async (t) => {
  const page = await mount(t, controls);
  await page.mouse.click(40, 30);
  await page.locator('textarea').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    root.unmount();
    root.unmount();
  });
  assert.equal(await page.locator('textarea').count(), 0);
  await page.mouse.click(40, 30);
  await page.mouse.click(40, 80);
  assert.equal(await page.locator('textarea, body > canvas').count(), 0);
  await assert.rejects(
    page.evaluate(() => root.render(null)),
    /unmounted Muser root/
  );
});
