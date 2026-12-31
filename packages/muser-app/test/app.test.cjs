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
async function open(t, code = '', react = false, dpr = 1) {
  const f = await fixture(browser, code, react, dpr);
  t.after(f.close);
  return f.page;
}
const native = `
  const app=M.createApp(canvas);
  const build=(ids)=>M.column({style:{flex:1,backgroundColor:'#fff'}},
    M.scrollView({testId:'log',style:{flex:1},maintainVisibleContentPosition:true,followEnd:4},
      ...ids.map(key=>M.text('Message '+key,{key,testId:'t'+key,selectable:true,style:{height:24,lineHeight:24}}))),
    M.row({style:{height:80}},M.textarea({testId:'message',value:'',onChange(){},style:{flex:1}}),
      M.button('Send',{testId:'send',style:{width:80},onClick(){}})));
  Object.assign(window,{app,build});
`;
test('viewport work is bounded and keyed anchors survive prepend, deletion, and resize', async (t) => {
  const page = await open(t, native);
  const data = await page.evaluate(() => {
    const ids = Array.from({ length: 2400 }, (_, i) => i);
    app.render(build(ids));
    const log = app.find('log'),
      first = app.stats(),
      end = log.scrollMetrics(),
      initial = canvas.toDataURL();
    log.scrollTo(2400);
    const anchor = app.find('t100'),
      at = anchor.measure(),
      scrolled = app.stats();
    app.render(build([-2, -1, ...ids]));
    const after = log.scrollMetrics(),
      same = anchor === app.find('t100') && anchor.measure().y === at.y,
      update = app.stats();
    app.render(build(ids.filter((i) => i !== 100)));
    const next = app.find('t101').measure();
    app.resize(380, 300, 2);
    return {
      end,
      first,
      initialDraw: initial.length,
      at,
      scrolled,
      after,
      same,
      update,
      next,
      removed: anchor.measure(),
      size: [canvas.width, canvas.height],
      box: app.find('log').measure(),
    };
  });
  assert.deepEqual(data.end, { clientHeight: 240, scrollTop: 57360, scrollHeight: 57600 });
  assert.equal(data.at.y, 0);
  assert.equal(data.after.scrollTop, 2448);
  assert.equal(data.same, true);
  assert.equal(data.next.y, 24);
  assert.equal(data.removed, null);
  assert.equal(data.scrolled.layouts, data.first.layouts);
  assert.equal(data.first.measured, 10);
  assert.equal(data.scrolled.measured - data.first.measured, 10);
  assert.equal(data.update.measured - data.scrolled.measured, 0);
  assert.equal(data.scrolled.paintedText - data.first.paintedText, 10);
  assert.ok(data.scrolled.visited - data.first.visited <= 16);
  assert.deepEqual(data.size, [760, 600]);
  assert.deepEqual(data.box, { x: 0, y: 0, width: 380, height: 220 });
});
test('real wheel, cross-paragraph selection, copy and select all, with editor outside scope', async (t) => {
  const page = await open(t, native);
  await page.evaluate(() => {
    app.render(build(Array.from({ length: 20 }, (_, i) => i)));
    app.find('log').scrollTo(0);
  });
  await page.mouse.move(0, 12);
  await page.mouse.down();
  await page.mouse.move(220, 60, { steps: 6 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => app.selectedText()), 'Message 0\nMessage 1\nMessage 2');
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    canvas.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, cancelable: true }));
    return data.getData('text/plain');
  });
  assert.equal(copied, 'Message 0\nMessage 1\nMessage 2');
  await page.keyboard.press('Control+a');
  assert.equal(await page.evaluate(() => app.selectedText().split('\n').length), 20);
  await page.keyboard.press('Escape');
  await page.mouse.wheel(0, 96);
  await page.waitForFunction(() => app.find('log').scrollMetrics().scrollTop === 96, null, { timeout: 1800 });
  assert.equal(await page.evaluate(() => app.selectedText()), '');
});
test('native and React produce the same pixels, keyboard input, refs and lifecycle at DPR 2', async (t) => {
  const page = await open(t, native, true, 2);
  const reference = await page.evaluate(() => {
    app.render(build([1, 2, 3]));
    const png = canvas.toDataURL();
    app.unmount();
    return png;
  });
  const { bundle } = require('./browser.cjs');
  await page.addScriptTag({
    content: await bundle(
      `
   import {useState,useRef,useLayoutEffect} from 'react';
   import {createRoot,Column,Row,Text,ScrollView,Button,Textarea} from 'muser-app/react';
   const errors=[];
   const root=createRoot(canvas,{onError:e=>{errors.push(e.message);console.error(e);}});
   window.sent=[];window.cleanups=0;
   function Chat(){
     const ref=useRef(null),[value,set]=useState('');
     function send(){window.sent.push(value);set('');}
     useLayoutEffect(()=>{window.editor=ref.current;return ()=>window.cleanups++;},[]);
     return <Column style={{flex:1,backgroundColor:'#fff'}}>
       <ScrollView testId="log" style={{flex:1}} maintainVisibleContentPosition followEnd={4}>
        {[1,2,3].map(key=><Text key={key} testId={'t'+key} selectable style={{height:24,lineHeight:24}}>Message {key}</Text>)}
       </ScrollView>
       <Row style={{height:80}}>
         <Textarea ref={ref} testId="message" value={value} onChange={set} submitOnEnter onSubmit={send} style={{flex:1}}/>
         <Button testId="send" style={{width:80}} onClick={send}>Send</Button>
       </Row>
     </Column>;
   }
   window.root=root;
   root.render(<Chat/>);
 `,
      true
    ),
  });
  await page.waitForFunction(() => !!window.editor, null, { timeout: 2000 });
  assert.ok(await page.evaluate((png) => canvas.toDataURL() === png, reference));
  assert.deepEqual(await page.evaluate(() => editor.measure()), { x: 0, y: 240, width: 320, height: 80 });
  assert.equal(await page.evaluate(() => editor.focus()), true);
  await page.keyboard.insertText('你好');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('世界');
  await page.waitForFunction(() => document.activeElement.value === '你好\n世界', null, { timeout: 1500 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => sent.length === 1, null, { timeout: 1500 });
  assert.deepEqual(await page.evaluate(() => sent), ['你好\n世界']);
  await page.keyboard.insertText('later');
  await page.evaluate(() => editor.select(1, 4));
  assert.equal(await page.evaluate(() => document.activeElement.selectionEnd), 4);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => sent), ['你好\n世界', 'later']);
  assert.deepEqual(
    await page.evaluate(() => {
      root.unmount();
      root.unmount();
      return [
        editor.mounted,
        editor.focus(),
        editor.measure(),
        cleanups,
        document.querySelectorAll('textarea').length,
      ];
    }),
    [false, false, null, 1, 0]
  );
});

test('stateful custom leaves survive keyed moves and culling; stale props, refs and actions do not', async (t) => {
  const page = await open(t);
  const data = await page.evaluate(async () => {
    const app = M.createApp(canvas);
    const events = [],
      instances = new Map();
    class Tile extends Base {
      state = { value: 0 };
      created() {
        events.push('create ' + this.props.id);
        instances.set(this.props.id, this);
      }
      destroyed() {
        events.push('destroy ' + this.props.id);
      }
      render() {
        return (b) => {
          b.rect([0, 0, 40, 40], {
            fillStyle: this.props.tint ?? (this.state.value ? '#ff0000' : '#0000ff'),
          });
        };
      }
    }
    const paint = (keys, tint) =>
      app.render(
        M.scrollView(
          { testId: 'list', style: { height: 80 } },
          ...keys.map((key) =>
            M.control(
              Tile,
              { id: key, ...(tint ? { tint } : {}) },
              {
                key,
                testId: key,
                style: { height: 40 },
                onMount() {
                  events.push('mount ' + key);
                  return () => events.push('remove ' + key);
                },
              }
            )
          )
        )
      );
    paint(['a', 'b', 'c'], '#00ff00');
    const a = app.find('a'),
      el = instances.get('a'),
      ctx = canvas.getContext('2d');
    const pixel = (y) => [...ctx.getImageData(5, y, 1, 1).data];
    const initial = pixel(5);
    await el.setState({ value: 1 });
    paint(['b', 'a', 'c']);
    const red = pixel(45);
    paint(['b', 'c', 'a']);
    const offscreen = a.measure();
    a.scrollIntoView();
    const after = pixel(45),
      same = app.find('a') === a && instances.get('a') === el;
    paint(['c', 'b']);
    await el.setState({ value: 0 });
    const removed = [a.mounted, a.focus(), a.scrollIntoView(), el.disposed];
    app.unmount();
    app.unmount();
    return { initial, red, offscreen, after, same, removed, events };
  });
  assert.deepEqual(data.initial, [0, 255, 0, 255]);
  assert.deepEqual(data.red, [255, 0, 0, 255]);
  assert.equal(data.offscreen.y, 80);
  assert.deepEqual(data.after, data.red);
  assert.equal(data.same, true);
  assert.deepEqual(data.removed, [false, false, false, true]);
  for (const key of ['a', 'b', 'c'])
    for (const name of ['mount', 'create', 'destroy', 'remove'])
      assert.equal(data.events.filter((v) => v === name + ' ' + key).length, 1, data.events.toString());
});
test('bad drafts leave committed tree intact; throwing cleanups do not orphan siblings or old handlers', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(() => {
    const events = [],
      app = M.createApp(canvas, { onError: (e) => events.push(e.message) });
    const one = M.button('ok', {
      key: '1',
      testId: 'ok',
      onClick() {},
      ref: (h) => events.push(h ? 'ref' : 'detach'),
      onMount: () => () => {
        throw Error('cleanup failed');
      },
    });
    const two = M.text('hello', { key: '2', onMount: () => () => events.push('clean') });
    app.render(one, two);
    const live = app.find('ok'),
      before = canvas.toDataURL();
    for (const next of [
      [one, one],
      [
        one,
        M.control(
          Base,
          {},
          {
            measure: () => {
              throw Error('measure failed');
            },
          }
        ),
      ],
    ]) {
      try {
        app.render(...next);
      } catch (e) {
        events.push(e.message);
      }
    }
    const intact = live === app.find('ok') && live.mounted && canvas.toDataURL() === before;
    app.unmount();
    app.unmount();
    M.createApp(canvas).unmount();
    return { events, intact };
  });
  assert.equal(result.intact, true);
  assert.deepEqual(result.events, [
    'ref',
    'Duplicate sibling key: 1',
    'measure failed',
    'clean',
    'detach',
    'cleanup failed',
  ]);
});
test('bound stores coalesce functional edits and stop rendering immediately on dispose', async (t) => {
  const page = await open(t, native);
  const result = await page.evaluate(async () => {
    const store = M.createStore(0),
      seen = [];
    app.bind(store, (n) => {
      seen.push(n);
      return build([n]);
    });
    for (let i = 0; i < 100; i++) store.update((n) => n + 1);
    await Promise.resolve();
    store.update((n) => n + 1);
    app.unmount();
    await Promise.resolve();
    store.update((n) => n + 1);
    return [seen, store.get(), app.stats().frames];
  });
  assert.deepEqual(result, [[0, 100], 102, 2]);
});
test('native controlled typing is lossless, a hidden editor cannot continue to receive input', async (t) => {
  const page = await open(
    t,
    `
   const app=M.createApp(canvas), draft=M.createStore('');
   app.bind(draft,value=>M.scrollView({style:{height:100},testId:'log'},
     M.textarea({testId:'editor',value,onChange:v=>draft.update(()=>v)}),
     M.text('next',{style:{height:140}})));
   app.find('editor').focus();
   Object.assign(window,{app,draft,old:document.activeElement});
 `
  );
  await page.keyboard.insertText('第一行');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('第二行');
  const values = await page.evaluate(() => {
    const value = draft.get();
    app.find('log').scrollToEnd();
    old.value = 'stale';
    old.dispatchEvent(new InputEvent('input'));
    return [value, draft.get(), old.isConnected, app.find('editor').mounted];
  });
  assert.deepEqual(values, ['第一行\n第二行', '第一行\n第二行', false, true]);
});
test('React custom component replacement reattaches ref even with an unchanged outer key', async (t) => {
  const page = await open(
    t,
    `
   import {createRoot,Control} from 'muser-app/react';
   const root=createRoot(canvas), ref={current:null},events=[];
   class A extends Element {render(){return b=>b.rect([0,0,20,20],{fillStyle:'red'});}destroyed(){events.push('A');}}
   class B extends A {destroyed(){events.push('B');}}
   const render=component=>root.render(<Control component={component} props={{}} style={{height:24}} ref={ref}/>);
   Object.assign(window,{root,ref,events,swap:()=>render(B)});
   render(A);
 `,
    true
  );
  await page.waitForFunction(() => !!ref.current, null, { timeout: 1800 });
  await page.evaluate(() => {
    window.a = ref.current;
    swap();
  });
  await page.waitForFunction(() => ref.current !== a && ref.current?.mounted, null, { timeout: 1800 });
  assert.deepEqual(
    await page.evaluate(() => {
      root.unmount();
      return [a.mounted, ref.current, events];
    }),
    [false, null, ['A', 'B']]
  );
});

test('queued store errors propagate and a later valid edit recovers', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    const errors = [],
      app = M.createApp(canvas, { onError: (e) => errors.push(e.message) });
    const store = M.createStore('ok');
    app.bind(store, (value) =>
      M.column({}, M.text(value, { key: 1, testId: value }), value === 'bad' && M.text('dup', { key: 1 }))
    );
    store.update(() => 'bad');
    await Promise.resolve();
    const retained = app.find('ok')?.mounted;
    store.update(() => 'valid');
    await Promise.resolve();
    return [errors, retained, app.find('valid')?.mounted];
  });
  assert.deepEqual(result, [['Duplicate sibling key: 1'], true, true]);
});
test('an invalid React commit cannot dispatch clicks through the previous tree', async (t) => {
  const page = await open(
    t,
    `
   import {createRoot,Button,Text,Column} from 'muser-app/react';
   window.clicked=0;
   window.problems=[];
   window.root=createRoot(canvas,{onError:e=>problems.push(e.message)});
   root.render(<Button testId="old" onClick={()=>window.clicked++}>Old</Button>);
   window.replace=()=>root.render(<Column><Text testId="dup">1</Text><Text testId="dup">2</Text></Column>);
 `,
    true
  );
  await page.waitForFunction(() => !!root.find('old'), null, { timeout: 2000 });
  await page.evaluate(() => window.replace());
  await page.waitForFunction(() => problems.length > 0, null, { timeout: 2000 });
  await page.mouse.click(12, 12);
  assert.deepEqual(await page.evaluate(() => [problems, clicked, root.find('old')]), [
    ['Duplicate testId: dup'],
    0,
    null,
  ]);
});
test('Tab reveals a logical stop in both directions and skips disabled items', async (t) => {
  const page = await open(
    t,
    `
   const app=M.createApp(canvas);
   const events=[];
   app.render(M.scrollView({style:{height:40},testId:'list'},
     M.input({testId:'a',value:'',onChange(){}}),
     M.button('disabled',{disabled:true,onClick(){events.push('wrong');}}),
     M.button('last',{onClick(){events.push('last');}})));
   app.find('a').focus();
   Object.assign(window,{app,events});
 `
  );
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [app.find('list').scrollMetrics().scrollTop, events]), [
    80,
    ['last'],
  ]);
  await page.keyboard.press('Shift+Tab');
  assert.deepEqual(
    await page.evaluate(() => [app.find('list').scrollMetrics().scrollTop, document.activeElement.tagName]),
    [0, 'TEXTAREA']
  );
});
test('hidden custom elements keep current props and cleanup without another paint', async (t) => {
  const page = await open(t);
  assert.deepEqual(
    await page.evaluate(() => {
      const events = [],
        app = M.createApp(canvas);
      let tile;
      class Tile extends Base {
        created() {
          tile = this;
        }
        destroyed() {
          events.push('destroy ' + this.props.v);
        }
        render() {
          return () => events.push('draw ' + this.props.v);
        }
      }
      const paint = (v) =>
        app.render(
          M.scrollView(
            { style: { height: 40 }, testId: 'list' },
            M.control(
              Tile,
              { v, fire: () => events.push('event ' + v) },
              { key: 'tile', style: { height: 40 } }
            ),
            M.text('next', { style: { height: 40 } })
          )
        );
      paint(1);
      app.find('list').scrollToEnd();
      paint(2);
      tile.props.fire();
      app.find('list').scrollTo(0);
      app.unmount();
      return events;
    }),
    ['draw 1', 'event 2', 'draw 2', 'destroy 2']
  );
});
test('fully clipped input loses its native session while ancestor remains visible', async (t) => {
  const page = await open(t);
  assert.deepEqual(
    await page.evaluate(() => {
      let fired = 0;
      const app = M.createApp(canvas);
      app.render(
        M.scrollView(
          { style: { height: 40 }, testId: 'list' },
          M.column(
            { style: { height: 160 } },
            M.input({
              testId: 'editor',
              value: '',
              onChange() {
                fired++;
              },
            }),
            M.text('filler', { style: { height: 120 } })
          )
        )
      );
      app.find('editor').focus();
      const old = document.activeElement;
      app.find('list').scrollToEnd();
      old.dispatchEvent(new InputEvent('input'));
      return [old.tagName, old.isConnected, fired];
    }),
    ['TEXTAREA', false, 0]
  );
});
test('a lazy paint failure clears event delivery and leaves the canvas reusable', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(() => {
    let clicks = 0,
      error;
    const app = M.createApp(canvas);
    class Bad extends Base {
      render() {
        return () => {
          throw Error('bad paint');
        };
      }
    }
    app.render(
      M.scrollView(
        { testId: 'log', style: { height: 40 } },
        M.button('old', { testId: 'old', onClick: () => clicks++ }),
        M.control(Bad, {}, { style: { height: 40 } })
      )
    );
    const old = app.find('old');
    try {
      app.find('log').scrollToEnd();
    } catch (e) {
      error = e.message;
    }
    canvas.dispatchEvent(new MouseEvent('click', { clientX: 5, clientY: 5 }));
    M.createApp(canvas).unmount();
    return [clicks, error, old.mounted];
  });
  assert.deepEqual(result, [0, 'bad paint', false]);
});
test('React layout-effect unmount cannot publish a deferred commit', async (t) => {
  const page = await open(
    t,
    `
   import {useLayoutEffect} from 'react';
   import {createRoot,Button} from 'muser-app/react';
   const root=createRoot(canvas);
   window.events=[];
   function Closing(){
     useLayoutEffect(()=>{root.unmount();return ()=>events.push('cleanup');},[]);
     return <Button onClick={()=>events.push('click')}>Close</Button>;
   }
   root.render(<Closing/>);
 `,
    true
  );
  await page.waitForFunction(() => events.length > 0, null, { timeout: 1800 });
  await page.mouse.click(20, 20);
  assert.deepEqual(await page.evaluate(() => events), ['cleanup']);
});
