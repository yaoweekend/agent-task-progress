import assert from 'node:assert/strict';
import test from 'node:test';
import {
  apply, createTool, receiptFor, TOOL_NAME, STREAM_PATH, TOGGLE_PATH,
} from '../index.js';

const leaf = (id, status, extra = {}) => ({ id, name: id, kind: 'leaf', status, ...extra });
const snapshot = (revision, root, rootId = 'root-1') => ({ version: 1, rootId, revision, root });

function setup() {
  const routes = new Map();
  const listeners = new Map();
  const skills = [];
  let tool;
  const effects = [];
  const scope = {
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') effects.push(dispose);
    },
    tools: { register(value) { tool = value; return () => {}; } },
    skills: { register(value) { skills.push(value); return () => {}; } },
    connection: {
      fetch: {
        register(route) { routes.set(`${route.methods[0]} ${route.path}`, route); return () => {}; },
      },
    },
  };
  const ctx = {
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') effects.push(dispose);
    },
    inject(names, callback) {
      assert.ok(Array.isArray(names) && names.length === 1);
      callback(scope);
    },
    on(name, listener) { listeners.set(name, listener); },
  };
  apply(ctx);
  return {
    tool, skills, routes, listeners,
    dispose() { for (const fn of effects.reverse()) fn(); },
  };
}

async function nextEvent(reader) {
  const { value, done } = await reader.read();
  if (done) return null;
  const text = new TextDecoder().decode(value);
  const line = text.split('\n').find((item) => item.startsWith('data:'));
  return { text, data: line ? JSON.parse(line.slice(5).trim()) : null };
}

test('tool and skill register; execute returns small receipts and never throws', async () => {
  const host = setup();
  try {
    assert.equal(host.tool.name, TOOL_NAME);
    assert.equal(host.tool.parameters.required.includes('root'), true);
    assert.equal(host.skills[0].name, 'agent-task-progress');
    assert.equal(host.skills[0].invocation.modelInvocable, true);

    const accepted = await host.tool.execute(snapshot(1, leaf('a', 'running')), { agent: { id: 'session-a' } });
    assert.equal(accepted.outcome, 'accepted');
    assert.equal(accepted.changed, true);
    assert.match(accepted.message, /进度已/);
    assert.deepEqual(host.tool.output.render({}, accepted), [{ type: 'text', text: accepted.message }]);

    const repeated = await host.tool.execute(snapshot(1, leaf('a', 'running')), { agent: { id: 'session-a' } });
    assert.equal(repeated.outcome, 'idempotent');
    assert.equal(repeated.changed, false);

    const stale = await host.tool.execute(snapshot(0, leaf('a', 'running')), { agent: { id: 'session-a' } });
    assert.equal(stale.outcome, 'rejected');
    assert.match(stale.message, /revision|修订|整数|正整数/);

    const noSession = await host.tool.execute(snapshot(1, leaf('a', 'running')), {});
    assert.equal(noSession.outcome, 'rejected');
    assert.match(noSession.message, /无法确定当前会话/);

    const broken = await host.tool.execute(null, { agent: { id: 'session-a' } });
    assert.equal(broken.outcome, 'rejected');
    assert.match(broken.message, /可继续主任务/);

    const { tool: realTool } = { tool: createTool({ report() { throw new Error('boom'); } }) };
    const thrown = await realTool.execute(snapshot(1, leaf('a', 'running')), { agent: { id: 'session-a' } });
    assert.equal(thrown.outcome, 'rejected');
    assert.match(thrown.message, /可继续主任务/);

    assert.deepEqual(receiptFor(null), { outcome: 'rejected', message: '进度未更新。可继续主任务。', changed: false });
    assert.equal(receiptFor({ outcome: 'accepted', reason: '已开始新任务', changed: true }).message, '进度已开始新任务。');
    assert.equal(receiptFor({ outcome: 'ignored' }).message.includes('旧任务'), true);
  } finally {
    host.dispose();
  }
});

test('SSE sends a reconnect seed, live view events and closes when cancelled', async () => {
  const host = setup();
  try {
    const streamRoute = host.routes.get(`GET ${STREAM_PATH}`);
    assert.ok(streamRoute);
    assert.equal(streamRoute.methods.includes('GET'), true);
    assert.equal((await streamRoute.fetch(new Request(`http://local${STREAM_PATH}`))).status, 400);
    assert.equal((await streamRoute.fetch(new Request(`http://local${STREAM_PATH}?sessionId=`))).status, 400);
    assert.equal((await streamRoute.fetch(new Request(`http://local${STREAM_PATH}?sessionId=${'x'.repeat(513)}`))).status, 400);

    const root1 = { id: 'task', name: 'task', kind: 'container', mode: 'sequence', children: [leaf('a', 'running')] };
    assert.equal((await host.tool.execute(snapshot(1, root1), { agent: { id: 's1' } })).outcome, 'accepted');
    const controller = new AbortController();
    const response = await streamRoute.fetch(new Request(`http://local${STREAM_PATH}?sessionId=s1`, { signal: controller.signal }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.getReader();
    const seed = await nextEvent(reader);
    assert.match(seed.text, /^event: view/);
    assert.equal(seed.data.type, 'view');
    assert.equal(seed.data.event.kind, 'connect');
    assert.equal(seed.data.view.snapshot.rootId, 'root-1');
    assert.equal(seed.data.view.snapshot.segments[0].attempts, 1);

    await host.tool.execute(snapshot(2, { ...root1, children: [leaf('a', 'completed'), leaf('b', 'running')] }), { agent: { id: 's1' } });
    const update = await nextEvent(reader);
    assert.match(update.text, /^event: view/);
    assert.equal(update.data.view.snapshot.revision, 2);
    assert.deepEqual(update.data.view.snapshot.segments.map((item) => item.id), ['a', 'b']);

    await reader.cancel();
    // After cancellation no further writes should be queued for this subscriber.
    const afterCancel = await host.tool.execute(snapshot(3, { ...root1, children: [leaf('a', 'completed'), leaf('b', 'completed')] }), { agent: { id: 's1' } });
    assert.equal(afterCancel.outcome, 'accepted');
  } finally {
    host.dispose();
  }
});

test('toggle route validates payloads, updates visibility and notifies connected clients', async () => {
  const host = setup();
  try {
    const toggleRoute = host.routes.get(`POST ${TOGGLE_PATH}`);
    const streamRoute = host.routes.get(`GET ${STREAM_PATH}`);
    assert.ok(toggleRoute && streamRoute);
    const response = await streamRoute.fetch(new Request(`http://local${STREAM_PATH}?sessionId=s2`));
    const reader = response.body.getReader();
    await nextEvent(reader);

    const post = (body) => toggleRoute.fetch(new Request(`http://local${TOGGLE_PATH}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
    let result = await post({ sessionId: 's2', enabled: false });
    assert.equal(result.status, 200);
    let payload = await result.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.enabled, false);
    assert.equal(payload.changed, true);
    let update = await nextEvent(reader);
    assert.equal(update.data.view.enabled, false);

    const reportDisabled = await host.tool.execute(snapshot(1, leaf('a', 'running')), { agent: { id: 's2' } });
    assert.equal(reportDisabled.outcome, 'accepted');
    update = await nextEvent(reader);
    assert.equal(update.data.view.enabled, false);
    assert.equal(update.data.view.snapshot, null);

    result = await post({ sessionId: 's2', enabled: true });
    payload = await result.json();
    assert.equal(payload.enabled, true);
    update = await nextEvent(reader);
    assert.equal(update.data.view.enabled, true);
    assert.equal(update.data.view.snapshot.rootId, 'root-1');
    assert.equal(update.data.view.snapshot.revision, 1);
    assert.equal(update.data.view.snapshot.rootStatus, 'running');

    assert.equal((await post({ sessionId: 's2', enabled: 'no' })).status, 400);
    assert.equal((await post({})).status, 400);
    assert.equal((await toggleRoute.fetch(new Request(`http://local${TOGGLE_PATH}`, { method: 'POST', body: '{oops' }))).status >= 400, true);
    await reader.cancel();
  } finally {
    host.dispose();
  }
});

test('runtime activity and turn-end signals update the same view', async () => {
  const host = setup();
  try {
    const streamRoute = host.routes.get(`GET ${STREAM_PATH}`);
    await host.tool.execute(snapshot(1, { id: 'root', name: 'root', kind: 'container', mode: 'parallel', children: [leaf('a', 'running'), leaf('b', 'pending')] }), { agent: { id: 's3' } });
    const response = await streamRoute.fetch(new Request(`http://local${STREAM_PATH}?sessionId=s3`));
    const reader = response.body.getReader();
    await nextEvent(reader);

    host.listeners.get('agent/status')({ agent: { id: 's3' }, status: 'running' });
    host.listeners.get('tools/result')({ agent: { id: 's3' } });
    host.listeners.get('agent/assistant-stream')({ agent: { id: 's3' }, frame: { type: 'delta' } });
    host.listeners.get('session/event')({ id: 's3' }, { type: 'turn/end' });
    let update;
    for (let index = 0; index < 10; index += 1) {
      update = await nextEvent(reader);
      if (update?.data?.event?.kind === 'state' && update.data.event.reason === 'turn-end') break;
    }
    assert.equal(update.data.event.reason, 'turn-end');
    assert.deepEqual(update.data.view.snapshot.segments.map((item) => item.status), ['interrupted', 'interrupted']);
    await reader.cancel();
  } finally {
    host.dispose();
  }
});
