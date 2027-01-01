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
async function open(t, code, opts = '{}') {
  const f = await fixture(
    browser,
    `
    import {Switch} from 'motmot-ui/layers';
    const {component, Paint, Column, ScrollView, Text, Input, Button, Control}=M;
    const app=M.createApp(canvas,${opts});
    Object.assign(window,{app,events:[]});
    ${code}
  `,
    false,
    2
  );
  f.page.setDefaultTimeout(2000);
  t.after(f.close);
  return f.page;
}
test('Motmot projects a readable sibling tree and routes mouse, keyboard and named activation exactly once', async (t) => {
  const page = await open(
    t,
    `
    const Demo=component(({signal})=>{
      const n=signal(0);
      return ()=><Column flex={1}>
        <Text semantics={{role:"heading"}} height={32}>今日天气</Text>
        <Text height={32}>Count {n.value}</Text>
        <Button height={42} onClick={()=>n.value++} semantics={{shortcut:'Control+J'}}>Next</Button>
        <Button height={42} disabled onClick={()=>events.push("bad")}>Unavailable</Button>
        <Input height={40} label="Draft" value="private draft" onChange={v=>events.push(v)}/>
        <Input height={40} label="Secret" value="hidden" password onChange={()=>{}}/>
        <Column semantics={{private:true}}><Text>family only</Text></Column>
        <Paint height={24} draw={()=>events.push("draw")}/>
      </Column>
    });
    app.render(<Demo/>);
  `
  );
  const mirror = page.locator('canvas + [data-motmot-mirror]');
  const aria = await mirror.ariaSnapshot();
  assert.match(aria, /heading "今日天气"/);
  assert.match(aria, /Count 0/);
  assert.match(aria, /button "Next"/);
  assert.match(aria, /textbox "Draft"/);
  assert.doesNotMatch(aria, /private|hidden|family only|Secret/);
  const cdp = await page.context().newCDPSession(page);
  const ax = (await cdp.send('Accessibility.getFullAXTree')).nodes.filter((n) => !n.ignored);
  assert(ax.some((n) => n.role.value === 'button' && n.name.value === 'Next'));
  assert(ax.some((n) => n.role.value === 'StaticText' && n.name.value === 'Count 0'));
  const initial = await page.evaluate(() => app.snapshot());
  assert(!/private|hidden|family only|Secret/.test(JSON.stringify(initial)));
  const button = page.getByRole('button', { name: 'Next' });
  assert.equal(await button.getAttribute('aria-keyshortcuts'), 'Control+J');
  await button.click();
  await page.waitForFunction(() => app.snapshot().items.some((n) => n.name === 'Count 1'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => app.snapshot().items.some((n) => n.name === 'Count 2'));
  assert.deepEqual(
    await page.evaluate(() =>
      canvas.motmotSemantics.perform({
        version: app.snapshot().version,
        name: 'Next',
        action: 'press',
      })
    ),
    { ok: true }
  );
  await page.waitForFunction(() => app.snapshot().items.some((n) => n.name === 'Count 3'));
  await button.evaluate((el) => el.click());
  await page.waitForFunction(() => app.snapshot().items.some((n) => n.name === 'Count 4'));
  const refused = await page.evaluate(
    (version) => [
      app.perform({ version, name: 'Next', action: 'press' }),
      app.perform({
        version: app.snapshot().version,
        name: 'Unavailable',
        action: 'press',
      }),
      app.perform({
        version: app.snapshot().version,
        name: 'Next',
        action: 'constructor',
      }),
      app.perform({
        version: app.snapshot().version,
        name: 'Next',
        id: 'n3',
        action: 'press',
      }),
    ],
    initial.version
  );
  assert.deepEqual(
    refused.map((r) => r.reason),
    ['stale', 'disabled', 'unsupported', 'invalid']
  );
  await page.getByRole('textbox', { name: 'Draft' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
  assert(!JSON.stringify(await page.evaluate(() => app.snapshot())).includes('private draft'));
  assert.equal(await page.evaluate(() => events.includes('bad')), false);
});

test('virtual semantics limit reads to the visible window, refuse stale targets and clean up on unmount', async (t) => {
  const page = await open(
    t,
    `
    const row=i=><Button key={i} height={32} onClick={()=>events.push(i)}>Row {i}</Button>;
    app.render(<ScrollView testId="list" height={96}>{Array.from({length:2400},(_,i)=>row(i))}</ScrollView>);
  `
  );
  const out = await page.evaluate(() => {
    const bridge = canvas.motmotSemantics;
    const first = bridge.snapshot();
    const target = {
      version: first.version,
      id: first.items[1].id,
      action: 'press',
    };
    const exec = bridge.perform({
      version: first.version,
      id: first.items[0].id,
      action: 'scroll',
      deltaY: 96,
    });
    const second = app.snapshot();
    const old = bridge.perform(target);
    const hidden = bridge.perform({ ...target, version: second.version });
    const now = bridge.perform({
      version: second.version,
      name: 'Row 5',
      action: 'press',
    });
    const count = document.querySelectorAll('[data-motmot-id]').length;
    const frozen =
      Object.isFrozen(second) && Object.isFrozen(second.items) && Object.isFrozen(second.items[0].bounds);
    app.unmount();
    const removed = bridge.perform(target);
    const clean =
      !document.querySelector('[data-motmot-mirror]') &&
      !canvas.motmotSemantics &&
      !canvas.hasAttribute('data-motmot-semantics');
    const other = M.createApp(canvas);
    other.render(M.button('Other', { onClick: () => events.push('wrong') }));
    const reused = other.perform(target);
    other.unmount();
    return {
      a: first.items.slice(1).map((i) => i.name),
      b: second.items.slice(1).map((i) => i.name),
      exec,
      now,
      old,
      hidden,
      events,
      count,
      removed,
      reused,
      clean,
      frozen,
    };
  });
  assert.deepEqual(out.a, ['Row 0', 'Row 1', 'Row 2']);
  assert.deepEqual(out.b, ['Row 3', 'Row 4', 'Row 5']);
  assert.deepEqual(out.events, [5]);
  assert.equal(out.count, 4);
  assert(out.frozen && out.clean && out.exec.ok && out.now.ok);
  assert.deepEqual(
    [out.old.reason, out.hidden.reason, out.removed.reason, out.reused.reason],
    ['stale', 'missing', 'disposed', 'stale']
  );
});

test('keyed identity, rollback, private flags, current callbacks and duplicate names', async (t) => {
  const page = await open(
    t,
    `
    const render=(keys,n)=>app.render(<Column>
      {keys.map(k=><Button key={k} height={40} onClick={()=>events.push([k,n])}>Repeat</Button>)}
    </Column>);
    window.render=render;
    render([1,2],1);
  `
  );
  const out = await page.evaluate(() => {
    const before = app.snapshot();
    const ambiguous = app.perform({
      version: before.version,
      name: 'Repeat',
      action: 'press',
    });
    const first = document.querySelector('[data-motmot-id]');
    let error = false;
    try {
      render([3, 3], 2);
    } catch {
      error = true;
    }
    const retained = app.snapshot() === before;
    render([2, 1], 3);
    const after = app.snapshot();
    const stable =
      first === document.querySelectorAll('[data-motmot-id]')[1] && after.items[1].id === before.items[0].id;
    first.click();
    const content = (secret) =>
      M.text('redacted', {
        style: { height: 30 },
        semantics: { private: secret },
      });
    app.render(content(false));
    const publicText = app.snapshot().items[0].name;
    app.render(content(true));
    const hidden = app.snapshot().items.length;
    first.click();
    return { publicText, hidden, error, retained, stable, events, ambiguous };
  });
  assert(out.stable && out.retained && out.error);
  assert.equal(out.ambiguous.reason, 'ambiguous');
  assert.deepEqual(out.events, [[1, 3]]);
  assert.deepEqual([out.publicText, out.hidden], ['redacted', 0]);
});
test('silent painter frames do no mirror work and never rerun business code for a snapshot', async (t) => {
  const page = await open(
    t,
    `
    const tick=M.signal(0);
    window.tick=tick;
    app.render(<Column><Text height={32}>Plot</Text>
      <Paint height={44} semantics={{role:'img',name:'Sales'}} draw={()=>events.push(tick.value)}/>
      <Control component={Switch} width={44} height={30} semantics={{name:'Auto'}} props={{value:true,onChange:v=>events.push(v)}}/>
    </Column>);
  `
  );
  const data = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = document.querySelector('[data-motmot-mirror]');
    let writes = 0;
    const observer = new MutationObserver((list) => (writes += list.length));
    observer.observe(el, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    const stats = app.stats(),
      before = app.snapshot();
    const noWork = JSON.stringify(stats) === JSON.stringify(app.stats());
    tick.value++;
    await app.flush();
    const after = app.snapshot();
    const stable = before === after;
    const toggle = after.items.find((i) => i.role === 'switch');
    const pressed = app.perform({
      id: toggle.id,
      version: after.version,
      action: 'press',
    });
    observer.disconnect();
    return {
      events,
      stable,
      writes,
      noWork,
      pressed,
      checked: toggle.checked,
      items: after.items.map((i) => i.name),
    };
  });
  assert.deepEqual(data, {
    events: [0, 1, false],
    stable: true,
    writes: 0,
    noWork: true,
    pressed: { ok: true },
    checked: true,
    items: ['Plot', 'Sales', 'Auto'],
  });
});
test('DOM can be disabled without losing app-local snapshot access', async (t) => {
  const page = await open(t, `app.render(M.text("Local")); `, '{semantics:false}');
  assert.deepEqual(
    await page.evaluate(() => [
      app.snapshot().items[0].name,
      !!canvas.motmotSemantics,
      !!document.querySelector('[data-motmot-mirror]'),
    ]),
    ['Local', false, false]
  );
});

test('IME reuses one accessible textbox, disabled or covered targets cannot be invoked', async (t) => {
  const p = await open(
    t,
    `
    const render=()=>app.render(<Column flex={1}>
      <Input height={40} label="Chat" value="" onChange={()=>{}}/>
      <Button height={42} onClick={()=>events.push("back")}>Behind</Button>
      <Button height={42} position="absolute" top={40} left={0} width={400} onClick={()=>events.push("front")}>Front</Button>
    </Column>);
    render();
  `
  );
  const field = p.getByRole('textbox', { name: 'Chat' });
  await field.click();
  assert.equal(await field.count(), 1);
  await p.keyboard.press('Escape');
  assert.equal(await field.count(), 1);
  assert.deepEqual(
    await p.evaluate(() => {
      const { version } = app.snapshot();
      const click = (name) => app.perform({ name, action: 'press', version });
      const covered = click('Behind');
      const top = click('Front');
      canvas.style.display = 'none';
      const hidden = click('Front');
      return { covered, top, hidden, events };
    }),
    {
      covered: { ok: false, reason: 'unsupported' },
      top: { ok: true },
      hidden: { ok: false, reason: 'unavailable' },
      events: ['front'],
    }
  );
});
test('low-level projection commits atomically and supports keyboard, escaped strings and host-owned hit testing', async (t) => {
  const page = await open(
    t,
    `
    app.unmount();
    const host=M.createSemantics(canvas,{name:'test',pointer:'host'});
    const text={id:'label',role:'text',name:'<b data-injected>Hi</b>'};
    const send={id:'send',role:'button',name:'Send',press:()=>events.push('v1')};
    host.commit([text,send],{width:400,height:320});
    Object.assign(window,{host,send,text});
  `
  );
  const out = await page.evaluate(() => {
    const escaped = !host.root.querySelector('b');
    const first = host.snapshot();
    let error = false;
    try {
      host.commit([text, text]);
    } catch {
      error = true;
    }
    const atomic = host.snapshot() === first;
    const button = host.root.querySelector('button');
    button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    button.click();
    host.commit([text, { ...send, press: () => events.push('v2') }]);
    button.click();
    host.destroy();
    button.click();
    return { escaped, error, atomic, events };
  });
  assert.deepEqual(out, {
    escaped: true,
    error: true,
    atomic: true,
    events: ['v1', 'v2'],
  });
});

test('an agent can discover, edit and submit a message by name with one real keyboard channel', async (t) => {
  const page = await open(
    t,
    `
    const Chat=component(({signal})=>{
      const draft=signal(''), sent=signal('');
      return ()=><Column flex={1}>
        <Text height={32}>{sent.value || "开始对话"}</Text>
        <Input height={40} label="消息" value={draft.value} onChange={v=>draft.value=v}/>
        <Button height={40} disabled={!draft.value} onClick={()=>{
          sent.value=draft.value;
          draft.value="";
        }}>发送</Button>
      </Column>
    });
    app.render(<Chat/>);
  `
  );
  const surface = page.locator('canvas[data-motmot-semantics]');
  const read = () => surface.evaluate((el) => el.motmotSemantics.snapshot());
  const act = (request) => surface.evaluate((el, req) => el.motmotSemantics.perform(req), request);
  const before = await read();
  const field = before.items.find((n) => n.role === 'textbox' && n.name === '消息');
  assert.deepEqual(field.actions, ['focus']);
  assert((await act({ version: before.version, name: field.name, action: 'focus' })).ok);
  assert.equal(await page.getByRole('textbox', { name: '消息' }).count(), 1);
  assert.equal(await page.locator('textarea:focus').count(), 1);
  await page.keyboard.insertText('你好，Motmot');
  const ready = await read();
  assert(!JSON.stringify(ready).includes('你好，Motmot'));
  const send = ready.items.find((n) => n.role === 'button' && n.name === '发送');
  assert(send.actions.includes('press'));
  assert((await act({ version: ready.version, id: send.id, action: 'press' })).ok);
  await page.waitForFunction(() =>
    document
      .querySelector('canvas')
      .motmotSemantics.snapshot()
      .items.some((n) => n.role === 'text' && n.name === '你好，Motmot')
  );
  assert.equal((await read()).items.find((n) => n.name === '发送').disabled, true);
  assert.equal(await page.locator('textarea').count(), 0);
});

test('Tab uses the original canvas traversal without duplicate stops at the mirror', async (t) => {
  const page = await open(
    t,
    `
    const before=document.createElement('button'), after=document.createElement('button');
    before.id='before'; after.id='after';
    canvas.before(before); canvas.after(after);
    app.render(<Column flex={1}>
      <Input height={40} label="消息" value="" onChange={()=>{}}/>
      <Button height={40} onClick={()=>events.push("click")}>发送</Button>
    </Column>);
    before.focus();
  `
  );
  const focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
  await page.keyboard.press('Tab');
  assert.equal(await focus(), 'CANVAS');
  await page.keyboard.press('Tab');
  assert.equal(await focus(), 'TEXTAREA');
  await page.keyboard.press('Tab');
  assert.equal(await focus(), 'CANVAS');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => events), ['click']);
  await page.keyboard.press('Tab');
  assert.equal(await focus(), 'after');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focus(), 'CANVAS');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => events), ['click', 'click']);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focus(), 'TEXTAREA');
  assert.equal(await page.locator('[data-motmot-mirror] [tabindex="0"]').count(), 0);
});

test('a custom painter preserves physical pointer capture and explicit semantic activation', async (t) => {
  const page = await open(
    t,
    `
    app.render(<Column><Paint height={40}
      semantics={{role:'button',name:'Chart',onPress:()=>events.push('semantic')}}
      draw={()=>{}} onClick={()=>events.push('click')}
      onPointerDown={()=>events.push('down')} onPointerUp={()=>events.push('up')}/>
    </Column>);
  `
  );
  await page.mouse.move(12, 12);
  await page.mouse.down();
  await page.mouse.move(12, 140);
  await page.mouse.up();
  await page.mouse.click(12, 12);
  await page.getByRole('button', { name: 'Chart' }).evaluate((el) => el.click());
  assert.deepEqual(await page.evaluate(() => events), ['down', 'up', 'down', 'up', 'click', 'semantic']);
});

test('native button hover, IME drag selection and Select toggle survive mirrored labels', async (t) => {
  const page = await open(
    t,
    `
    import { Select } from 'motmot-ui/layers';
    app.render(<Column flex={1}>
      <Button height={40} onClick={()=>events.push("click")}>Hover</Button>
      <Input height={40} label="Edit" value="abcdefghijk" onChange={()=>{}}/>
      <Control component={Select} height={40} width={200}
        props={{value:"a",options:["a","b"],onChange:()=>{}}}/>
    </Column>);
  `
  );
  await page.mouse.move(20, 20);
  await page.waitForFunction(() => canvas.style.cursor === 'pointer');
  await page.mouse.move(14, 60);
  await page.mouse.down();
  await page.mouse.move(80, 60, { steps: 4 });
  await page.mouse.up();
  assert(
    await page.evaluate(() => document.activeElement.selectionEnd > document.activeElement.selectionStart)
  );
  await page.mouse.click(15, 100);
  await page.waitForFunction(() => document.querySelectorAll('canvas').length === 2);
  await page.mouse.click(15, 100);
  await page.waitForFunction(() => document.querySelectorAll('canvas').length === 1);
  assert.deepEqual(await page.evaluate(() => events), []);
});

test('one-row scroll moves no surviving semantic elements', async (t) => {
  const page = await open(
    t,
    `
    app.render(<ScrollView testId="list" height={96}>
      {Array.from({length:100},(_,i)=><Text key={i} height={32}>Row {i}</Text>)}
    </ScrollView>);
  `
  );
  const observed = await page.evaluate(() => {
    const mirror = document.querySelector('[data-motmot-mirror]');
    const before = Array.from(mirror.querySelectorAll('p'));
    const observer = new MutationObserver(() => {});
    observer.observe(mirror, { childList: true });
    app.find('list').scrollTo(32);
    const records = observer.takeRecords();
    observer.disconnect();
    const after = Array.from(mirror.querySelectorAll('p'));
    return {
      reused: after[0] === before[1] && after[1] === before[2],
      removed: records.flatMap((r) => Array.from(r.removedNodes, (n) => n.textContent)),
      added: records.flatMap((r) => Array.from(r.addedNodes, (n) => n.textContent)),
    };
  });
  assert.deepEqual(observed, { reused: true, removed: ['Row 0'], added: ['Row 3'] });
});

test('scroll actions respect combined occluders, narrow exposed areas and nested scroll ownership', async (t) => {
  const page = await open(
    t,
    `
    window.cover=(full)=>app.render(<Column flex={1}>
      <ScrollView testId="outer" height={170} semantics={{ name: "Outer" }}>
        <ScrollView testId="inner" height={100} semantics={{ name: "Inner" }}>
          {Array.from({length:20},(_,i)=><Text key={i} height={32}>Item {i}</Text>)}
        </ScrollView>
        <Text height={300}>End</Text>
      </ScrollView>
      <Button position="absolute" left={0} top={0} width={260} height={100} onClick={()=>{}}>First</Button>
      <Button position="absolute" left={full ? 260 : 262} top={0} width={140} height={100} onClick={()=>{}}>Second</Button>
    </Column>);
    cover(true);
  `
  );
  const out = await page.evaluate(() => {
    const move = (name) =>
      app.perform({ name, version: app.snapshot().version, action: 'scroll', deltaY: 25 });
    const full = move('Inner');
    cover(false);
    const partial = move('Inner');
    const first = ['inner', 'outer'].map((key) => app.find(key).scrollMetrics().scrollTop);
    const parent = move('Outer');
    const second = ['inner', 'outer'].map((key) => app.find(key).scrollMetrics().scrollTop);
    cover(true);
    const shifted = move('Inner');
    return { full, partial, first, parent, second, shifted };
  });
  assert.deepEqual(out, {
    full: { ok: false, reason: 'unsupported' },
    partial: { ok: true },
    first: [25, 0],
    parent: { ok: true },
    second: [25, 25],
    shifted: { ok: false, reason: 'unsupported' },
  });
});

test('touch scrolling continues after its mirror target leaves the window, with AT and mouse preserved', async (t) => {
  const page = await open(
    t,
    `
    app.render(<Column flex={1}>
      <Text height={120}>Top</Text>
      <ScrollView testId="list" height={128}>
        {Array.from({length:45},(_,i)=><Button key={i} height={32} onClick={()=>events.push(i)}>Row {i}</Button>)}
      </ScrollView>
    </Column>);
    for(const name of ['touchstart','touchmove','touchend'])
      canvas.addEventListener(name,()=>events.push(name));
  `
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const finger = (type, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 40, y, id: 1 }] : [] });
  const target = page.getByRole('button', { name: 'Row 1', exact: true });
  await target.waitFor();
  assert.equal(await page.evaluate(() => document.elementFromPoint(40, 181).textContent), 'Row 1');
  await finger('touchStart', 181);
  await finger('touchMove', 107);
  await target.waitFor({ state: 'detached' });
  const top = () => page.evaluate(() => app.find('list').scrollMetrics().scrollTop);
  const initial = await top();
  await finger('touchMove', 49);
  await finger('touchEnd');
  assert((await top()) > initial + 45);
  assert.deepEqual(await page.evaluate(() => events), ['touchstart', 'touchmove', 'touchmove', 'touchend']);
  await page.evaluate(() => app.find('list').scrollTo(0));
  await target.click();
  await target.evaluate((el) => el.click());
  assert.deepEqual(await page.evaluate(() => events.slice(4)), [1, 1]);
});
