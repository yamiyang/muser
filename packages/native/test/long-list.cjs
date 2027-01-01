// Run after npm run build with node packages/native/test/long-list.cjs.
// Includes signal invalidation, commit, drawing and semantics. No vsync wait.
const { fixture, chromium } = require('./browser.cjs');
const assert = require('node:assert/strict');
async function main() {
  const browser = await chromium.launch();
  try {
    for (const count of [100, 1000, 4000]) {
      const f = await fixture(
        browser,
        `
     const {Column,Row,ScrollView,Text}=M;
     const app=M.createApp(canvas,{width:400,height:320,pixelRatio:2});
     const counter=M.signal(0),line=M.signal("stream");
     const Counter=M.component(()=>()=> <Text>{counter.value}</Text>);
     const Line=M.component(()=>()=> <Text selectable>{line.value}</Text>);
     app.render(<Column flex={1}>
       <ScrollView height={240} testId="history" maintainVisibleContentPosition followEnd>
         {Array.from({length:${count}},(_,i)=><Row key={i}><Text selectable>{i}</Text>
         <Text> Alice </Text><Text>sent </Text><Text>message </Text><Text>{i}</Text></Row>)}
         <Line key="tail"/>
       </ScrollView><Counter/>
     </Column>);
     Object.assign(window,{app,counter,line});`
      );
      try {
        const values = await f.page.evaluate(async () => {
          const sample = async (fn) => {
            const times = [];
            for (let i = 0; i < 31; i++) {
              const start = performance.now();
              for (let j = 0; j < 10; j++) {
                fn();
                await app.flush();
              }
              times.push((performance.now() - start) / 10);
            }
            times.sort((a, b) => a - b);
            return { median: +times[15].toFixed(3), p95: +times[29].toFixed(3) };
          };
          const sibling = await sample(() => counter.value++);
          const wrapping = await sample(
            () => (line.value = line.value === 'stream' ? 'stream\nnext' : 'stream')
          );
          const layouts = app.stats().layouts;
          const s = app.find('history').scrollMetrics();
          app.unmount();
          return { sibling, wrapping, layouts, pinned: s.scrollTop === s.scrollHeight - s.clientHeight };
        });
        console.log(JSON.stringify({ count, ...values }));
        assert.equal(values.pinned, true);
        assert.equal(values.layouts, 1);
      } finally {
        await f.close();
      }
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
