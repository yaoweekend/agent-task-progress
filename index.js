import { readFileSync } from 'node:fs';
import { ProgressStore, PROTOCOL_VERSION, REPORTABLE_STATUSES } from './core.js';

export const name = 'agent-task-progress';
export const PLUGIN_NAME = '@local/dsh-agent-task-progress';
export const TOOL_NAME = 'report_task_progress';
export const STREAM_PATH = '/api/agent-task-progress/stream';
export const TOGGLE_PATH = '/api/agent-task-progress/toggle';

const SKILL_NAME = 'agent-task-progress';
let skillFallback = `# Agent task progress\n\nUse the ${TOOL_NAME} tool to report a single whole-tree snapshot for the current session. Report at task start, whenever a step changes, and when the task reaches a final state. A simple task is one leaf. Never invent the system status interrupted. Keep names short and reasons user-facing. If reporting fails or the tool is unavailable, continue the main task without retrying in a loop.`;
let skillContent = skillFallback;
try {
  skillContent = readFileSync(new URL('./skill/agent-task-progress/SKILL.md', import.meta.url), 'utf8');
} catch { /* Keep the short built-in guidance; the plugin must still start. */ }

const RECEIPTS = {
  accepted: '进度已更新。',
  idempotent: '进度未变化（重复提交已确认）。',
  ignored: '进度未更新：旧任务已退役。可继续主任务。',
  disabled: '本会话已关闭进度显示。可继续主任务。',
  rejected: '进度未更新。可继续主任务。',
};

/** Turn store results into the tiny, non-throwing receipt shown to the agent. */
export function receiptFor(result) {
  const outcome = ['accepted', 'idempotent', 'ignored', 'disabled', 'rejected'].includes(result?.outcome)
    ? result.outcome : 'rejected';
  let message = RECEIPTS[outcome];
  if (outcome === 'accepted' && result?.reason === '已开始新任务') message = '进度已开始新任务。';
  if (outcome === 'rejected' && typeof result?.reason === 'string' && result.reason && result.reason !== '内部校验失败') {
    message = `进度未更新：${result.reason}。可继续主任务。`;
  }
  return { outcome, message, changed: Boolean(result?.changed) };
}

/** JSON schema shared by the parameter definition and the skill examples. */
export const SNAPSHOT_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['version', 'rootId', 'revision', 'root'],
  properties: {
    version: { type: 'integer', description: `协议版本，固定为 ${PROTOCOL_VERSION}。` },
    rootId: { type: 'string', description: '根任务标识。本会话内永不复用；新任务用新的 rootId。' },
    revision: { type: 'integer', description: '同一根内严格递增的正整数；内容变化才加一。' },
    root: {
      type: 'object',
      additionalProperties: true,
      description: '完整任务树根。节点二选一：叶子 {id,name,kind:"leaf",status,reason?}；容器 {id,name,kind:"container",mode:"sequence"|"parallel",children:[...非空]}。每次提交整棵树，不是增量。可上报状态：' + REPORTABLE_STATUSES.join(', ') + '。',
    },
  },
};

export function createTool(store) {
  return {
    name: TOOL_NAME,
    description: 'Report the current session\'s task progress as one complete task-tree snapshot. This is an optional observer only: call at task start, on step changes and final states; never wait, retry in a loop, or stop the main work if it fails. A simple one-step task is a single leaf. Use the agent-task-progress skill for the snapshot shape and naming rules.',
    parameters: SNAPSHOT_PARAMETERS,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['outcome', 'message'],
        properties: {
          outcome: { type: 'string', description: 'accepted | idempotent | rejected | ignored | disabled' },
          message: { type: 'string', description: 'Short receipt; never blocks the main task.' },
          changed: { type: 'boolean', description: 'Whether visible task facts changed.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value?.message ?? '进度未更新。可继续主任务。' }],
    },
    async execute(args, exec) {
      try {
        const sessionId = exec?.agent?.id ?? exec?.agent?.session?.id;
        if (typeof sessionId !== 'string' || sessionId.length === 0) {
          return receiptFor({ outcome: 'rejected', reason: '无法确定当前会话' });
        }
        return receiptFor(store.report(sessionId, args));
      } catch {
        return receiptFor({ outcome: 'rejected', reason: '内部校验失败' });
      }
    },
  };
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function readSessionId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 ? value : null;
}

/** Host adapter: memory-only store, runtime liveness and authenticated browser routes. */
export function apply(ctx) {
  const store = new ProgressStore();
  ctx.effect(() => () => store.dispose(), 'agent-task-progress: store');

  const encoder = new TextEncoder();
  /** @type {Map<string, Set<{send: (text: string) => boolean}>>} */
  const clients = new Map();

  const unsubscribe = store.subscribe((event) => {
    try {
      const set = clients.get(event.sessionId);
      if (!set || set.size === 0) return;
      const payload = {
        type: 'view',
        view: store.view(event.sessionId),
        event: {
          kind: event.kind,
          reason: event.reason ?? null,
          heartbeat: event.heartbeat === true,
          recoveredFromStale: event.recoveredFromStale === true,
        },
      };
      const text = `event: view\ndata: ${JSON.stringify(payload)}\n\n`;
      for (const client of [...set]) if (!client.send(text)) set.delete(client);
      if (set.size === 0) clients.delete(event.sessionId);
    } catch { /* subscriber failure must never reach the store or runtime */ }
  });
  ctx.effect(() => () => { try { unsubscribe(); } catch { /* ignore */ } for (const set of clients.values()) for (const client of [...set]) client.send('event: close\ndata: {}\n\n'); clients.clear(); }, 'agent-task-progress: subscribers');

  // Tool. The skill is optional; a missing/denied tool must not disturb the turn.
  ctx.inject(['tools'], (scope) => {
    scope.effect(() => scope.tools.register(createTool(store)), 'agent-task-progress: report tool');
  });
  ctx.inject(['skills'], (scope) => {
    scope.effect(() => scope.skills.register({
      name: SKILL_NAME,
      description: 'Use when a task has two or more steps, runs slowly or in parallel, waits for confirmation, retries, or changes its plan; also use for a simple one-step task. Explains how to report the whole task tree with report_task_progress. This is an optional observer and must never block the main task.',
      content: skillContent,
      source: 'bundled',
      provider: 'agent-task-progress',
      invocation: { modelInvocable: true, userInvocable: true },
    }), 'agent-task-progress: skill');
  });

  // Runtime liveness. Tool results and assistant stream frames prove the host
  // is still doing work; turn/end is the only reliable per-turn close signal.
  ctx.on('agent/status', (payload) => {
    try {
      const sessionId = readSessionId(payload?.agent?.id);
      if (!sessionId) return;
      if (payload.status === 'running') store.setExecuting(sessionId, true);
      else if (payload.status === 'idle') store.setExecuting(sessionId, false);
    } catch { /* observe only */ }
  });
  ctx.on('agent/assistant-stream', (payload) => {
    try {
      const sessionId = readSessionId(payload?.agent?.id);
      if (sessionId && payload?.frame?.type !== 'end') store.noteActivity(sessionId, { executing: true });
    } catch { /* ignore */ }
  });
  ctx.on('tools/result', (exec) => {
    try {
      const sessionId = readSessionId(exec?.agent?.id);
      if (sessionId) store.noteActivity(sessionId);
    } catch { /* ignore */ }
  });
  ctx.on('session/event', (session, event) => {
    try {
      const sessionId = readSessionId(session?.id);
      if (!sessionId || !event) return;
      if (event.type === 'turn/end') store.turnEnd(sessionId);
      else store.noteActivity(sessionId);
    } catch { /* ignore */ }
  });
  ctx.on('session/disposed', (session) => {
    try {
      const sessionId = readSessionId(session?.id);
      if (sessionId) {
        store.disposeSession(sessionId);
        const set = clients.get(sessionId);
        if (set) {
          for (const client of [...set]) client.send('event: close\ndata: {}\n\n');
          clients.delete(sessionId);
        }
      }
    } catch { /* ignore */ }
  });

  ctx.inject(['connection'], (scope) => {
    scope.effect(() => scope.connection.fetch.register({
      path: STREAM_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const url = new URL(request.url);
          const sessionId = readSessionId(url.searchParams.get('sessionId'));
          if (!sessionId) return jsonResponse({ ok: false, error: '缺少会话标识' }, 400);
          let client;
          let closed = false;
          const stream = new ReadableStream({
            start(controller) {
              const send = (text) => {
                if (closed) return false;
                try { controller.enqueue(encoder.encode(text)); return true; }
                catch { closed = true; return false; }
              };
              client = { send };
              let set = clients.get(sessionId);
              if (!set) { set = new Set(); clients.set(sessionId, set); }
              set.add(client);
              // Reconnect seed: current memory-only view is sent immediately.
              send(`event: view\ndata: ${JSON.stringify({ type: 'view', view: store.view(sessionId), event: { kind: 'connect' } })}\n\n`);
              const remove = () => {
                if (closed) return;
                closed = true;
                const current = clients.get(sessionId);
                if (current) { current.delete(client); if (current.size === 0) clients.delete(sessionId); }
                try { controller.close(); } catch { /* already closed */ }
              };
              if (request.signal) request.signal.addEventListener('abort', remove, { once: true });
            },
            cancel() {
              closed = true;
              const set = clients.get(sessionId);
              if (set) { set.delete(client); if (set.size === 0) clients.delete(sessionId); }
            },
          });
          return new Response(stream, {
            status: 200,
            headers: {
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-cache, no-transform',
              'x-accel-buffering': 'no',
            },
          });
        } catch {
          return jsonResponse({ ok: false, error: '进度流暂时不可用' }, 500);
        }
      },
    }), 'agent-task-progress: event stream');

    scope.effect(() => scope.connection.fetch.register({
      path: TOGGLE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const payload = await request.json();
          const sessionId = readSessionId(payload?.sessionId);
          if (!sessionId || typeof payload?.enabled !== 'boolean') return jsonResponse({ ok: false, error: '参数无效' }, 400);
          const result = store.setEnabled(sessionId, payload.enabled);
          return jsonResponse({ ok: true, enabled: result.enabled, changed: result.changed, view: store.view(sessionId) });
        } catch {
          return jsonResponse({ ok: false, error: '开关暂时不可用' }, 500);
        }
      },
    }), 'agent-task-progress: session switch');
  });
}

export default { name, apply };
