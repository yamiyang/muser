const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ts = require('typescript');
const { build } = require('esbuild');
const M = require('motmot');
const { jsx, jsxs } = require('motmot/jsx-runtime');
const { jsxDEV } = require('motmot/jsx-dev-runtime');

test('plain TypeScript factories and JSX produce equivalent native declarations', () => {
  const input = Object.freeze({ width: 100, padding: 4, backgroundColor: '#add' });
  const change = () => {};
  const click = () => {};
  const node = jsxs(M.Column, {
    width: 120,
    gap: 6,
    style: input,
    children: [
      jsx(M.Row, {
        children: [
          jsx(M.Text, { children: ['Units ', 0, [null, false, 2]], fontWeight: 500 }, 0),
          jsx(M.Button, { children: 'OK', onClick: click, disabled: true }),
        ],
      }),
      jsx(M.ScrollView, {
        followEnd: 4,
        flex: 1,
        children: [false, null, 'row', [undefined, 0, [M.text('native')]]],
      }),
      M.Input({ value: '', onChange: change, testId: 'plain' }),
      jsxDEV(M.Textarea, { value: 'hello', onChange: change, height: 80 }, 'draft', false, {}, null),
    ],
  });
  assert.deepEqual(
    node,
    M.column(
      { style: { width: 120, gap: 6, padding: 4, backgroundColor: '#add' } },
      M.row(
        {},
        M.text('Units 02', { key: 0, style: { fontWeight: 500 } }),
        M.button('OK', { onClick: click, disabled: true })
      ),
      M.scrollView({ followEnd: 4, style: { flex: 1 } }, M.text('row'), M.text('0'), M.text('native')),
      M.input({ value: '', onChange: change, testId: 'plain' }),
      M.textarea({ key: 'draft', value: 'hello', onChange: change, style: { height: 80 } })
    )
  );
  assert.equal(input.width, 100);
});

test('fragments preserve sibling order and keys; unforwarded keys leave shared nodes intact', () => {
  const shared = Object.freeze(M.text('shared'));
  const Badge = () => shared;
  const group = M.Fragment({ key: 0, children: M.text('group') });
  const node = M.Row({
    children: [
      M.Fragment({ children: [M.text('one'), M.Fragment({ children: 'two' })] }),
      jsx(Badge, {}, 0),
      M.createElement(Badge, { key: 'new' }),
      group,
    ],
  });
  assert.deepEqual(node.children, [
    M.text('one'),
    M.text('two'),
    M.text('shared', { key: 0 }),
    M.text('shared', { key: 'new' }),
    M.view({ key: 0 }, M.text('group')),
  ]);
  assert.equal(shared.props.key, undefined);
  assert.throws(() => jsx('div', {}), /Unsupported native Motmot tag <div>/);
  assert.throws(() => jsx(() => null, {}), /native node/);
  assert.throws(() => jsx(M.Text, { children: M.View({}) }), /text children/);
  assert.throws(() => jsx(M.Column, { children: [{}] }), /Motmot node/);
});

const source = `
  import { mot, Paint, Column, Row, View, ScrollView, Text, Button, Input,
    Textarea, Control, text, row, type Node } from 'motmot';
  import { Element } from 'motmot/core';
  import { Slider, Select, Switch, Typography } from 'motmot-ui/native';
  const settings = <Column>
    <Slider value={1} onChange={value => value.toFixed()}/>
    <Select options={['A','B']} value="A" onChange={value => value.toUpperCase()}/>
    <Switch value={false} onChange={value => !value}/>
    <Typography text="Hello" maxLines={1}/>
  </Column>;
  // @ts-expect-error Controlled sliders require a number.
  const invalidSlider = <Slider value="1" onChange={() => {}}/>;
  class Tile extends Element<{ name: string }> { render() { return () => {}; } }
  const Dot = mot<{ tint: string }>('canvas', () => ({ctx, props, width, height}) => {
    ctx.fillStyle = props.tint;
    ctx.fillRect(0, 0, width, height);
  });
  const Badge = mot<{ value: number }>(({signal, computed, ref}) => {
    const n = signal(0), read = computed(() => n.value + 1), input = ref();
    return p => <Column gap={4} padding={8} style={{width:'100%'}}>
      <Row><Text>{p.value} / {read.value}</Text>
        <Button onClick={() => { n.value++; }}>Add</Button></Row>
      <Input value="" onChange={v => v.trim()} ref={input}/>
      <Textarea value="" onChange={v => v.trim()} />
      <Dot width={8} height={8} tint="red"/>
      {Dot({width:9,height:9,tint:'green'})}
      <Paint width={12} height={12} render={({ctx}) => ctx.fillRect(0,0,12,12)}/>
      {Paint({width:12, height:12, render:({ctx}) => ctx.fillRect(0,0,12,12)})}
      <Paint width={12} height={12} draw={({ctx}) => ctx.clearRect(0,0,12,12)}/>
      <Control component={Tile} props={{name:'one'}} height={20}/>
      {row({}, <Text>nested</Text>, text('plain'))}
    </Column>;
  });
  // @ts-expect-error A single render callback is required.
  Paint({width: 12});
  // @ts-expect-error Never accept competing render callbacks.
  Paint({render:()=>{}, draw:()=>{}});
  const Panel = mot(() => ({children}) => <Column>{children}</Column>);
  const mixed = <Panel>{Panel({children: [<Text>one</Text>, text('two')]})}</Panel>;
  const opts = { value: 2 };
  export const tree: Node = <ScrollView flex={1} followEnd>
    <><Badge {...opts} key={0}/>{Badge({value: 3, key: 1})}</>
    {[false, undefined, null, <View key="fourth"/>]}
  </ScrollView>;
`;

function checkTypes(development) {
  // A virtual consumer file checks the published entry points and keeps unrelated
  // ambient @types/react packages out of native JSX type checking.
  const file = path.resolve(__dirname, 'consumer.tsx');
  const options = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: development ? ts.JsxEmit.ReactJSXDev : ts.JsxEmit.ReactJSX,
    jsxImportSource: 'motmot',
    types: [],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
  };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...args) =>
    name === file
      ? ts.createSourceFile(
          file,
          source +
            `
        // @ts-expect-error native Motmot does not translate DOM tags
        const dom = <div/>;
        // @ts-expect-error typed painter properties are required
        const noTint = <Dot width={5}/>;
        // @ts-expect-error controlled inputs require an edit handler
        const broken = <Input value="x"/>;
        // @ts-expect-error user component props must match its type
        const wrong = <Badge value="x"/>;
      `,
          options.target,
          true,
          ts.ScriptKind.TSX
        )
      : original(name, ...args);
  const program = ts.createProgram([file], options, host);
  assert.equal(ts.formatDiagnostics(ts.getPreEmitDiagnostics(program), host), '');
}

for (const dev of [false, true]) {
  test(
    'native ' + (dev ? 'development' : 'production') + ' JSX typechecks and bundles without React',
    async () => {
      checkTypes(dev);
      const output = await build({
        stdin: { contents: source, loader: 'tsx', resolveDir: __dirname },
        jsx: 'automatic',
        jsxImportSource: 'motmot',
        jsxDev: dev,
        format: 'cjs',
        bundle: true,
        write: false,
        metafile: true,
      });
      const inputs = Object.keys(output.metafile.inputs);
      assert.ok(inputs.some((file) => file.endsWith(dev ? 'jsx-dev-runtime.js' : 'jsx-runtime.js')));
      assert.ok(!inputs.some((file) => /(^|[/\\])(react|react-reconciler|motmot-react)([/\\]|$)/.test(file)));
      const entry = { exports: {} };
      new Function('module', 'exports', output.outputFiles[0].text)(entry, entry.exports);
      const root = entry.exports.tree;
      assert.equal(root.type, 'scroll');
      assert.deepEqual(
        root.children.map((n) => n.props.key),
        [0, 1, 'fourth']
      );
      assert.deepEqual(
        root.children.map((n) => n.type),
        ['component', 'component', 'view']
      );
    }
  );
}
