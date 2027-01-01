import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkInstanceLane, comparisonModes, compile, instanceMode, instanceSource } from '../build.mjs';

test('the explicit lane changes just the Car declaration and compiles the same entry point', async () => {
  const path = new URL('../../../example/fleet.js', import.meta.url);
  const source = await readFile(path, 'utf8');
  const explicit = instanceSource(source);
  assert.ok(explicit.includes('child(Car, key, props, { instance: true })'));
  assert.equal(explicit.replace(', { instance: true }', ''), source);
  assert.throws(() => instanceSource(explicit), /one ordinary Car/);
  assert.throws(() => instanceSource(source + source), /one ordinary Car/);
  assert.deepEqual(comparisonModes(true).map(instanceMode), ['motmot', 'fiber', 'motmot-hand', 'instances']);
  const ordinary = await compile(instanceMode('before'));
  const instanced = await compile(instanceMode('motmot'));
  assert.ok(ordinary !== instanced, 'explicit and ordinary builds must differ');
  assert.equal(await readFile(path, 'utf8'), source);
});

test('sample guards reject silent fallback and unexpected virtualization of the ordinary control', () => {
  const mount = { phase: 'mount', t: 0, virtualInstances: 4000 };
  const update = { phase: 'variedWheels', t: 11, virtualInstances: 0 };
  checkInstanceLane('motmot', [mount]);
  checkInstanceLane('before', [update]);
  assert.throws(() => checkInstanceLane('motmot', [mount, update]), /variedWheels\/11/);
  assert.throws(() => checkInstanceLane('motmot', [{}]), /virtual instance count/);
  assert.throws(() => checkInstanceLane('before', [mount]), /before\/mount\/0/);
});
