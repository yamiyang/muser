const { fixture, chromium } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch();
  try {
    const output = { browser: browser.version(), node: process.version };
    for (const syntax of ['ts', 'jsx']) {
      const { page, close } = await fixture(
        browser,
        `
    const {Column,ScrollView,Text,component,signal}=M;
    const app=M.createApp(canvas);
    const edit=signal(0),phase=signal(0);
    const Plot=component('canvas', ()=>({ctx,width,height})=>{
      ctx.beginPath();
      ctx.moveTo(0,0);
      ctx.bezierCurveTo(100,phase.value%height,200,0,width,height);
      ctx.stroke();
    });
    const Item=component(()=>({id})=>{
      const label='消息 '+id+' · '+(id===1?edit.value:0);
      return ${syntax === 'ts' ? 'M.text(label,{style:{height:24}})' : '<Text height={24}>{label}</Text>'};
    });
    const App=component(()=>()=>{
      const items=Array.from({length:2400},(_,id)=>Item({id,key:id}));
      return ${
        syntax === 'ts'
          ? 'M.column({style:{flex:1}},Plot({height:80}),M.scrollView({style:{flex:1}},...items))'
          : '<Column flex={1}><Plot height={80}/><ScrollView flex={1}>{items}</ScrollView></Column>'
      };
    });
    app.render(App());
    Object.assign(window,{app,edit,phase});
   `
      );
      const result = await page.evaluate(async () => {
        const snap = () => app.stats();
        function diff(a, b) {
          return Object.fromEntries(Object.keys(b).map((k) => [k, b[k] - a[k]]));
        }
        const before = snap();
        const samples = [];
        for (let group = 0; group < 15; group++) {
          const start = performance.now();
          for (let i = 0; i < 8; i++) {
            edit.value++;
            await app.flush();
          }
          samples.push((performance.now() - start) / 8);
        }
        const middle = snap();
        for (let frame = 0; frame < 30; frame++) {
          for (let i = 0; i < 100; i++) phase.value++;
          await app.flush();
        }
        samples.sort((a, b) => a - b);
        return {
          itemUpdateMedianMs: +samples[7].toFixed(3),
          item120: diff(before, middle),
          curve3000: diff(middle, snap()),
        };
      });
      assert.equal(result.item120.renders, 120);
      assert.equal(result.item120.layouts, 0);
      assert.equal(result.item120.draws, 0);
      assert.equal(result.curve3000.draws, 30);
      assert.equal(result.curve3000.layouts, 0);
      assert.equal(result.curve3000.renders, 0);
      output[syntax] = result;
      await close();
    }
    console.log(JSON.stringify(output, null, 2));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
