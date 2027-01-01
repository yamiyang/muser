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
    import * as UI from 'motmot-ui/native';
    import * as Classic from 'motmot-ui';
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
  test('default control pixels match the existing UI painters at DPR ' + ratio, async (t) => {
    const page = await open(
      t,
      `
      const change=()=>{};
      const sample=legacy=><M.Column alignItems="start">
        {legacy ? <M.Control component={Classic.Button} props={{text:'Save 保存',action:change}} width={140} height={40}/>
          : <UI.Button width={140} height={40} onClick={change}>Save 保存</UI.Button>}
        {legacy ? <M.Control component={Classic.Input} props={{value:'输入 abc',onChange:change}} width={180} height={40}/>
          : <UI.Input value="输入 abc" onChange={change}/>}
        {legacy ? <M.Control component={Classic.Textarea} props={{value:'Line 1\\nLine 2',onChange:change}} width={180} height={82}/>
          : <UI.Textarea value={'Line 1\\nLine 2'} onChange={change}/>}
        {legacy ? <M.Control component={Classic.Switch} props={{value:true,onChange:change}} width={46} height={28}/>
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
    const Settings=M.mot(()=>({id})=><UI.Button testId={id} height={40}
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
