// Optional build-time lowering. Never evaluate application code or resolve
// a helper's implementation. The generated function lives in the same
// lexical block as its component declaration.
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const localIndex = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const unsupported = Symbol('unsupported');
function check(condition) {
  if (!condition) throw unsupported;
}
function sync(fn) {
  return ts.isArrowFunction(fn) && !fn.typeParameters && !fn.modifiers?.length;
}
function identifier(node) {
  check(node && ts.isIdentifier(node));
  return node.text;
}
function member(node, key) {
  return ts.isPropertyAccessExpression(node) && !node.questionDotToken && node.name.text === key;
}
function fields(parameter, byName = false) {
  check(parameter && !parameter.dotDotDotToken && !parameter.initializer);
  return bindings(parameter.name, byName);
}
function bindings(pattern, byName = false) {
  const names = new Map();
  if (ts.isIdentifier(pattern)) names.set(pattern.text, pattern);
  else {
    check(ts.isObjectBindingPattern(pattern));
    for (const field of pattern.elements) {
      check(!field.dotDotDotToken && !field.initializer);
      const key = identifier(byName ? field.name : field.propertyName ?? field.name);
      if (field.propertyName) check(ts.isIdentifier(field.propertyName));
      check(!names.has(key) && ts.isIdentifier(field.name));
      names.set(key, field.name);
    }
  }
  return names;
}

// Bind identifiers in just this source. The checker distinguishes nested
// shadows and import aliases without reading imported files or a tsconfig.
function bind(file, source) {
  const options = { target: ts.ScriptTarget.Latest, allowJs: true, noLib: true, noResolve: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (path) => (path === file ? source : undefined);
  host.fileExists = (path) => path === file;
  host.readFile = (path) => (path === file ? source.text : undefined);
  const program = ts.createProgram([file], options, host);
  check(!program.getSyntacticDiagnostics(source).length);
  const checker = program.getTypeChecker();
  return (node) => {
    const declarations = checker.getSymbolAtLocation(node)?.declarations;
    return declarations?.length === 1 ? declarations[0] : undefined;
  };
}

function factory(call, declaration, scenes, file) {
  const binding = declaration(call.expression);
  check(binding);
  if (ts.isImportSpecifier(binding)) {
    const clause = binding.parent.parent;
    const specifier = clause.parent.moduleSpecifier.text;
    check(
      !binding.isTypeOnly && !clause.isTypeOnly && ['component', 'mot'].includes(identifier(binding.propertyName ?? binding.name))
    );
    check(
      specifier === 'motmot-three' ||
        specifier === 'motmot' ||
        specifier === '@kinyo/ui' ||
        (specifier.startsWith('.') && resolve(dirname(file), specifier) === localIndex)
    );
    return false;
  }
  // An adapter can inject mot as a member of a function argument.
  // Only accept a scene adapter using this very same binding. Its identity
  // is checked against the actual Three entry point again at runtime.
  check(ts.isBindingElement(binding) && scenes.has(binding));
  const variable = binding.parent.parent;
  check(ts.isVariableDeclaration(variable) && variable.parent.flags & ts.NodeFlags.Const);
  const names = bindings(variable.name);
  check(names.get('component') === binding.name || names.get('mot') === binding.name);
  check(variable.initializer && ts.isIdentifier(variable.initializer));
  const arg = declaration(variable.initializer);
  check(arg && ts.isParameter(arg));
  return true;
}

const numeric = new Set([
  '+',
  '-',
  '*',
  '/',
  '%',
  '**',
  '===',
  '!==',
  '>',
  '<',
  '>=',
  '<=',
  '??',
  '&&',
  '||',
]);
const transforms = new Set(['position', 'rotation', 'scale', 'quaternion']);
const setters = new Set([
  'set',
  'setScalar',
  'copy',
  'setFromAxisAngle',
  'setFromEuler',
  'setFromQuaternion',
]);
const axes = new Set(['x', 'y', 'z', 'w', 'order']);

function instanceOptions(arg) {
  if (!ts.isObjectLiteralExpression(arg) || arg.properties.length !== 1) return false;
  const field = arg.properties[0];
  return (
    ts.isPropertyAssignment(field) &&
    (ts.isIdentifier(field.name) || ts.isStringLiteral(field.name)) &&
    field.name.text === 'instance' &&
    (field.initializer.kind === ts.SyntaxKind.TrueKeyword ||
      field.initializer.kind === ts.SyntaxKind.FalseKeyword)
  );
}

// Only the owner can decide to defer a primitive. The same compiled setup
// may be used both inside an instance subtree and as an ordinary child.
// Keep the original expression for the latter, including its method receiver.
function meshAttachment(setup, context, declaration, source) {
  const shared = context.get('shared');
  if (!shared) return [];
  const group = context.get('group');
  const top = setup.body.statements.slice(0, -1);
  const attach = top.find((statement) => {
    if (!ts.isExpressionStatement(statement)) return false;
    const call = statement.expression;
    if (!ts.isCallExpression(call) || call.questionDotToken || !member(call.expression, 'add')) return false;
    const receiver = call.expression.expression;
    return ts.isIdentifier(receiver) && declaration(receiver) === group.parent;
  })?.expression;
  if (!attach || attach.arguments.length !== 1) return [];
  const mesh = attach.arguments[0];
  if (!ts.isNewExpression(mesh) || !ts.isIdentifier(mesh.expression) || mesh.arguments?.length !== 2)
    return [];
  const binding = declaration(mesh.expression);
  if (
    !binding ||
    !ts.isImportSpecifier(binding) ||
    binding.isTypeOnly ||
    binding.parent.parent.isTypeOnly ||
    (binding.propertyName ?? binding.name).text !== 'Mesh' ||
    binding.parent.parent.parent.moduleSpecifier.text !== 'three'
  )
    return [];
  for (const arg of mesh.arguments) {
    if (
      !ts.isCallExpression(arg) ||
      arg.questionDotToken ||
      !ts.isIdentifier(arg.expression) ||
      declaration(arg.expression) !== shared.parent ||
      arg.arguments.length !== 1 ||
      !ts.isIdentifier(arg.arguments[0])
    )
      return [];
  }
  // No other use of the anchor in setup. In particular, publishing it
  // through expose(), capturing it in a hook or adding another mesh means
  // the original live child list may already be observable. Also reject
  // rebinding shared and passing the group as a factory.
  const allowed = new Set([attach.expression, ...mesh.arguments.map((arg) => arg.expression)]);
  function escapes(node) {
    if (allowed.has(node)) return false;
    if (ts.isIdentifier(node) && (node.text === group.text || node.text === shared.text)) return true;
    return ts.forEachChild(node, escapes);
  }
  if (top.some(escapes)) return [];
  const tail = setup.parameters[0].name.elements.at(-1).end;
  const args = [attach.expression, mesh.expression, ...mesh.arguments].map((node) => node.getText(source));
  const start = attach.getStart(source);
  return [
    { start: tail, end: tail, replacement: ', __motAttach' },
    { start, end: start, replacement: '__motAttach ? __motAttach(' + args.join(', ') + ') : ' },
  ];
}

function analyze(call, declaration, scenes, source, index) {
  const owner = call.parent;
  check(ts.isVariableDeclaration(owner) && owner.parent.flags & ts.NodeFlags.Const);
  const statement = owner.parent.parent;
  check(
    ts.isVariableStatement(statement) && (ts.isBlock(statement.parent) || ts.isSourceFile(statement.parent))
  );
  const guarded = factory(call, declaration, scenes, source.fileName);
  const setup = call.arguments[1];
  check(
    (call.arguments.length === 2 ||
      (call.arguments.length === 3 && instanceOptions(call.arguments[2]))) &&
      !call.questionDotToken &&
      sync(setup) &&
      setup.parameters.length === 1 &&
      ts.isObjectBindingPattern(setup.parameters[0].name) &&
      ts.isBlock(setup.body)
  );
  const context = fields(setup.parameters[0]);
  const group = context.get('group'),
    signal = context.get('signal');
  check(group && (signal || (!guarded && context.has('shared'))));
  const end = setup.body.statements.at(-1);
  check(end && ts.isReturnStatement(end) && end.expression && sync(end.expression));
  const update = end.expression;
  check(update.parameters.length <= 1);
  const props = update.parameters[0];
  const locals = new Set(props ? fields(props, true).values() : []);
  const signals = new Map();
  for (const statement of signal ? setup.body.statements : []) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const))
      continue;
    for (const item of statement.declarationList.declarations) {
      const init = item.initializer;
      if (
        init &&
        ts.isIdentifier(item.name) &&
        ts.isCallExpression(init) &&
        !init.questionDotToken &&
        ts.isIdentifier(init.expression) &&
        declaration(init.expression) === signal.parent
      )
        signals.set(item, item.name);
    }
  }
  check(!signal || signals.size);
  // The group parameter is mutable in JS. Reject setup code that could
  // replace its binding, including a destructuring assignment or direct eval.
  function verify(node) {
    if (ts.isIdentifier(node)) {
      check(node.text !== 'eval' && (!guarded || node.text !== call.expression.text));
      if (node !== group && node.text === group.text) {
        const p = node.parent;
        // A direct expose({group}) publishes the native reference without
        // rebinding the parameter. A destructuring assignment has the same
        // shape inside the braces, so verify the enclosing call as well.
        const literal = p.parent;
        const publish = literal?.parent;
        const exposed =
          (ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) &&
          ts.isObjectLiteralExpression(literal) &&
          ts.isCallExpression(publish) &&
          publish.arguments.includes(literal) &&
          ts.isIdentifier(publish.expression) &&
          context.has('expose') &&
          declaration(publish.expression) === context.get('expose').parent;
        check(
          exposed ||
            (ts.isPropertyAccessExpression(p) && p.expression === node) ||
            (ts.isCallExpression(p) && p.arguments.includes(node))
        );
      }
    }
    ts.forEachChild(node, verify);
  }
  verify(setup.body);
  if (guarded) check(![...context.values()].some((name) => name.text === call.expression.text));

  const reads = [];
  function input(node) {
    if (
      ts.isNumericLiteral(node) ||
      ts.isStringLiteral(node) ||
      [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(node.kind)
    )
      return;
    if (ts.isIdentifier(node)) {
      const decl = declaration(node);
      check((decl && locals.has(decl.name)) || (!decl && ['Math', 'undefined'].includes(node.text)));
      return;
    }
    if (ts.isParenthesizedExpression(node)) return input(node.expression);
    if (
      ts.isPrefixUnaryExpression(node) &&
      [ts.SyntaxKind.MinusToken, ts.SyntaxKind.PlusToken, ts.SyntaxKind.ExclamationToken].includes(
        node.operator
      )
    )
      return input(node.operand);
    if (ts.isBinaryExpression(node) && numeric.has(ts.tokenToString(node.operatorToken.kind))) {
      input(node.left);
      return input(node.right);
    }
    if (ts.isConditionalExpression(node)) {
      input(node.condition);
      input(node.whenTrue);
      return input(node.whenFalse);
    }
    if (ts.isPropertyAccessExpression(node) && !node.questionDotToken) {
      if (
        member(node, 'value') &&
        ts.isIdentifier(node.expression) &&
        signals.has(declaration(node.expression))
      ) {
        reads.push(node.expression);
        return;
      }
      return input(node.expression);
    }
    if (
      ts.isCallExpression(node) &&
      !node.questionDotToken &&
      ts.isPropertyAccessExpression(node.expression) &&
      !node.expression.questionDotToken &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'Math' &&
      !declaration(node.expression.expression)
    )
      return node.arguments.forEach(input);
    throw unsupported;
  }

  function isGroup(node) {
    return ts.isIdentifier(node) && declaration(node) === group.parent;
  }
  function operation(node) {
    if (ts.isParenthesizedExpression(node)) return operation(node.expression);
    if (ts.isCallExpression(node) && !node.questionDotToken && ts.isIdentifier(node.expression)) {
      // Preserve the callee itself. Imported live bindings and functions
      // closing over the surrounding block retain their exact call site.
      const helper = declaration(node.expression);
      check(
        signal &&
          helper &&
          (helper.end <= setup.pos || helper.pos >= setup.end) &&
          node.arguments.length &&
          isGroup(node.arguments[0])
      );
      node.arguments.slice(1).forEach(input);
      return;
    }
    const method = ts.isCallExpression(node) && !node.questionDotToken;
    const assign = ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    check(method || assign);
    const property = method ? node.expression : node.left;
    check(
      ts.isPropertyAccessExpression(property) &&
        !property.questionDotToken &&
        (method ? setters : axes).has(property.name.text)
    );
    const vector = property.expression;
    check(
      ts.isPropertyAccessExpression(vector) &&
        !vector.questionDotToken &&
        transforms.has(vector.name.text) &&
        isGroup(vector.expression)
    );
    if (method) node.arguments.forEach(input);
    else input(node.right);
  }

  if (ts.isBlock(update.body)) {
    let count = 0;
    for (const statement of update.body.statements) {
      if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const) {
        for (const item of statement.declarationList.declarations) {
          check(ts.isIdentifier(item.name) && item.initializer);
          input(item.initializer);
          locals.add(item.name);
        }
      } else {
        check(ts.isExpressionStatement(statement));
        operation(statement.expression);
        count++;
      }
    }
    check(!signal || count);
  } else operation(update.body);
  const attachment = guarded ? [] : meshAttachment(setup, context, declaration, source);
  // Static leaves have neither signal columns nor an effect program. Their
  // original render callback still runs on mount and on every props change.
  // The optional mesh hook alone also works with a pre-compiler core.
  if (!signal) {
    check(attachment.length);
    return { name: identifier(owner.name), attachment };
  }
  check(reads.length);
  const used = new Set(reads.map(declaration));
  const inputs = [...signals].filter(([decl]) => used.has(decl));
  const start = update.body.getStart(source);
  const slots = new Map(inputs.map(([decl], slot) => [decl, slot]));
  const params = group.getText(source) + ',' + (props?.name.getText(source) ?? '__motProps');
  reads.reverse();
  function body(columns) {
    let code = update.body.getText(source);
    for (const ref of reads) {
      const slot = slots.get(declaration(ref));
      const node = columns ? ref.parent : ref;
      const access = columns ? '__motValues[' + slot + '][__motIndex].value' : '__motSignals[' + slot + ']';
      code = code.slice(0, node.getStart(source) - start) + access + code.slice(node.end - start);
    }
    if (!ts.isBlock(update.body)) code = '{return (' + code + ');}';
    return code;
  }
  function emit(id, columns) {
    return (
      'function ' +
      id +
      '(' +
      params +
      (columns ? ',__motValues,__motIndex)' : ',__motSignals)') +
      body(columns)
    );
  }
  const id = '__motKernel' + index;
  const fast = '__motPacked' + index;
  const loop = '__motLoop' + index;
  // Emit a monomorphic call site per declaration. A failed row leaves
  // its owner active until the outer transaction rolls it back.
  const batch = `function ${loop}(__motBatch) {
    const {targets,inputs,signals,length,order}=__motBatch;
    for(let offset=0;offset<length;offset++){
      const i=order ? order[offset] : offset;
      if(__motBatch.enter(i)) __motBatch.leave(${fast}(targets[i],inputs[i],signals,i));
    }
  }`;
  // The definition is hoisted once in the same lexical block as mot().
  // Instance fields are the destructured, frozen top-level props only.
  // Nested reads, signal accessors and opaque helpers stay at their
  // original positions, even when the same input occurs more than once.
  const template = '__motInstance' + index;
  const instanceFields = !props
    ? []
    : ts.isIdentifier(props.name)
    ? [[null, props.name.text]]
    : props.name.elements.map((item) => [identifier(item.propertyName ?? item.name), item.name.text]);
  const paramsByLane = instanceFields
    .map(([, name], i) => `const ${name}=__motFields[${i}][__motIndex];`)
    .join('');
  const instance = `function ${template}(){
    return {fields:${JSON.stringify(instanceFields.map(([key]) => key))},
      render(${group.text},__motFields,__motValues,__motIndex){
        ${paramsByLane}
        ${body(true)}
      }
    };
  }`;
  const fn = [emit(id, false), emit(fast, true), batch, instance].join('\n');
  const prefix = guarded ? '__motGuard(' + call.expression.getText(source) + ',' : '__motProgram(';
  const original = update.getText(source);
  const replacement =
    prefix +
    original +
    ',[' +
    inputs.map(([, n]) => n.getText(source)).join(',') +
    '],' +
    id +
    ',' +
    group.getText(source) +
    ',' +
    fast +
    ',' +
    loop +
    ',' +
    template +
    ')';
  return { name: identifier(owner.name), guarded, fn, replacement, update, statement, attachment };
}

const extensions = /\.[cm]?[jt]sx?$/;
function eligible(file) {
  return (
    extensions.test(file) && !/[?#]/.test(file) && !/(?:^|[/\\])node_modules[/\\]|\.d\.[cm]?ts$|\0/.test(file)
  );
}

export async function lower(file, source) {
  const path = resolve(file);
  const contents = source ?? (await readFile(path, 'utf8'));
  const unchanged = { contents, programs: [] };
  if (!extensions.test(file) || !contents.includes('three') || (!contents.includes('mot') && !contents.includes('component'))) return unchanged;
  const tree = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true);
  if (!ts.isExternalModule(tree)) return unchanged;
  const calls = [],
    scenes = new Set();
  let declaration;
  try {
    declaration = bind(path, tree);
    function scan(node) {
      if (ts.isIdentifier(node) && node.text.startsWith('__mot')) throw unsupported;
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.arguments.length &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        if (node.arguments[0].text === 'three') calls.push(node);
        if (node.arguments[0].text === 'scene') scenes.add(declaration(node.expression));
      }
      ts.forEachChild(node, scan);
    }
    scan(tree);
  } catch (error) {
    if (error !== unsupported) throw error;
    return unchanged;
  }

  const edits = [],
    programs = [];
  let guard = false;
  let kernels = 0;
  for (const call of calls) {
    try {
      const { name, guarded, update, replacement, statement, fn, attachment } = analyze(
        call,
        declaration,
        scenes,
        tree,
        kernels
      );
      if (edits.some((edit) => call.pos < edit.end && call.end > edit.start)) continue;
      edits.push(...attachment);
      if (fn) {
        edits.push({ start: update.getStart(tree), end: update.end, replacement });
        edits.push({ start: statement.end, end: statement.end, replacement: '\n' + fn + '\n' });
        guard ||= guarded;
        kernels++;
      }
      programs.push(name);
    } catch (error) {
      if (error !== unsupported) throw error;
    }
  }
  if (!programs.length) return unchanged;
  let output = contents;
  for (const edit of edits.sort((a, b) => b.start - a.start))
    output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  if (!kernels) return { contents: output, programs };
  const core = tree.statements.some(
    (node) => ts.isImportDeclaration(node) && node.moduleSpecifier.text === '@kinyo/ui'
  ) ? '@kinyo/ui/core' : 'motmot/core';
  output +=
    '\nimport { compiledTransform as __motProgram' +
    (guard ? ', renderTarget as __motTarget' : '') +
    " } from '" + core + "';\n";
  if (guard)
    output +=
      'function __motGuard(factory, original, signals, kernel, group, packed, loop, template) { return factory === __motTarget ? __motProgram(original, signals, kernel, group, packed, loop, template) : original; }\n';
  return { contents: output, programs };
}

export function transformPlugin() {
  return {
    name: 'motmot-three-transforms',
    setup(build) {
      build.onLoad({ filter: extensions, namespace: 'file' }, async ({ path }) => {
        if (!eligible(path)) return;
        const configured = build.initialOptions?.loader?.[extname(path)];
        if (configured && !['js', 'jsx', 'ts', 'tsx'].includes(configured)) return;
        const { contents, programs } = await lower(path);
        if (!programs.length) return;
        const loader = path.endsWith('tsx')
          ? 'tsx'
          : path.endsWith('jsx')
          ? 'jsx'
          : path.endsWith('ts')
          ? 'ts'
          : 'js';
        return { contents, loader: configured ?? loader };
      });
    },
  };
}

export function kinyoTransforms() {
  return {
    name: 'motmot-three-transforms',
    enforce: 'pre',
    async transform(source, id) {
      if (!eligible(id)) return;
      const { contents, programs } = await lower(id, source);
      if (programs.length) return { code: contents, map: null };
    },
  };
}

export { kinyoTransforms as motmotTransforms };
