import { WorkerBridge } from '../src';

// These tests inject events at the main-thread boundary. The corresponding
// browser test exercises actual Worker dispatch and OffscreenCanvas pixels.
class TestWorker extends EventTarget {
  static last: TestWorker;
  postMessage = jest.fn();
  terminate = jest.fn();
  constructor() {
    super();
    TestWorker.last = this;
  }
}

const original = Object.getOwnPropertyDescriptor(window, 'Worker');
beforeEach(() => {
  Object.defineProperty(window, 'Worker', { value: TestWorker, configurable: true });
});
afterEach(() => {
  if (original) Object.defineProperty(window, 'Worker', original);
  else Reflect.deleteProperty(window, 'Worker');
});

test('late messages from an old worker cannot update a restarted layer', () => {
  const old = new WorkerBridge('paint.js', {});
  const worker = TestWorker.last;
  const frame = jest.fn();
  old.on.frame = frame;
  const late = old.worker.onmessage!.bind(old.worker);
  old.destroy();
  old.destroy();
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  const fresh = new WorkerBridge('paint.js', {});
  fresh.on.frame = frame;
  fresh.worker.onmessage!(new MessageEvent('message', { data: { event: 'frame', data: 2 } }));
  late(new MessageEvent('message', { data: { event: 'frame', data: 1 } }));
  expect(frame.mock.calls).toEqual([[2]]);
  expect(() => old.render({})).toThrow(/destroyed/);
  expect(() => old.emit('setup')).toThrow(/destroyed/);
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  fresh.destroy();
});

test('native errors and custom error messages remain distinct and stop at disposal', () => {
  const bridge = new WorkerBridge('paint.js', {});
  const failed = (bridge.onerror = jest.fn());
  const unreadable = (bridge.onmessageerror = jest.fn());
  const custom = (bridge.on.error = jest.fn());
  const error = new ErrorEvent('error', { message: 'failed to draw' });
  const message = new MessageEvent('messageerror');
  bridge.worker.dispatchEvent(error);
  bridge.worker.dispatchEvent(message);
  bridge.worker.onmessage!(new MessageEvent('message', { data: { event: 'error', data: 'custom' } }));
  bridge.destroy();
  bridge.worker.dispatchEvent(error);
  bridge.worker.dispatchEvent(message);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(unreadable).toHaveBeenCalledTimes(1);
  expect(failed.mock.calls[0][0]).toBe(error);
  expect(unreadable.mock.calls[0][0]).toBe(message);
  expect(custom.mock.calls).toEqual([['custom']]);
});

test('failed canvas transfer terminates the worker and preserves the synchronous error', () => {
  const canvas = document.createElement('canvas');
  canvas.transferControlToOffscreen = () => {
    throw Error('already transferred');
  };
  expect(() => new WorkerBridge('paint.js', { canvas })).toThrow('already transferred');
  expect(TestWorker.last.terminate).toHaveBeenCalledTimes(1);
  expect(TestWorker.last.postMessage).not.toHaveBeenCalled();
});
