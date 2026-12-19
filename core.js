/**
 * DSH Agent Task Progress — framework-free protocol, state machine and projector.
 *
 * This module owns task facts. It has no DSH, DOM or React dependencies.
 * The only clock access is through the injected scheduler/now functions.
 */

export const PROTOCOL_VERSION = 1;
export const MAX_NODES = 128;
export const MAX_DEPTH = 8;
export const MAX_NAME = 80;
export const MAX_REASON = 200;
export const HEARTBEAT_MS = 2000;
export const STALE_MS = 10000;

export const REPORTABLE_STATUSES = Object.freeze([
  'pending', 'running', 'waiting', 'completed', 'failed', 'skipped', 'cancelled',
]);
export const ALL_STATUSES = Object.freeze([...REPORTABLE_STATUSES, 'interrupted']);
export const STATUS_LABELS = Object.freeze({
  pending: '未开始',
  running: '进行中',
  waiting: '等待输入/确认',
  completed: '已完成',
  failed: '失败',
  skipped: '已跳过',
  cancelled: '已取消',
  interrupted: '已中断',
});
export const EXCEPTION_STATUSES = Object.freeze(['failed', 'skipped', 'cancelled', 'interrupted']);
// "Settled" means the planner may no longer add children there. failed is settled
// for structure, but the same failed leaf may still be retried as running.
export const SETTLED_STATUSES = Object.freeze(['completed', 'failed', 'skipped', 'cancelled', 'interrupted']);

const FINAL_PRIORITY = ['failed', 'cancelled', 'interrupted', 'completed', 'skipped'];
const REPORTABLE_SET = new Set(REPORTABLE_STATUSES);
const SETTLED_SET = new Set(SETTLED_STATUSES);
const STATUS_SET = new Set(ALL_STATUSES);

export class ProtocolError extends Error {
  constructor(message, code = 'INVALID') {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
  }
}

const isPlainObject = (value) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
const chars = (value) => Array.from(value).length;
const hasOnlyKeys = (object, allowed) => Object.keys(object).every((key) => allowed.includes(key));

function checkKeys(object, allowed, where) {
  if (!hasOnlyKeys(object, allowed)) {
    throw new ProtocolError(`${where} 含有协议之外的字段`);
  }
  for (const key of allowed) {
    if (key !== 'reason' && !(key in object)) {
      throw new ProtocolError(`${where} 缺少字段 ${key}`);
    }
  }
}

function checkText(value, max, where, { optional = false } = {}) {
  if (value === undefined && optional) return;
  if (typeof value !== 'string') throw new ProtocolError(`${where} 必须是文本`);
  if (value.trim().length === 0) throw new ProtocolError(`${where} 不能为空`);
  if (chars(value) > max) throw new ProtocolError(`${where} 超过 ${max} 个字符`);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
    throw new ProtocolError(`${where} 含有控制字符`);
  }
}

/**
 * Validate and normalize an untrusted whole-tree snapshot.
 * Unknown/system-owned fields are rejected, never treated as facts.
 */
export function validateSnapshot(input, { allowInterrupted = false } = {}) {
  if (!isPlainObject(input)) throw new ProtocolError('快照必须是对象');
  checkKeys(input, ['version', 'rootId', 'revision', 'root'], '快照');
  if (input.version !== PROTOCOL_VERSION) throw new ProtocolError('不支持的协议版本');
  checkText(input.rootId, Number.MAX_SAFE_INTEGER, '根任务标识');
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw new ProtocolError('修订号必须是正整数');
  }

  const ids = new Set();
  let nodeCount = 0;
  const visit = (raw, depth, where) => {
    if (depth > MAX_DEPTH) throw new ProtocolError(`任务树超过深度 ${MAX_DEPTH}`);
    if (!isPlainObject(raw)) throw new ProtocolError(`${where} 必须是对象`);
    if (!('kind' in raw)) throw new ProtocolError(`${where} 缺少字段 kind`);
    if (raw.kind === 'leaf') {
      checkKeys(raw, ['id', 'name', 'kind', 'status', 'reason'], where);
      if (!REPORTABLE_SET.has(raw.status)
        && !(allowInterrupted && raw.status === 'interrupted')) {
        throw new ProtocolError(`${where} 的状态不可上报`);
      }
      checkText(raw.reason, MAX_REASON, `${where} 的原因`, { optional: true });
      if ('reason' in raw && raw.reason === undefined) throw new ProtocolError(`${where} 的原因必须是文本`);
      nodeCount += 1;
      if (nodeCount > MAX_NODES) throw new ProtocolError(`任务树超过 ${MAX_NODES} 个节点`);
      checkText(raw.id, Number.MAX_SAFE_INTEGER, `${where} 的标识`);
      if (ids.has(raw.id)) throw new ProtocolError(`节点标识重复：${raw.id}`);
      ids.add(raw.id);
      checkText(raw.name, MAX_NAME, `${where} 的名称`);
      const leaf = { id: raw.id, name: raw.name, kind: 'leaf', status: raw.status };
      if ('reason' in raw) leaf.reason = raw.reason;
      return leaf;
    }
    if (raw.kind === 'container') {
      checkKeys(raw, ['id', 'name', 'kind', 'mode', 'children'], where);
      if (raw.mode !== 'sequence' && raw.mode !== 'parallel') {
        throw new ProtocolError(`${where} 的模式不合法`);
      }
      if (!Array.isArray(raw.children) || raw.children.length === 0) {
        throw new ProtocolError(`${where} 必须至少有一个子节点`);
      }
      nodeCount += 1;
      if (nodeCount > MAX_NODES) throw new ProtocolError(`任务树超过 ${MAX_NODES} 个节点`);
      checkText(raw.id, Number.MAX_SAFE_INTEGER, `${where} 的标识`);
      if (ids.has(raw.id)) throw new ProtocolError(`节点标识重复：${raw.id}`);
      ids.add(raw.id);
      checkText(raw.name, MAX_NAME, `${where} 的名称`);
      const children = raw.children.map((child, index) => visit(child, depth + 1, `${where}.children[${index}]`));
      // Count after children too, so a huge child list is rejected before it can be stored.
      if (nodeCount > MAX_NODES) throw new ProtocolError(`任务树超过 ${MAX_NODES} 个节点`);
      return { id: raw.id, name: raw.name, kind: 'container', mode: raw.mode, children };
    }
    throw new ProtocolError(`${where} 的类型不合法`);
  };

  const root = visit(input.root, 1, 'root');
  return { version: PROTOCOL_VERSION, rootId: input.rootId, revision: input.revision, root };
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function snapshotContentKey(snapshot) {
  return stableStringify(snapshot);
}

export function cloneSnapshot(snapshot) {
  return {
    version: snapshot.version,
    rootId: snapshot.rootId,
    revision: snapshot.revision,
    root: cloneNode(snapshot.root),
  };
}
function cloneNode(node) {
  return node.kind === 'leaf'
    ? { ...node }
    : { id: node.id, name: node.name, kind: 'container', mode: node.mode, children: node.children.map(cloneNode) };
}

function initialAttempts(node, out) {
  if (node.kind === 'leaf') {
    out.set(node.id, ['running', 'completed', 'failed'].includes(node.status) ? 1 : 0);
  } else {
    for (const child of node.children) initialAttempts(child, out);
  }
}

export function leavesOf(node, out = []) {
  if (node.kind === 'leaf') out.push(node);
  else for (const child of node.children) leavesOf(child, out);
  return out;
}
export function nodesOf(node, out = []) {
  out.push(node);
  if (node.kind === 'container') for (const child of node.children) nodesOf(child, out);
  return out;
}
const isSettledLeaf = (node) => SETTLED_SET.has(node.status);

/** True when every leaf below a container is settled (failed included). */
export function isSettledNode(node) {
  if (node.kind === 'leaf') return isSettledLeaf(node);
  return node.children.every(isSettledNode);
}

function expectedReason(node) {
  return ['waiting', 'failed', 'skipped', 'cancelled'].includes(node.status) && 'reason' in node
    ? node.reason : undefined;
}
function sameReason(a, b) {
  return expectedReason(a) === expectedReason(b);
}

/**
 * Check that a candidate is a legal successor of the old tree.
 * Returns a fresh tree and the next attempts map; never mutates old tree.
 */
function advanceTree(oldTree, oldAttempts, candidate, rootId) {
  const nextAttempts = new Map();
  const nextIds = new Set(nodesOf(candidate).map((node) => node.id));

  const visit = (oldNode, newNode, where) => {
    if (oldNode.kind !== newNode.kind) throw new ProtocolError(`${where} 不能改变叶子/容器类型`);
    if (oldNode.id !== newNode.id) throw new ProtocolError(`${where} 不能删除、替换或重排节点`);
    if (oldNode.kind === 'leaf') {
      const wasSettled = isSettledLeaf(oldNode);
      if (oldNode.status === 'failed') {
        // Failure is settled for structural additions, but this exact leaf may
        // be retried in place. A failed retry always stays the same step.
        if (newNode.status !== 'failed' && newNode.status !== 'running') {
          throw new ProtocolError(`失败步骤 ${oldNode.name} 只能原地重试为进行中`);
        }
        if (newNode.name !== oldNode.name) throw new ProtocolError(`失败步骤 ${oldNode.name} 不能改名`);
        if (newNode.status === 'failed' && !sameReason(oldNode, newNode)) {
          throw new ProtocolError(`失败步骤 ${oldNode.name} 的原因不能在原地失败时改写`);
        }
      } else if (wasSettled) {
        if (newNode.status !== oldNode.status) throw new ProtocolError(`终态步骤 ${oldNode.name} 不能被改写`);
        if (!sameReason(oldNode, newNode)) throw new ProtocolError(`终态步骤 ${oldNode.name} 的原因不能被改写`);
        if (newNode.name !== oldNode.name) throw new ProtocolError(`终态步骤 ${oldNode.name} 的名称不能被改写`);
      } else if (!legalTransition(oldNode.status, newNode.status)) {
        throw new ProtocolError(`步骤 ${oldNode.name} 不能从 ${oldNode.status} 变为 ${newNode.status}`);
      }
      let attempts = oldAttempts.get(oldNode.id) ?? 0;
      if (newNode.status === 'running') {
        if (oldNode.status === 'failed') attempts += 1;
        else if (attempts === 0) attempts = 1;
      } else if ((newNode.status === 'completed' || newNode.status === 'failed') && attempts === 0) {
        attempts = 1;
      }
      nextAttempts.set(oldNode.id, attempts);
      return cloneNode(newNode);
    }

    if (!Array.isArray(newNode.children) || newNode.children.length < oldNode.children.length) {
      throw new ProtocolError(`容器 ${oldNode.name} 不能删除子节点`);
    }
    if (oldNode.name !== newNode.name || oldNode.mode !== newNode.mode) {
      throw new ProtocolError(`容器 ${oldNode.name} 的名称和模式不能改写`);
    }
    const canAppend = !isSettledNode(oldNode);
    if (!canAppend && newNode.children.length > oldNode.children.length) {
      throw new ProtocolError(`容器 ${oldNode.name} 已终态，不能追加子节点`);
    }
    const children = [];
    for (let index = 0; index < newNode.children.length; index += 1) {
      if (index < oldNode.children.length) {
        children.push(visit(oldNode.children[index], newNode.children[index], `${where}.children[${index}]`));
      } else {
        const child = newNode.children[index];
        if (nodesOf(child).some((node) => node.status === 'interrupted')) {
          throw new ProtocolError('新步骤不能使用系统状态 interrupted');
        }
        for (const node of nodesOf(child)) {
          if (nextIds.has(node.id) && !isNewNodeId(node.id, oldTree)) {
            throw new ProtocolError(`新增子树复用了已有节点标识 ${node.id}`);
          }
        }
        seedAttempts(child, nextAttempts);
        children.push(cloneNode(child));
      }
    }
    return { id: oldNode.id, name: newNode.name, kind: 'container', mode: newNode.mode, children };
  };

  if (oldTree.kind !== candidate.kind) throw new ProtocolError('根节点不能改变叶子/容器类型');
  const tree = visit(oldTree, candidate, 'root');
  return { tree, attempts: nextAttempts };
}

function isNewNodeId(id, oldTree) {
  return !nodesOf(oldTree).some((node) => node.id === id);
}
function seedAttempts(node, out) {
  if (node.kind === 'leaf') {
    out.set(node.id, ['running', 'completed', 'failed'].includes(node.status) ? 1 : 0);
  } else for (const child of node.children) seedAttempts(child, out);
}
function legalTransition(from, to) {
  if (from === to) return true;
  if (from === 'pending') return ['running', 'completed', 'skipped', 'cancelled'].includes(to);
  if (from === 'running') return ['waiting', 'completed', 'failed', 'skipped', 'cancelled'].includes(to);
  if (from === 'waiting') return ['running', 'completed', 'failed', 'skipped', 'cancelled'].includes(to);
  if (from === 'failed') return to === 'running';
  return false;
}

/**
 * Derive container statuses bottom-up, and validate the sequence-concurrency rule.
 * Returns a new annotated tree (internal shape: status on every node, counts).
 */
function deriveTree(tree) {
  if (tree.kind === 'leaf') {
    if (!STATUS_SET.has(tree.status)) throw new ProtocolError('未知步骤状态');
    return { ...tree, statusLabel: STATUS_LABELS[tree.status] };
  }
  const children = tree.children.map(deriveTree);
  const active = children.filter((child) => child.status === 'running' || child.status === 'waiting');
  if (tree.mode === 'sequence' && active.length > 1) {
    throw new ProtocolError(`顺序容器 ${tree.name} 同时有多个进行中或等待的直接子节点`);
  }
  let status;
  if (children.some((child) => child.status === 'running')) status = 'running';
  else if (children.some((child) => child.status === 'waiting')) status = 'waiting';
  else if (children.every((child) => child.status === 'pending')) status = 'pending';
  else if (children.every((child) => isSettledNode(child))) {
    status = FINAL_PRIORITY.find((candidate) => children.some((child) => child.status === candidate)) ?? 'completed';
  } else status = 'running';
  return {
    id: tree.id, name: tree.name, kind: 'container', mode: tree.mode,
    status, statusLabel: STATUS_LABELS[status], children,
  };
}

function countTree(tree) {
  const counts = Object.fromEntries(ALL_STATUSES.map((status) => [status, 0]));
  const visit = (node) => {
    if (node.kind === 'leaf') counts[node.status] += 1;
    else for (const child of node.children) visit(child);
  };
  visit(tree);
  return counts;
}

/** System-only lifecycle: mark non-settled leaves interrupted when required. */
function markInterrupted(tree, statuses, counts) {
  let changed = false;
  const visit = (node) => {
    if (node.kind === 'leaf') {
      if (statuses.has(node.status)) {
        changed = true;
        counts[node.status] -= 1;
        counts.interrupted += 1;
        return { ...node, status: 'interrupted', statusLabel: STATUS_LABELS.interrupted, changed: true };
      }
      return node;
    }
    const children = node.children.map(visit);
    if (!children.some((child) => child.changed)) return node;
    changed = true;
    return { ...node, children, changed: true };
  };
  const next = visit(tree);
  if (!changed) return { tree, changed: false };
  const strip = (node) => {
    if (node.kind === 'leaf') {
      const { changed: _changed, ...leaf } = node;
      return leaf;
    }
    const { changed: _changed, ...container } = node;
    return { ...container, children: container.children.map(strip) };
  };
  const clean = strip(next);
  return { tree: deriveTree(clean), changed: true };
}

function annotateAttempts(tree, attempts) {
  const visit = (node) => {
    if (node.kind === 'leaf') return { ...node, attempts: attempts.get(node.id) ?? 0 };
    return { ...node, children: node.children.map(visit) };
  };
  return visit(tree);
}

function projectNode(node, path) {
  if (node.kind === 'leaf') {
    const projected = {
      id: node.id, name: node.name, kind: 'leaf', status: node.status,
      statusLabel: node.statusLabel, attempts: node.attempts,
      completed: node.status === 'completed' ? 1 : 0, total: 1,
    };
    const reason = expectedReason(node);
    if (reason !== undefined) projected.reason = reason;
    return projected;
  }
  const children = node.children.map((child) => projectNode(child, [...path, { id: node.id, name: node.name }]));
  const counts = countTree(node);
  return {
    id: node.id, name: node.name, kind: 'container', mode: node.mode,
    status: node.status, statusLabel: node.statusLabel, children,
    counts, completed: counts.completed,
    total: ALL_STATUSES.reduce((sum, status) => sum + counts[status], 0),
  };
}

function freshnessState(record, now) {
  const tree = record.current?.tree;
  if (!tree) return { stale: false, monitor: false };
  const leaves = leavesOf(tree);
  const hasRunning = leaves.some((leaf) => leaf.status === 'running');
  const hasWaiting = leaves.some((leaf) => leaf.status === 'waiting');
  const settled = leaves.every(isSettledLeaf);
  // Waiting-only work is exempt. A settled task also expects no further signal.
  const monitor = !settled && (hasRunning || !hasWaiting);
  return { stale: monitor && now - record.lastSignalAt > record.staleMs, monitor };
}

/** Pure projection of current facts into the read-only model consumed by UIs. */
export function projectSession(record, now) {
  if (!record || record.enabled === false || !record.current) {
    return { enabled: record?.enabled !== false, snapshot: null };
  }
  const { current } = record;
  const { stale, monitor } = freshnessState(record, now);
  // current.tree already includes derived statuses and system lifecycle facts.
  const annotated = annotateAttempts(current.tree, current.attempts);
  const counts = countTree(annotated);
  const leaves = leavesOf(annotated);
  const segments = leaves.map((leaf) => ({
    id: leaf.id, name: leaf.name, status: leaf.status,
    statusLabel: leaf.statusLabel, attempts: leaf.attempts,
  }));
  const active = [];
  const walk = (node, path) => {
    if (node.kind === 'leaf') {
      if (node.status === 'running' || node.status === 'waiting') {
        const item = {
          id: node.id, name: node.name, status: node.status, statusLabel: node.statusLabel,
          path: path.map((entry) => ({ ...entry })), displayPath: path.map((entry) => entry.name).join(' › '),
        };
        const reason = expectedReason(node);
        if (reason !== undefined) item.reason = reason;
        active.push(item);
      }
      return;
    }
    const nextPath = [...path, { id: node.id, name: node.name }];
    for (const child of node.children) walk(child, nextPath);
  };
  walk(annotated, []);
  const exceptions = EXCEPTION_STATUSES.filter((status) => counts[status] > 0)
    .map((status) => ({ status, label: STATUS_LABELS[status], count: counts[status] }));
  const rootStatus = annotated.status;
  return {
    enabled: true,
    snapshot: {
    rootId: current.rootId,
    revision: current.revision,
    treeVersion: record.treeVersion,
    rootName: annotated.name,
    rootStatus,
    rootStatusLabel: STATUS_LABELS[rootStatus],
    completed: counts.completed,
    total: leaves.length,
    statusCounts: counts,
    exceptions,
    segments,
    active,
    tree: projectNode(annotated, []),
    trust: {
      stale,
      syncAnomaly: Boolean(record.syncAnomaly),
      staleMessage: stale ? '超过 10 秒没有新的有效信号；保留上次状态，不表示失败。' : null,
      syncMessage: record.syncAnomaly ? '上一次有效状态已保留；下一条有效快照到达后恢复。' : null,
    },
    updatedAt: record.lastAcceptedAt,
    lastSignalAt: record.lastSignalAt,
    staleAfterMs: record.staleMs,
    receivedAt: now,
    },
  };
}

const defaultScheduler = {
  now: () => Date.now(),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

/**
 * One in-process store holding per-session facts. It is intentionally not a
 * persistence layer and not a client controller.
 */
export class ProgressStore {
  constructor(options = {}) {
    const scheduler = options.scheduler ?? {};
    // Keep the injected scheduler as the receiver: valid schedulers may be
    // class instances whose timer methods rely on `this`.
    this.scheduler = {
      now: scheduler.now ? scheduler.now.bind(scheduler) : defaultScheduler.now,
      setInterval: scheduler.setInterval ? scheduler.setInterval.bind(scheduler) : defaultScheduler.setInterval,
      clearInterval: scheduler.clearInterval ? scheduler.clearInterval.bind(scheduler) : defaultScheduler.clearInterval,
      setTimeout: scheduler.setTimeout ? scheduler.setTimeout.bind(scheduler) : defaultScheduler.setTimeout,
      clearTimeout: scheduler.clearTimeout ? scheduler.clearTimeout.bind(scheduler) : defaultScheduler.clearTimeout,
    };
    this.heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS;
    this.staleMs = options.staleMs ?? STALE_MS;
    this.records = new Map();
    this.listeners = new Set();
    if (options.onChange) this.listeners.add(options.onChange);
    this.destroyed = false;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _emit(sessionId, kind, extra = {}) {
    const event = { sessionId, kind, ...extra };
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch { /* subscribers cannot break task facts */ }
    }
  }

  _newRecord() {
    return {
      enabled: true, current: null, retiredIds: new Set(), retiredRecords: new Map(),
      executing: false, lastSignalAt: 0, lastAcceptedAt: 0, syncAnomaly: false,
      stale: false, treeVersion: 0, heartbeatHandle: null, staleHandle: null, staleMs: this.staleMs,
    };
  }

  _record(sessionId) {
    let record = this.records.get(sessionId);
    if (!record) {
      record = this._newRecord();
      this.records.set(sessionId, record);
    }
    return record;
  }

  _clearTimers(record) {
    if (record.heartbeatHandle !== null) {
      this.scheduler.clearInterval(record.heartbeatHandle);
      record.heartbeatHandle = null;
    }
    if (record.staleHandle !== null) {
      this.scheduler.clearTimeout(record.staleHandle);
      record.staleHandle = null;
    }
  }

  _refreshTimers(sessionId) {
    const record = this.records.get(sessionId);
    if (!record) return;
    this._clearTimers(record);
    if (this.destroyed || !record.enabled || !record.current) return;
    const now = this.scheduler.now();
    const tree = record.current.tree;
    if (record.executing && !isSettledNode(tree)) {
      record.heartbeatHandle = this.scheduler.setInterval(() => this._heartbeat(sessionId), this.heartbeatMs);
    }
    const { monitor } = freshnessState(record, now);
    if (monitor) {
      const delay = Math.max(1, record.lastSignalAt + this.staleMs + 1 - now);
      record.staleHandle = this.scheduler.setTimeout(() => this._staleTick(sessionId), delay);
    }
  }

  _heartbeat(sessionId) {
    const record = this.records.get(sessionId);
    if (!record || !record.enabled || !record.current || !record.executing || this.destroyed) return;
    const wasStale = freshnessState(record, this.scheduler.now()).stale;
    record.lastSignalAt = this.scheduler.now();
    record.stale = false;
    this._refreshTimers(sessionId);
    this._emit(sessionId, 'activity', { heartbeat: true, recoveredFromStale: wasStale });
  }

  _staleTick(sessionId) {
    const record = this.records.get(sessionId);
    if (!record || !record.enabled || !record.current || this.destroyed) return;
    record.staleHandle = null;
    const { stale, monitor } = freshnessState(record, this.scheduler.now());
    if (stale && !record.stale) {
      record.stale = true;
      this._emit(sessionId, 'trust', { reason: 'stale' });
    } else if (!stale && monitor) {
      this._refreshTimers(sessionId);
    }
  }

  /** Current serializable state for a session (enabled but no task has snapshot:null). */
  view(sessionId) {
    return projectSession(this.records.get(sessionId), this.scheduler.now());
  }

  /** Test/diagnostic read-only view of a retired root's system-adjusted record. */
  retiredView(sessionId, rootId) {
    const record = this.records.get(sessionId);
    const retired = record?.retiredRecords.get(rootId);
    if (!retired) return null;
    const annotated = deriveTree(retired.tree);
    const counts = countTree(annotated);
    return {
      rootId: retired.rootId, rootName: annotated.name, rootStatus: annotated.status,
      rootStatusLabel: STATUS_LABELS[annotated.status], completed: counts.completed,
      statusCounts: counts, tree: deriveTree(retired.tree),
    };
  }

  /** Marker for tests and adapters: has this session ever accepted current facts? */
  hasTask(sessionId) {
    const record = this.records.get(sessionId);
    return Boolean(record?.enabled && record.current);
  }

  _markAnomaly(sessionId) {
    const record = this.records.get(sessionId);
    if (!record || !record.enabled) return;
    // No valid task yet: nothing visible is created or stored.
    if (!record.current) return;
    if (!record.syncAnomaly) {
      record.syncAnomaly = true;
      this._emit(sessionId, 'trust', { reason: 'sync' });
    }
  }

  _replaceCurrent(sessionId, record, snapshot, tree, attempts, previousRootId = null) {
    const now = this.scheduler.now();
    const previous = record.current;
    if (previous) {
      record.retiredIds.add(previous.rootId);
      const oldTree = cloneNode(previous.tree);
      const oldCounts = countTree(oldTree);
      const retiredTree = isSettledNode(oldTree)
        ? oldTree : markInterrupted(oldTree, new Set(['pending', 'running', 'waiting']), oldCounts).tree;
      record.retiredRecords.set(previous.rootId, {
        rootId: previous.rootId, revision: previous.revision, tree: retiredTree,
        attempts: new Map(previous.attempts), at: now,
      });
    }
    record.current = {
      rootId: snapshot.rootId, revision: snapshot.revision, raw: cloneSnapshot(snapshot),
      rawKey: snapshotContentKey(snapshot), tree, attempts, acceptedAt: now,
    };
    record.lastSignalAt = now;
    record.lastAcceptedAt = now;
    record.syncAnomaly = false;
    record.stale = false;
    record.treeVersion += 1;
    this._refreshTimers(sessionId);
  }

  /**
   * Submit a protocol object. Never throws for bad input or subscriber failures.
   * Outcomes: accepted | idempotent | ignored | disabled | rejected.
   */
  report(sessionId, input) {
    if (this.destroyed) return { outcome: 'disabled', reason: '进度服务不可用' };
    try {
      let record = this.records.get(sessionId);
      if (!record) {
        record = this._newRecord();
        this.records.set(sessionId, record);
      }
      // Retired-root late snapshots are ignored as a class, even if malformed.
      if (isPlainObject(input) && typeof input.rootId === 'string' && record.retiredIds.has(input.rootId)) {
        return { outcome: 'ignored', reason: '旧根任务已退役' };
      }

      let snapshot;
      // Repositories re-send the whole tree. They may echo a leaf the host
      // already marked interrupted, but advanceTree below permits that only
      // when the exact leaf was already interrupted. New roots stay strict.
      try { snapshot = validateSnapshot(input, { allowInterrupted: true }); }
      catch (error) { this._markAnomaly(sessionId); return { outcome: 'rejected', reason: error.message }; }

      // A root id may have been retired via a shape-valid envelope after the map check above.
      if (record.retiredIds.has(snapshot.rootId)) {
        return { outcome: 'ignored', reason: '旧根任务已退役' };
      }

      const now = this.scheduler.now();
      const current = record.current;
      if ((!current || current.rootId !== snapshot.rootId)
        && leavesOf(snapshot.root).some((leaf) => leaf.status === 'interrupted')) {
        this._markAnomaly(sessionId);
        return { outcome: 'rejected', reason: '新任务不能上报系统状态 interrupted' };
      }
      if (current && current.rootId === snapshot.rootId) {
        if (snapshot.revision === current.revision) {
          if (snapshotContentKey(snapshot) === current.rawKey) {
            // Idempotent retry: no task change, no announcement. It still
            // proves the reporter is alive, and a valid retry resolves a
            // previous sync warning without inventing a new task state.
            const wasStale = freshnessState(record, now).stale;
            const wasAnomaly = record.syncAnomaly;
            record.lastSignalAt = now;
            record.stale = false;
            record.syncAnomaly = false;
            this._refreshTimers(sessionId);
            if (wasAnomaly) this._emit(sessionId, 'trust', { reason: 'sync-recovered' });
            else if (wasStale) this._emit(sessionId, 'activity', { recoveredFromStale: true });
            return { outcome: 'idempotent', reason: '内容等价的重复提交', changed: false };
          }
          this._markAnomaly(sessionId);
          return { outcome: 'rejected', reason: '同一修订号的内容不同' };
        }
        if (snapshot.revision < current.revision) {
          this._markAnomaly(sessionId);
          return { outcome: 'rejected', reason: '修订号低于当前版本' };
        }
        const before = projectSession(record, now).snapshot;
        let advanced;
        try {
          advanced = advanceTree(current.tree, current.attempts, snapshot.root, snapshot.rootId);
          advanced.tree = deriveTree(advanced.tree);
        } catch (error) {
          this._markAnomaly(sessionId);
          return { outcome: 'rejected', reason: error.message };
        }
        const oldSnapshot = record.current;
        record.current = {
          ...oldSnapshot, revision: snapshot.revision, raw: cloneSnapshot(snapshot),
          rawKey: snapshotContentKey(snapshot), tree: advanced.tree,
          attempts: advanced.attempts, acceptedAt: now,
        };
        record.lastSignalAt = now;
        record.lastAcceptedAt = now;
        const wasAnomaly = record.syncAnomaly;
        record.syncAnomaly = false;
        record.stale = false;
        this._refreshTimers(sessionId);
        const after = projectSession(record, now).snapshot;
        const taskChanged = stableStringify(taskShape(before)) !== stableStringify(taskShape(after));
        if (taskChanged) {
          record.treeVersion += 1;
          this._emit(sessionId, 'state', { reason: 'snapshot' });
        } else if (wasAnomaly) {
          this._emit(sessionId, 'trust', { reason: 'sync-recovered' });
        }
        return { outcome: 'accepted', reason: taskChanged ? '已更新' : '已受理（步骤无变化）', changed: taskChanged };
      }

      // New root: validate as a fresh task before touching the current one.
      let tree;
      const attempts = new Map();
      try {
        initialAttempts(snapshot.root, attempts);
        tree = deriveTree(cloneSnapshot(snapshot).root);
      } catch (error) {
        this._markAnomaly(sessionId);
        return { outcome: 'rejected', reason: error.message };
      }
      this._replaceCurrent(sessionId, record, snapshot, tree, attempts);
      this._emit(sessionId, 'state', { reason: 'new-root' });
      return { outcome: 'accepted', reason: '已开始新任务', changed: true };
    } catch (error) {
      // The progress boundary must never break a caller.
      try { this._markAnomaly(sessionId); } catch { /* ignore */ }
      return { outcome: 'rejected', reason: '内部校验失败' };
    }
  }

  /** Host observed the session is executing / just did persistent work. */
  noteActivity(sessionId, { executing = false } = {}) {
    try {
      const record = this._record(sessionId);
      const now = this.scheduler.now();
      const wasStale = Boolean(record.current && freshnessState(record, now).stale);
      if (executing === true) record.executing = true;
      if (record.current) {
        record.lastSignalAt = now;
        record.stale = false;
      }
      this._refreshTimers(sessionId);
      if (record.enabled) this._emit(sessionId, 'activity', { recoveredFromStale: wasStale });
    } catch { /* liveness must not break the runtime */ }
  }

  /** Runtime stopped executing (may later start again without closing the turn). */
  setExecuting(sessionId, executing) {
    try {
      const record = this._record(sessionId);
      record.executing = Boolean(executing);
      if (executing) this.noteActivity(sessionId, { executing: true });
      else this._refreshTimers(sessionId);
    } catch { /* ignore */ }
  }

  /**
   * A normal user-turn end. With waiting leaves, only running leaves interrupt;
   * without them every non-settled leaf interrupts (including pending).
   */
  turnEnd(sessionId) {
    try {
      const record = this.records.get(sessionId);
      if (record) record.executing = false;
      if (!record || !record.current) {
        if (record) this._refreshTimers(sessionId);
        return { changed: false };
      }
      const before = projectSession(record, this.scheduler.now()).snapshot;
      const tree = cloneNode(record.current.tree);
      const leaves = leavesOf(tree);
      const hasWaiting = leaves.some((leaf) => leaf.status === 'waiting');
      const statuses = new Set(hasWaiting ? ['running'] : ['pending', 'running', 'waiting']);
      const counts = countTree(tree);
      const result = markInterrupted(tree, statuses, counts);
      if (result.changed) {
        record.current = { ...record.current, tree: result.tree };
        record.treeVersion += 1;
        this._refreshTimers(sessionId);
        this._emit(sessionId, 'state', { reason: 'turn-end' });
      } else {
        this._refreshTimers(sessionId);
      }
      return { changed: result.changed };
    } catch { return { changed: false }; }
  }

  /**
   * Manual switch. Disabling hides the bar and pauses timers while keeping the
   * current facts so that switching back on restores the same task. Reports
   * and runtime activity still update those hidden facts; retired roots remain
   * permanently blocked. Enabling clears transient trust warnings and resumes
   * timers for the preserved task.
   */
  setEnabled(sessionId, enabled) {
    try {
      const record = this._record(sessionId);
      const next = Boolean(enabled);
      if (record.enabled === next) return { enabled: next, changed: false };
      if (!next) {
        this._clearTimers(record);
        record.enabled = false;
        this._emit(sessionId, 'state', { reason: 'disabled' });
        return { enabled: false, changed: true };
      }
      record.enabled = true;
      record.syncAnomaly = false;
      if (record.current) {
        // The switch itself is fresh liveness; avoid flashing the bar as stale
        // immediately when the user returns to a task that was hidden.
        record.lastSignalAt = this.scheduler.now();
        record.stale = false;
      }
      this._refreshTimers(sessionId);
      this._emit(sessionId, 'state', { reason: 'enabled' });
      return { enabled: true, changed: true };
    } catch { return { enabled: Boolean(enabled), changed: false }; }
  }

  isEnabled(sessionId) {
    return this.records.get(sessionId)?.enabled !== false;
  }

  /** Session close: no state or retired identifiers outlive the session. */
  disposeSession(sessionId) {
    const record = this.records.get(sessionId);
    if (!record) return;
    this._clearTimers(record);
    this.records.delete(sessionId);
  }

  dispose() {
    this.destroyed = true;
    for (const record of this.records.values()) this._clearTimers(record);
    this.records.clear();
    this.listeners.clear();
  }
}

/** Strip trust/revision noise for "did the user-visible task facts change?" */
function taskShape(snapshot) {
  if (!snapshot) return null;
  return {
    rootId: snapshot.rootId, rootName: snapshot.rootName, rootStatus: snapshot.rootStatus,
    completed: snapshot.completed, total: snapshot.total, statusCounts: snapshot.statusCounts,
    segments: snapshot.segments, active: snapshot.active, tree: snapshot.tree,
  };
}
