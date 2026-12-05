import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivityTracker} from '../public/activity.js';

test('activity skips fast work and stays visible until overlapping work settles', async () => {
  const changes = [];
  const timers = new Set();
  const track = createActivityTracker(visible => changes.push(visible), {
    schedule(callback, delay) {
      assert.equal(delay, 1000);
      timers.add(callback);
      return callback;
    },
    cancel(callback) { timers.delete(callback); },
  });

  assert.equal(await track(() => 'done'), 'done');
  assert.equal(timers.size, 0);
  assert.deepEqual(changes, []);

  let finish, abort;
  const first = track(() => new Promise(resolve => { finish = resolve; }));
  const second = track(() => new Promise((resolve, reject) => { abort = reject; }));
  const [show] = timers;
  show();
  assert.deepEqual(changes, [true]);
  finish();
  await first;
  assert.deepEqual(changes, [true]);
  abort(new Error('cancelled'));
  await assert.rejects(second, /cancelled/);
  assert.deepEqual(changes, [true, false]);
  assert.equal(timers.size, 0);
});
