import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { serveSite } from './test-support/server.mjs';

test('MCP clients can inspect, replace a search term, toggle a switch and transfer an item', async (t) => {
  const site = await serveSite();
  const client = new Client({ name: 'kinyo-browser-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./browser-mcp.mjs', import.meta.url)), site.url + '?lang=zh'],
  });
  t.after(async () => {
    await client.close();
    await site.close();
  });
  await client.connect(transport);
  assert.deepEqual(
    (await client.listTools()).tools.map((tool) => tool.name),
    ['inspect', 'act']
  );

  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const act = async (target, action, extra) => call('act', { target, action, ...extra });
  const success = async (...args) => {
    const result = await act(...args);
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.state.items;
  };

  const home = await call('inspect');
  assert.match(home.url, /ai=api/);
  assert.ok(home.items.some((item) => item.name === '组件库'));
  await success('组件库', 'press');
  const search = '搜索组件名称…';
  const switchResults = await success(search, 'fill', { text: 'Switch' });
  assert.equal(switchResults.find((i) => i.name === '开关').checked, true);
  assert.equal((await success('开关', 'press')).find((i) => i.name === '开关').checked, false);

  const transfer = await success(search, 'fill', { text: '穿梭框' });
  const getCamera = (items) => items.find((i) => i.role === 'checkbox' && i.name === '相机');
  assert.deepEqual(getCamera(transfer).groups, ['穿梭框', '待选']);
  assert.equal((await act('移至右栏', 'press')).reason, 'disabled');
  assert.equal(getCamera(await success('相机', 'press', { group: '待选' })).checked, true);
  const moved = await success('移至右栏', 'press');
  const names = (group) =>
    moved.filter((i) => i.role === 'checkbox' && i.groups?.includes(group)).map((i) => i.name);
  assert.deepEqual(names('待选'), ['灯光', '材质', '纹理']);
  assert.deepEqual(names('已选'), ['画布', '图层', '相机']);
  assert.equal((await act('相机', 'press', { group: '待选' })).reason, 'missing');
});
