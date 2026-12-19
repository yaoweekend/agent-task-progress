import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressStore, validateSnapshot, STATUS_LABELS } from '../core.js';
import { FakeClock } from './clock.mjs';
import { leaf, container, nextRevision, resetRevision } from './helpers.mjs';

const S = 'session-a';
function setup(start = 1_000_000) {
  const clock = new FakeClock(start);
  const events = [];
  const store = new ProgressStore({ scheduler: clock, onChange: (event) => events.push(event) });
  return { clock, store, events };
}
let rootSeq = 0;
function snap(root, revision = nextRevision(), rootId = `root-${++rootSeq}`) {
  return { version: 1, rootId, revision, root };
}
function submit(store, rootId, root, revision) {
  return store.report(S, { version: 1, rootId, revision, root });
}
function view(store, session = S) { return store.view(session).snapshot; }

test('single leaf: lifecycle, 1/1 counting, attempts and idempotency', () => {
  resetRevision(100);
  const { store, events, clock } = setup();
  assert.equal(store.view(S).snapshot, null);
  let result = submit(store, 'single', leaf('only', 'pending'), 1);
  assert.equal(result.outcome, 'accepted');
  let v = view(store);
  assert.equal(v.total, 1);
  assert.equal(v.completed, 0);
  assert.equal(v.rootStatus, 'pending');
  assert.equal(v.segments[0].status, 'pending');
  assert.equal(events.filter((e) => e.kind === 'state').length, 1);

  assert.equal(submit(store, 'single', leaf('only', 'running'), 2).outcome, 'accepted');
  v = view(store);
  assert.equal(v.rootStatus, 'running');
  assert.equal(v.segments[0].attempts, 1);
  assert.equal(submit(store, 'single', leaf('only', 'completed'), 3).outcome, 'accepted');
  v = view(store);
  assert.equal(v.completed, 1);
  assert.equal(v.total, 1);
  assert.equal(v.rootStatusLabel, '已完成');
  assert.equal(v.segments[0].attempts, 1);

  const beforeEvents = events.length;
  const beforeVersion = v.treeVersion;
  const retry = { version: 1, rootId: 'single', revision: 3, root: leaf('only', 'completed') };
  result = store.report(S, retry);
  assert.equal(result.outcome, 'idempotent');
  assert.equal(view(store).treeVersion, beforeVersion);
  assert.equal(events.slice(beforeEvents).filter((e) => e.kind === 'state').length, 0);
  clock.advance(15000);
  assert.equal(view(store).trust.stale, false, 'settled tasks never become stale');
});

test('nested tree projects DFS order, paths, counts and active leaves', () => {
  resetRevision(200);
  const { store } = setup();
  const root = container('root', 'parallel', [
    leaf('done', 'completed'),
    container('gate', 'parallel', [leaf('a', 'running'), leaf('b', 'waiting', { reason: '等待确认' })]),
    leaf('todo', 'pending'),
  ]);
  assert.equal(submit(store, 'nested', root, 1).outcome, 'accepted');
  const v = view(store);
  assert.deepEqual(v.segments.map((s) => s.id), ['done', 'a', 'b', 'todo']);
  assert.equal(v.total, 4);
  assert.equal(v.completed, 1);
  assert.equal(v.rootStatus, 'running');
  assert.equal(v.tree.children[1].status, 'running');
  assert.equal(v.tree.children[1].completed, 0);
  assert.equal(v.tree.children[1].total, 2);
  assert.deepEqual(v.active.map((a) => a.id), ['a', 'b']);
  assert.equal(v.active[1].displayPath, 'root › gate');
  assert.deepEqual(v.active[1].path.map((p) => p.id), ['root', 'gate']);
  assert.equal(v.active[1].reason, '等待确认');
  assert.equal(v.active[0].reason, undefined);
});

test('derived parent status follows the documented priority', () => {
  resetRevision(300);
  const cases = [
    [[['running'], ['waiting']], 'running'],
    [[['waiting'], ['pending']], 'waiting'],
    [[['pending'], ['pending']], 'pending'],
    [[['completed'], ['failed']], 'failed'],
    [[['cancelled'], ['completed'], ['skipped']], 'cancelled'],
    [[['completed'], ['skipped']], 'completed'],
    [[['skipped'], ['skipped']], 'skipped'],
    [[['completed'], ['pending']], 'running'],
  ];
  for (let i = 0; i < cases.length; i += 1) {
    const [states, expected] = cases[i];
    const { store } = setup();
    const root = container('r', 'parallel', states.map(([status], j) => leaf(`l${j}`, status)));
    assert.equal(store.report(S, snap(root)).outcome, 'accepted');
    assert.equal(view(store).rootStatus, expected, JSON.stringify(states));
  }
  // interrupted is produced only by the system; it outranks completed but not cancelled.
  {
    const { store } = setup();
    assert.equal(store.report(S, snap(container('r', 'parallel', [leaf('done', 'completed'), leaf('todo', 'pending')]))).outcome, 'accepted');
    store.turnEnd(S);
    assert.equal(view(store).rootStatus, 'interrupted');
    assert.equal(view(store).active.length, 0);
  }
  {
    const { store } = setup();
    assert.equal(store.report(S, snap(container('r', 'parallel', [leaf('c', 'cancelled'), leaf('todo', 'pending')]))).outcome, 'accepted');
    store.turnEnd(S);
    assert.equal(view(store).rootStatus, 'cancelled');
  }
});

test('sequence concurrency is enforced for direct children, including containers', () => {
  resetRevision(400);
  {
    const { store } = setup();
    assert.equal(store.report(S, snap(container('r', 'sequence', [leaf('a', 'running'), leaf('b', 'running')]))).outcome, 'rejected');
    assert.equal(store.view(S).snapshot, null, 'no bar or placeholder is created without a valid tree');
  }
  {
    const { store } = setup();
    assert.equal(store.report(S, snap(container('r', 'sequence', [leaf('a', 'running'), leaf('b', 'waiting')]))).outcome, 'rejected');
  }
  {
    const { store } = setup();
    const root = container('r', 'sequence', [
      container('left', 'parallel', [leaf('a', 'running'), leaf('b', 'waiting')]),
      leaf('c', 'pending'),
    ]);
    assert.equal(store.report(S, snap(root)).outcome, 'accepted');
    assert.equal(view(store).rootStatus, 'running');
    // Append a second active direct child of the sequence root: whole report rejected.
    const candidate = container('r', 'sequence', [
      root.children[0],
      leaf('c', 'waiting'),
    ]);
    const before = view(store);
    assert.equal(store.report(S, { version: 1, rootId: before.rootId, revision: 2, root: candidate }).outcome, 'rejected');
    assert.equal(view(store).rootStatus, 'running');
    assert.equal(view(store).segments.length, 3);
  }
  {
    const { store } = setup();
    assert.equal(store.report(S, snap(container('r', 'parallel', [leaf('a', 'running'), leaf('b', 'waiting'), leaf('c', 'running')]))).outcome, 'accepted');
    assert.equal(view(store).active.length, 3);
  }
});

test('leaf transitions and attempts: retry, waiting resume, and terminal protection', () => {
  resetRevision(500);
  {
    const { store } = setup();
    assert.equal(submit(store, 'retry', leaf('x', 'running'), 1).outcome, 'accepted');
    assert.equal(submit(store, 'retry', leaf('x', 'failed', { reason: '临时错误' }), 2).outcome, 'accepted');
    assert.equal(view(store).segments[0].attempts, 1);
    assert.equal(view(store).tree.reason, '临时错误');
    const rejected = submit(store, 'retry', leaf('x', 'completed'), 3);
    assert.equal(rejected.outcome, 'rejected');
    assert.equal(view(store).rootStatus, 'failed');
    assert.equal(view(store).trust.syncAnomaly, true);
    assert.equal(submit(store, 'retry', leaf('x', 'running'), 4).outcome, 'accepted');
    let v = view(store);
    assert.equal(v.total, 1);
    assert.equal(v.segments[0].attempts, 2);
    assert.equal(v.trust.syncAnomaly, false);
    assert.equal(submit(store, 'retry', leaf('x', 'completed'), 5).outcome, 'accepted');
    v = view(store);
    assert.equal(v.rootStatus, 'completed');
    assert.equal(v.segments[0].attempts, 2);
    for (let revision = 6; revision < 10; revision += 1) {
      assert.equal(submit(store, 'retry', leaf('x', 'running'), revision).outcome, 'rejected');
      assert.equal(view(store).rootStatus, 'completed');
    }
  }
  {
    const { store } = setup();
    assert.equal(submit(store, 'instant', leaf('x', 'pending'), 1).outcome, 'accepted');
    assert.equal(submit(store, 'instant', leaf('x', 'completed'), 2).outcome, 'accepted');
    assert.equal(view(store).segments[0].attempts, 1);
  }
  {
    const { store } = setup();
    assert.equal(submit(store, 'illegal', leaf('x', 'pending'), 1).outcome, 'accepted');
    assert.equal(submit(store, 'illegal', leaf('x', 'waiting'), 2).outcome, 'rejected');
    assert.equal(view(store).rootStatus, 'pending');
    const { store: store2 } = setup();
    assert.equal(submit(store2, 'illegal2', leaf('x', 'waiting'), 1).outcome, 'accepted');
    assert.equal(submit(store2, 'illegal2', leaf('x', 'pending'), 2).outcome, 'rejected');
    assert.equal(view(store2).rootStatus, 'waiting');
  }
  {
    const { store } = setup();
    assert.equal(submit(store, 'wait', leaf('x', 'running'), 1).outcome, 'accepted');
    assert.equal(submit(store, 'wait', leaf('x', 'waiting', { reason: '需要确认是否覆盖现有文件' }), 2).outcome, 'accepted');
    let v = view(store);
    assert.equal(v.rootStatus, 'waiting');
    assert.equal(v.segments[0].attempts, 1);
    assert.equal(v.active[0].reason, '需要确认是否覆盖现有文件');
    store.turnEnd(S);
    v = view(store);
    assert.equal(v.rootStatus, 'waiting');
    assert.equal(v.segments[0].attempts, 1);
    assert.equal(submit(store, 'wait', leaf('x', 'running'), 3).outcome, 'accepted');
    v = view(store);
    assert.equal(v.rootStatus, 'running');
    assert.equal(v.segments[0].attempts, 1);
  }
});

test('append-only structure, terminal locks and atomic rejection', () => {
  resetRevision(600);
  const { store } = setup();
  const base = container('root', 'parallel', [
    leaf('a', 'completed'),
    container('branch', 'parallel', [leaf('b', 'pending')]),
  ]);
  assert.equal(submit(store, 'shape', base, 1).outcome, 'accepted');
  assert.equal(view(store).total, 2);

  const appended = container('root', 'parallel', [
    leaf('a', 'completed'),
    container('branch', 'parallel', [leaf('b', 'pending'), leaf('c', 'pending')]),
  ]);
  assert.equal(submit(store, 'shape', appended, 2).outcome, 'accepted');
  let v = view(store);
  assert.equal(v.total, 3);
  assert.equal(v.completed, 1);
  assert.deepEqual(v.segments.map((s) => s.id), ['a', 'b', 'c']);
  const stableTree = JSON.stringify(v.tree);

  const invalidCandidates = [
    // deletion
    container('root', 'parallel', [container('branch', 'parallel', [leaf('b', 'pending')])]),
    // reorder
    container('root', 'parallel', [container('branch', 'parallel', [leaf('b', 'pending'), leaf('c', 'pending')]), leaf('a', 'completed')]),
    // move c out of branch
    container('root', 'parallel', [leaf('a', 'completed'), container('branch', 'parallel', [leaf('b', 'pending')]), leaf('c', 'pending')]),
    // kind changes
    container('root', 'parallel', [leaf('a', 'completed'), container('branch', 'parallel', [leaf('b', 'pending'), container('c', 'parallel', [leaf('d', 'pending')])])]),
    leaf('root', 'pending'),
  ];
  let revision = 3;
  for (const root of invalidCandidates) {
    const result = submit(store, 'shape', root, revision++);
    assert.equal(result.outcome, 'rejected');
    assert.equal(view(store).trust.syncAnomaly, true);
    assert.equal(JSON.stringify(view(store).tree), stableTree);
    assert.equal(view(store).total, 3);
  }
  // An invalid append + delete cannot partially land the appended node.
  const partial = container('root', 'parallel', [
    leaf('a', 'completed'),
    container('branch', 'parallel', [leaf('c', 'pending'), leaf('d', 'pending')]),
  ]);
  assert.equal(submit(store, 'shape', partial, revision++).outcome, 'rejected');
  assert.equal(view(store).total, 3);
  assert.ok(!view(store).segments.some((s) => s.id === 'd'));

  // A valid higher revision recovers and may still append to the unfinished branch.
  const recovered = container('root', 'parallel', [
    leaf('a', 'completed'),
    container('branch', 'parallel', [leaf('b', 'pending'), leaf('c', 'pending'), leaf('d', 'pending')]),
  ]);
  assert.equal(submit(store, 'shape', recovered, revision).outcome, 'accepted');
  v = view(store);
  assert.equal(v.trust.syncAnomaly, false);
  assert.equal(v.total, 4);

  // Finish every leaf: the root is settled, so no later append is legal.
  const finished = container('root', 'parallel', [
    leaf('a', 'completed'),
    container('branch', 'parallel', [leaf('b', 'completed'), leaf('c', 'completed'), leaf('d', 'completed')]),
  ]);
  assert.equal(submit(store, 'shape', finished, revision + 1).outcome, 'accepted');
  const after = view(store);
  assert.equal(after.completed, 4);
  const addAfterFinish = container('root', 'parallel', [
    leaf('a', 'completed'),
    container('branch', 'parallel', [leaf('b', 'completed'), leaf('c', 'completed'), leaf('d', 'completed'), leaf('e', 'pending')]),
  ]);
  assert.equal(submit(store, 'shape', addAfterFinish, revision + 2).outcome, 'rejected');
  assert.equal(view(store).total, 4);
});

test('failed leaf is structurally settled but can be retried in place', () => {
  resetRevision(650);
  const { store } = setup();
  const base = container('root', 'parallel', [leaf('a', 'failed', { reason: '出错' }), leaf('b', 'completed')]);
  assert.equal(submit(store, 'retry-structure', base, 1).outcome, 'accepted');
  let v = view(store);
  assert.equal(v.rootStatus, 'failed');
  assert.equal(v.total, 2);
  // Appending is forbidden even though retry is still possible.
  assert.equal(submit(store, 'retry-structure', container('root', 'parallel', [leaf('a', 'failed', { reason: '出错' }), leaf('b', 'completed'), leaf('c', 'pending')]), 2).outcome, 'rejected');
  // Renaming or rewriting the failed step in place is forbidden.
  assert.equal(submit(store, 'retry-structure', container('root', 'parallel', [leaf('a', 'failed', { reason: '另一原因' }), leaf('b', 'completed')]), 3).outcome, 'rejected');
  // Retry the exact failed leaf; the denominator stays two and try count grows.
  const retried = container('root', 'parallel', [leaf('a', 'running'), leaf('b', 'completed')]);
  assert.equal(submit(store, 'retry-structure', retried, 4).outcome, 'accepted');
  v = view(store);
  assert.equal(v.total, 2);
  assert.equal(v.completed, 1);
  assert.equal(v.rootStatus, 'running');
  assert.equal(v.segments[0].attempts, 2);
});

test('revisions: idempotence, stale versions, invalid candidates and atomic recovery', () => {
  resetRevision(700);
  const { store, events } = setup();
  assert.equal(submit(store, 'rev', leaf('x', 'pending'), 10).outcome, 'accepted');
  assert.equal(submit(store, 'rev', leaf('x', 'running'), 11).outcome, 'accepted');
  const before = view(store);
  assert.equal(submit(store, 'rev', leaf('x', 'running'), 11).outcome, 'idempotent');
  assert.equal(submit(store, 'rev', leaf('x', 'running', { name: 'different label' }), 11).outcome, 'rejected');
  assert.equal(view(store).trust.syncAnomaly, true);
  assert.equal(view(store).rootName, 'x');
  assert.equal(submit(store, 'rev', leaf('x', 'completed'), 10).outcome, 'rejected');
  assert.equal(view(store).segments[0].status, 'running');
  assert.equal(submit(store, 'rev', { version: 1, rootId: 'rev', revision: 12, root: leaf('x', 'completed'), extra: true }, 12).outcome, 'rejected');
  assert.equal(view(store).trust.syncAnomaly, true);
  assert.equal(submit(store, 'rev', leaf('x', 'completed'), 12).outcome, 'accepted');
  const after = view(store);
  assert.equal(after.trust.syncAnomaly, false);
  assert.equal(after.rootStatus, 'completed');
  assert.equal(after.treeVersion, before.treeVersion + 1);
  const stateEvents = events.filter((e) => e.kind === 'state').length;
  assert.equal(submit(store, 'rev', leaf('x', 'completed'), 12).outcome, 'idempotent');
  assert.equal(events.filter((e) => e.kind === 'state').length, stateEvents);
  assert.equal(submit(store, 'rev', leaf('x', 'failed'), 13).outcome, 'rejected', 'terminal steps cannot move');
});

test('new root replaces old one, retires its id and records interruption', () => {
  resetRevision(800);
  const { store } = setup();
  assert.equal(submit(store, 'old-root', container('r', 'parallel', [leaf('done', 'completed'), leaf('work', 'running'), leaf('later', 'pending')]), 1).outcome, 'accepted');
  assert.equal(submit(store, 'new-root', leaf('fresh', 'pending'), 1).outcome, 'accepted');
  let v = view(store);
  assert.equal(v.rootId, 'new-root');
  assert.equal(v.total, 1);
  let retired = store.retiredView(S, 'old-root');
  assert.ok(retired);
  assert.equal(retired.statusCounts.completed, 1);
  assert.equal(retired.statusCounts.interrupted, 2);
  assert.equal(retired.rootStatus, 'interrupted');
  assert.equal(store.report(S, { version: 1, rootId: 'old-root', revision: 99, root: leaf('zombie', 'running') }).outcome, 'ignored');
  assert.equal(view(store).rootId, 'new-root');
  assert.equal(store.report(S, { version: 1, rootId: 'new-root', revision: 2, root: leaf('fresh', 'running') }).outcome, 'accepted');
  // A malformed candidate for a brand-new root must not replace or retire the current root.
  assert.equal(submit(store, 'bad-root', container('x', 'parallel', [leaf('same', 'pending'), leaf('same', 'pending')]), 1).outcome, 'rejected');
  assert.equal(view(store).rootId, 'new-root');
  assert.equal(store.retiredView(S, 'bad-root'), null);
  // The rejected id remains usable in a later valid report, and old current can no longer change.
  const ok = container('x', 'parallel', [leaf('same', 'pending')]);
  assert.equal(submit(store, 'bad-root', ok, 2).outcome, 'accepted');
  assert.equal(view(store).rootId, 'bad-root');
  assert.equal(submit(store, 'new-root', leaf('fresh', 'running'), 3).outcome, 'ignored');
  assert.equal(store.retiredView(S, 'new-root').statusCounts.interrupted, 1);
});

test('turn end without waiting interrupts every non-settled leaf including pending', () => {
  resetRevision(850);
  const { store } = setup();
  assert.equal(submit(store, 'end', container('r', 'parallel', [leaf('done', 'completed'), leaf('fail', 'failed', { reason: '失败' }), leaf('work', 'running'), leaf('todo', 'pending')]), 1).outcome, 'accepted');
  const result = store.turnEnd(S);
  assert.equal(result.changed, true);
  const v = view(store);
  assert.equal(v.statusCounts.completed, 1);
  assert.equal(v.statusCounts.failed, 1);
  assert.equal(v.statusCounts.interrupted, 2);
  assert.equal(v.total, 4);
  assert.equal(v.completed, 1);
  assert.equal(v.rootStatus, 'failed');
  assert.equal(v.active.length, 0);
  assert.equal(store.turnEnd(S).changed, false);
  assert.equal(submit(store, 'end', container('r', 'parallel', [leaf('done', 'completed'), leaf('fail', 'failed', { reason: '失败' }), leaf('work', 'running'), leaf('todo', 'pending')]), 2).outcome, 'rejected');
  // A fresh root remains possible after the old one was interrupted.
  assert.equal(submit(store, 'after-end', leaf('new', 'running'), 1).outcome, 'accepted');
});

test('turn end with waiting preserves waiting and pending, interrupts only running', () => {
  resetRevision(900);
  const { clock, store, events } = setup();
  const initial = container('r', 'parallel', [leaf('done', 'completed'), leaf('wait', 'running'), leaf('work', 'running'), leaf('todo', 'pending')]);
  assert.equal(submit(store, 'waiting-end', initial, 1).outcome, 'accepted');
  store.noteActivity(S, { executing: true });
  assert.equal(submit(store, 'waiting-end', container('r', 'parallel', [leaf('done', 'completed'), leaf('wait', 'waiting', { reason: '补充信息' }), leaf('work', 'running'), leaf('todo', 'pending')]), 2).outcome, 'accepted');
  store.turnEnd(S);
  let v = view(store);
  assert.equal(v.statusCounts.completed, 1);
  assert.equal(v.statusCounts.waiting, 1);
  assert.equal(v.statusCounts.interrupted, 1);
  assert.equal(v.statusCounts.pending, 1);
  assert.equal(v.rootStatus, 'waiting');
  assert.equal(v.tree.children[1].status, 'waiting');
  assert.equal(v.tree.children[2].status, 'interrupted');
  assert.equal(v.tree.children[3].status, 'pending');
  const eventsAfterEnd = events.length;
  clock.advance(15000);
  v = view(store);
  assert.equal(v.trust.stale, false, 'waiting tasks need no heartbeat and never show no-update');
  assert.equal(events.slice(eventsAfterEnd).filter((e) => e.heartbeat).length, 0, 'heartbeats stop at turn end');
  // Answering resumes the same waiting leaf with its attempt count unchanged.
  const resumed = container('r', 'parallel', [leaf('done', 'completed'), leaf('wait', 'running'), leaf('work', 'interrupted'), leaf('todo', 'pending')]);
  assert.equal(submit(store, 'waiting-end', resumed, 3).outcome, 'accepted');
  v = view(store);
  assert.equal(v.rootStatus, 'running');
  assert.equal(v.segments[1].attempts, 1);
  assert.equal(v.segments[1].status, 'running');
  assert.equal(v.statusCounts.pending, 1);
});

test('turn end leaves-only waiting+pending unchanged and empty stores are safe', () => {
  resetRevision(950);
  const { store } = setup();
  assert.equal(store.turnEnd('no-such-session').changed, false);
  const root = container('r', 'parallel', [leaf('wait', 'waiting'), leaf('todo', 'pending')]);
  assert.equal(submit(store, 'only-wait', root, 1).outcome, 'accepted');
  const version = view(store).treeVersion;
  assert.equal(store.turnEnd(S).changed, false);
  assert.equal(view(store).treeVersion, version);
  assert.equal(view(store).rootStatus, 'waiting');
});

test('heartbeat every two seconds keeps running work alive without new revisions', () => {
  resetRevision(1000);
  const { clock, store, events } = setup();
  assert.equal(submit(store, 'beat', leaf('x', 'running'), 3).outcome, 'accepted');
  const firstSnapshot = view(store);
  store.setExecuting(S, true);
  for (let i = 1; i <= 6; i += 1) {
    clock.advance(2000);
    const v = view(store);
    assert.equal(v.revision, 3);
    assert.equal(v.completed, firstSnapshot.completed);
    assert.equal(v.total, 1);
    assert.equal(v.trust.stale, false);
    assert.ok(v.lastSignalAt > firstSnapshot.lastSignalAt);
  }
  assert.ok(events.filter((e) => e.heartbeat).length >= 6);
  assert.equal(events.filter((e) => e.kind === 'state').length, 1, 'heartbeats are not task changes');
});

test('more than ten seconds without valid report or activity becomes stale, then recovers', () => {
  resetRevision(1100);
  const { clock, store, events } = setup();
  assert.equal(submit(store, 'stale', leaf('x', 'running'), 1).outcome, 'accepted');
  clock.advance(10000);
  assert.equal(view(store).trust.stale, false, 'at ten seconds it is not yet over the threshold');
  clock.advance(1);
  let v = view(store);
  assert.equal(v.trust.stale, true);
  assert.equal(v.rootStatus, 'running', 'no-update is not a failure');
  assert.equal(v.total, 1);
  assert.ok(v.trust.staleMessage.includes('暂无更新') === false, 'view exposes facts, labels live in the UI');
  assert.equal(events.some((e) => e.kind === 'trust' && e.reason === 'stale'), true);
  // Idempotent valid report is still evidence of life, without creating a task change.
  assert.equal(submit(store, 'stale', leaf('x', 'running'), 1).outcome, 'idempotent');
  v = view(store);
  assert.equal(v.trust.stale, false);
  assert.equal(v.treeVersion, 1);
  // Runtime activity also clears it immediately.
  clock.advance(10001);
  assert.equal(view(store).trust.stale, true);
  store.noteActivity(S);
  assert.equal(view(store).trust.stale, false);
  // A higher revision completes normally.
  clock.advance(10001);
  assert.equal(view(store).trust.stale, true);
  assert.equal(submit(store, 'stale', leaf('x', 'completed'), 2).outcome, 'accepted');
  assert.equal(view(store).trust.stale, false);
  assert.equal(view(store).trust.syncAnomaly, false);
});

test('sessions are isolated; disabling hides, buffers updates, restores on enable and keeps retired ids blocked', () => {
  resetRevision(1200);
  const { store, events } = setup();
  const A = 'session-a';
  const B = 'session-b';
  assert.equal(store.report(A, snap(leaf('a', 'running'), 1, 'a-root')).outcome, 'accepted');
  assert.equal(store.report(B, snap(leaf('b', 'running'), 1, 'b-root')).outcome, 'accepted');
  assert.equal(store.setEnabled(A, false).changed, true);
  assert.deepEqual(store.view(A), { enabled: false, snapshot: null });
  assert.equal(events.at(-1).reason, 'disabled');
  // Reports keep updating the hidden facts so returning to the task is current.
  assert.equal(store.report(A, { version: 1, rootId: 'a-root', revision: 2, root: leaf('a', 'completed') }).outcome, 'accepted');
  assert.deepEqual(store.view(A), { enabled: false, snapshot: null });
  assert.equal(view(store, B).rootId, 'b-root');
  assert.equal(store.report(B, { version: 1, rootId: 'b-root', revision: 2, root: leaf('b', 'completed') }).outcome, 'accepted');
  assert.equal(store.view(A).snapshot, null);
  assert.equal(store.setEnabled(A, true).changed, true);
  assert.equal(store.view(A).enabled, true);
  assert.equal(view(store, A).rootId, 'a-root');
  assert.equal(view(store, A).revision, 2);
  assert.equal(view(store, A).rootStatus, 'completed');
  assert.equal(view(store, A).trust.stale, false);
  // A genuinely new root retires the previous one as usual.
  assert.equal(store.report(A, snap(leaf('new', 'running'), 1, 'a-new')).outcome, 'accepted');
  assert.equal(view(store, A).rootId, 'a-new');
  // A late snapshot of the retired task cannot resurrect it.
  assert.equal(store.report(A, snap(leaf('a', 'completed'), 10, 'a-root')).outcome, 'ignored');
  assert.equal(view(store, A).rootId, 'a-new');
  // Other sessions keep their own snapshots.
  assert.equal(view(store, B).rootStatus, 'completed');
  // Disposing one session leaves the other intact.
  store.disposeSession(A);
  assert.deepEqual(store.view(A), { enabled: true, snapshot: null });
  assert.equal(view(store, B).rootId, 'b-root');
});

test('limits: node count, depth, code-point name/reason lengths are enforced atomically', () => {
  resetRevision(1300);
  {
    const { store } = setup();
    const maxLeaves = Array.from({ length: 127 }, (_, i) => leaf(`l${i}`, 'pending'));
    const maxRoot = container('root', 'parallel', maxLeaves);
    assert.equal(store.report(S, { version: 1, rootId: 'max128', revision: 1, root: maxRoot }).outcome, 'accepted');
    let v = view(store);
    assert.equal(v.total, 127);
    assert.equal(v.segments.length, 127);
    const over = container('root', 'parallel', [...maxLeaves, leaf('extra', 'pending')]);
    assert.equal(store.report(S, { version: 1, rootId: 'max128', revision: 2, root: over }).outcome, 'rejected');
    assert.equal(view(store).total, 127);
    assert.equal(view(store).trust.syncAnomaly, true);
  }
  const chain = (depth) => depth === 1 ? leaf('deepest', 'pending') : container(`c${depth}`, 'parallel', [chain(depth - 1)]);
  {
    const { store } = setup();
    assert.equal(store.report(S, { version: 1, rootId: 'depth8', revision: 1, root: chain(8) }).outcome, 'accepted');
    assert.equal(view(store).total, 1);
    assert.equal(store.report(S, { version: 1, rootId: 'depth9', revision: 1, root: chain(9) }).outcome, 'rejected');
    assert.equal(view(store).rootId, 'depth8');
  }
  {
    const { store } = setup();
    const ok = leaf('x', 'pending', { name: '😀'.repeat(80), reason: '注'.repeat(200) });
    assert.equal(store.report(S, { version: 1, rootId: 'long', revision: 1, root: ok }).outcome, 'accepted');
    assert.equal(view(store).rootName.length, 160, '80 astral characters are accepted');
    assert.equal(store.report(S, { version: 1, rootId: 'long', revision: 2, root: leaf('x', 'pending', { name: '😀'.repeat(81), reason: '注'.repeat(200) }) }).outcome, 'rejected');
    assert.equal(store.report(S, { version: 1, rootId: 'long', revision: 3, root: leaf('x', 'pending', { name: 'ok', reason: '注'.repeat(201) }) }).outcome, 'rejected');
    assert.equal(view(store).rootName, '😀'.repeat(80));
    assert.equal(view(store).tree.reason, undefined, 'reasons are not exposed while pending');
  }
  {
    // Reasons on states that cannot show one are accepted but never projected.
    const { store } = setup();
    assert.equal(store.report(S, { version: 1, rootId: 'hidden-reason', revision: 1, root: leaf('x', 'running', { reason: 'secret' }) }).outcome, 'accepted');
    assert.equal(view(store).tree.reason, undefined);
    assert.equal(view(store).segments[0].reason, undefined);
  }
});

test('malformed input and subscriber failures never escape the progress boundary', () => {
  resetRevision(1400);
  const { store, events } = setup();
  store.subscribe(() => { throw new Error('subscriber exploded'); });
  const seen = [];
  store.subscribe((event) => seen.push(event.kind));
  assert.equal(submit(store, 'safe', leaf('x', 'pending'), 1).outcome, 'accepted');
  let v = view(store);
  assert.equal(v.rootStatus, 'pending');
  assert.ok(seen.includes('state'), 'a failing subscriber does not prevent later subscribers');
  for (const bad of [null, undefined, 7, 'text', [], {}, { version: 2, rootId: 'safe', revision: 2, root: leaf('x', 'running') }]) {
    assert.doesNotThrow(() => store.report(S, bad));
    assert.equal(['rejected', 'ignored'].includes(store.report(S, bad).outcome), true);
  }
  v = view(store);
  assert.equal(v.rootStatus, 'pending');
  assert.equal(v.trust.syncAnomaly, true);
  // A valid higher revision clears the anomaly despite the throwing listener.
  assert.equal(submit(store, 'safe', leaf('x', 'running'), 2).outcome, 'accepted');
  assert.equal(view(store).trust.syncAnomaly, false);
  // Text is stored verbatim as data, never interpreted by the core.
  const payload = '<img src=x onerror="alert(1)"> **not markdown** [x](javascript:alert(1))';
  assert.equal(submit(store, 'payload', leaf('x', 'failed', { name: payload, reason: payload }), 1).outcome, 'accepted');
  assert.equal(view(store).rootName, payload);
  assert.equal(view(store).tree.reason, payload);
  assert.doesNotThrow(() => store.setEnabled('unknown', false));
  assert.doesNotThrow(() => store.disposeSession('unknown'));
  assert.doesNotThrow(() => store.dispose());
  assert.equal(store.report(S, leaf('x', 'running')).outcome, 'disabled');
});

test('snapshot validation accepts all reportable labels and rejects system-owned fields', () => {
  assert.deepEqual(Object.keys(STATUS_LABELS), ['pending', 'running', 'waiting', 'completed', 'failed', 'skipped', 'cancelled', 'interrupted']);
  for (const status of ['pending', 'running', 'waiting', 'completed', 'failed', 'skipped', 'cancelled']) {
    assert.equal(validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: leaf('x', status) }).root.status, status);
  }
  for (const status of ['interrupted', 'done', '']) {
    assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: leaf('x', status) }));
  }
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: { ...leaf('x', 'running'), attempts: 2 } }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: { ...leaf('x', 'running'), interrupted: true } }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: container('c', 'sequence', []) }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 0, root: leaf('x', 'pending') }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1.5, root: leaf('x', 'pending') }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: leaf('', 'pending') }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: leaf('x', 'pending', { name: '   ' }) }));
  assert.throws(() => validateSnapshot({ version: 1, rootId: 'r', revision: 1, root: container('c', 'weird', [leaf('x', 'pending')]) }));
});
