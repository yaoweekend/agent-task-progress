import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const clientSource = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');

// Values created inside the VM carry that realm's prototypes; compare their data shapes.
const plain = (value) => JSON.parse(JSON.stringify(value));

function loadPlugin(extraSandbox = {}) {
  let plugin;
  const fakeReact = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children };
    },
    Component: class {
      constructor(props) { this.props = props; }
    },
  };
  const { matchMedia, ...sandboxExtras } = extraSandbox;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(definition) {
          assert.equal(definition.id, '@local/dsh-agent-task-progress');
          plugin = definition.factory((name) => {
            assert.equal(name, 'react');
            return fakeReact;
          });
        },
      },
      ...(matchMedia ? { matchMedia } : {}),
    },
    setTimeout,
    clearTimeout,
    ...sandboxExtras,
  };
  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' });
  assert.ok(plugin, 'client module should register through the module loader');
  return plugin;
}

function expand(node) {
  if (node === null || node === undefined || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.flatMap(expand);
  if (typeof node.type === 'function') {
    const props = { ...node.props, children: node.children.length === 1 ? node.children[0] : node.children };
    return expand(node.type(props));
  }
  return { ...node, children: node.children.flatMap(expand) };
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return (node.children || []).map(textOf).join('');
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const item of node) walk(item, visit); return; }
  visit(node);
  for (const child of node.children || []) walk(child, visit);
}

function sampleSnapshot(overrides = {}) {
  return {
    rootId: 'root',
    revision: 7,
    rootName: '发布准备',
    rootStatus: 'running',
    completed: 2,
    total: 5,
    statusCounts: {
      pending: 1, running: 1, waiting: 1, completed: 2, failed: 1,
      skipped: 0, cancelled: 0, interrupted: 0,
    },
    exceptions: [{ status: 'failed', label: '失败', count: 1 }],
    segments: [
      { id: 'a', name: '需求确认', status: 'completed', attempts: 1 },
      { id: 'b', name: '构建', status: 'running', attempts: 2 },
      { id: 'c', name: '等待审批', status: 'waiting', attempts: 0 },
      { id: 'd', name: '部署', status: 'failed', attempts: 3 },
      { id: 'e', name: '归档', status: 'unknown', attempts: 0 },
    ],
    active: [
      { id: 'b', name: '构建', status: 'running', displayPath: '发布 › 验证', reason: '正在打包' },
      { id: 'c', name: '等待审批', status: 'waiting', path: [{ name: '发布' }, { name: '验证' }], reason: '等待人工确认' },
    ],
    tree: {
      id: 'root', name: '发布准备', kind: 'container', mode: 'parallel', status: 'running',
      completed: 2, total: 5,
      children: [
        { id: 'a', name: '需求确认', kind: 'leaf', status: 'completed', completed: 1, total: 1, attempts: 1 },
        {
          id: 'verify', name: '发布 › 验证', kind: 'container', mode: 'sequence', status: 'running',
          completed: 0, total: 2,
          children: [
            { id: 'b', name: '构建', kind: 'leaf', status: 'running', completed: 0, total: 1, attempts: 2, reason: '正在打包' },
            { id: 'c', name: '等待审批', kind: 'leaf', status: 'waiting', completed: 0, total: 1, attempts: 0, reason: '等待人工确认' },
          ],
        },
        { id: 'd', name: '部署', kind: 'leaf', status: 'failed', completed: 0, total: 1, attempts: 3, reason: '端口被占用' },
        { id: 'e', name: '归档', kind: 'leaf', status: 'pending', completed: 0, total: 1, attempts: 0 },
      ],
    },
    trust: { stale: false, syncAnomaly: false },
    ...overrides,
  };
}

test('client registers two slots and two locale dictionaries through the documented loader', () => {
  const plugin = loadPlugin();
  assert.deepEqual(plain(plugin.inject), ['slots', 'locale']);
  assert.equal(typeof plugin.apply, 'function');

  const locales = [];
  const slots = [];
  const disposers = [];
  const ctx = {
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    locale: {
      register(namespace, language, dictionary) {
        locales.push({ namespace, language, dictionary });
        return () => {};
      },
      bind(namespace) {
        assert.equal(namespace, 'agentTaskProgress');
        return (key) => plugin.__test.DICT.zh[key] || key;
      },
    },
    slots: {
      inject(name, callback) {
        const registration = callback();
        slots.push({ name, ...registration });
      },
      register(options, component) {
        return { options, component };
      },
    },
  };
  plugin.apply(ctx);
  assert.deepEqual(locales.map((item) => item.language).sort(), ['en', 'zh']);
  assert.ok(locales.every((item) => item.namespace === 'agentTaskProgress'));
  assert.deepEqual(slots.map((item) => item.name).sort(), [
    'conversation.input.overlay',
    'conversation.session.header.utilities',
  ]);
  const bar = slots.find((item) => item.name === 'conversation.input.overlay');
  const setting = slots.find((item) => item.name === 'conversation.session.header.utilities');
  assert.equal(bar.options.id, 'agent-task-progress-bar');
  assert.equal(setting.options.id, 'agent-task-progress-setting');
  assert.equal(bar.options.inject().t('progressLabel'), '任务进度');
  assert.equal(setting.options.inject().t('settingLabel'), '任务进度显示');
  assert.equal(typeof setting.component, 'function');
  for (const dispose of disposers) dispose();
});

test('display projection preserves leaf order, equal segments, counts and active paths', () => {
  const { buildDisplay } = loadPlugin().__test;
  const display = buildDisplay({ enabled: true, snapshot: sampleSnapshot() });
  assert.ok(display);
  assert.equal(display.rootId, 'root');
  assert.equal(buildDisplay({ enabled: true, snapshot: sampleSnapshot({ rootId: '' }) }).rootId, '');
  assert.equal(buildDisplay({ enabled: true, snapshot: sampleSnapshot({ rootId: 7 }) }).rootId, '');
  assert.equal(display.rootName, '发布准备');
  assert.equal(display.completed, 2);
  assert.equal(display.total, 5);
  assert.equal(display.percent, 40);
  assert.deepEqual(plain(display.segments.map((item) => item.id)), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(plain(display.segments.map((item) => item.status)), ['completed', 'running', 'waiting', 'failed', 'pending']);
  assert.deepEqual(plain(display.counts), [
    { status: 'failed', count: 1 },
    { status: 'running', count: 1 },
    { status: 'waiting', count: 1 },
    { status: 'pending', count: 1 },
  ]);
  assert.equal(display.active[0].displayPath, '发布 › 验证');
  assert.equal(display.active[1].displayPath, '发布 › 验证');
  assert.deepEqual(plain(display.trust), { stale: false, syncAnomaly: false });
});

test('display projection hides absent or disabled work and never throws on malformed snapshots', () => {
  const { buildDisplay } = loadPlugin().__test;
  assert.equal(buildDisplay(undefined), null);
  assert.equal(buildDisplay({ enabled: false, snapshot: sampleSnapshot() }), null);
  assert.equal(buildDisplay({ enabled: true, snapshot: null }), null);
  assert.equal(buildDisplay({ enabled: true, snapshot: { segments: [], tree: {} } }), null);
  const malformed = { enabled: true, snapshot: { segments: [{ id: 'x', status: 'mystery' }], tree: { kind: 'leaf', name: 'x', status: 'mystery' } } };
  const display = buildDisplay(malformed);
  assert.equal(display.total, 1);
  assert.equal(display.segments[0].status, 'pending');
  assert.equal(display.rootStatus, 'pending');
  assert.deepEqual(plain(display.active), []);
  assert.ok(buildDisplay({ enabled: true, snapshot: { segments: [null], tree: {} } }) === null);
});

test('accessible summary includes root, status, count and trust wording', () => {
  const plugin = loadPlugin();
  const { buildDisplay, buildAriaLabel } = plugin.__test;
  const t = (key) => plugin.__test.DICT.zh[key] || key;
  const normal = buildAriaLabel(buildDisplay({ enabled: true, snapshot: sampleSnapshot() }), t);
  assert.match(normal, /任务进度/);
  assert.match(normal, /发布准备/);
  assert.match(normal, /进行中/);
  assert.match(normal, /已完成 2 \/ 5/);
  assert.doesNotMatch(normal, /暂无更新|同步异常/);

  const stale = buildAriaLabel(buildDisplay({ enabled: true, snapshot: sampleSnapshot({ trust: { stale: true, syncAnomaly: false } }) }), t);
  assert.match(stale, /暂无更新/);
  assert.doesNotMatch(stale, /同步异常/);
  const anomaly = buildAriaLabel(buildDisplay({ enabled: true, snapshot: sampleSnapshot({ trust: { stale: true, syncAnomaly: true } }) }), t);
  assert.match(anomaly, /同步异常/);
});

test('details render status labels, full nested tree, attempts, reasons and caveats as plain text', () => {
  const plugin = loadPlugin();
  const { buildDisplay, Details } = plugin.__test;
  const t = (key) => plugin.__test.DICT.zh[key] ?? key;
  const display = buildDisplay({ enabled: true, snapshot: sampleSnapshot({ trust: { stale: true, syncAnomaly: true } }) });
  const root = expand(Details({ display, t, id: 'atp-details-session' }));
  assert.equal(root.type, 'div');
  assert.equal(root.props.role, 'dialog');
  assert.equal(root.props.id, 'atp-details-session');
  const text = textOf(root);
  assert.match(text, /发布准备/);
  assert.match(text, /已完成 2 \/ 5 · 40%/);
  assert.match(text, /当前在做/);
  assert.match(text, /发布 › 验证/);
  assert.match(text, /正在打包/);
  assert.match(text, /等待人工确认/);
  assert.match(text, /步骤/);
  assert.match(text, /尝试 ×2/);
  assert.match(text, /尝试 ×3/);
  assert.match(text, /端口被占用/);
  assert.match(text, /同步异常/);
  assert.match(text, /暂无更新/);
  assert.match(text, /失败 1/);
  assert.match(text, /未开始 1/);
  assert.equal((text.match(/尝试 ×/g) || []).length, 2);
  assert.equal((text.match(/端口被占用/g) || []).length, 1);

  let leafCount = 0;
  let branchCount = 0;
  walk(root, (node) => {
    if (typeof node.props?.className === 'string') {
      if (node.props.className.split(' ').includes('atp-leaf')) leafCount += 1;
      if (node.props.className.split(' ').includes('atp-branch')) branchCount += 1;
    }
  });
  assert.equal(leafCount, 5);
  assert.equal(branchCount, 1);
});

test('appearance preferences validate, persist, migrate old sizes and reset safely', () => {
  const backing = new Map();
  const storage = {
    getItem(key) { return backing.has(key) ? backing.get(key) : null; },
    setItem(key, value) { backing.set(key, String(value)); },
  };
  const plugin = loadPlugin({ localStorage: storage });
  const api = plugin.__test;

  assert.deepEqual(plain(api.DEFAULT_PREFS), { theme: 'auto', color: 'auto', size: 50, style: 'segments', customColor: '#4f7cff' });
  assert.deepEqual(plain(api.SIZE_OPTIONS), [0, 50, 100]);
  assert.deepEqual(plain(api.COLOR_OPTIONS), ['auto', 'sky', 'iris', 'graphite', 'sunset', 'mint', 'amber', 'berry', 'custom']);
  assert.deepEqual(plain(api.COLOR_CHOICES).map((choice) => choice.id), ['auto', 'sky', 'iris', 'graphite', 'sunset', 'mint', 'amber', 'berry']);
  assert.deepEqual(plain(api.normalizePrefs(null)), plain(api.DEFAULT_PREFS));
  assert.deepEqual(plain(api.normalizePrefs({ theme: 'neon', color: 'iris', size: 'huge', style: 'neon' })), {
    theme: 'auto', color: 'iris', size: 50, style: 'segments', customColor: '#4f7cff',
  });
  for (const [legacy, expected] of [['compact', 0], ['regular', 50], ['comfortable', 100], ['37', 37], [' 42.6 ', 43], [-5, 0], [250, 100], [Number.NaN, 50], [null, 50]]) {
    assert.equal(api.normalizeSize(legacy), expected, `size ${String(legacy)} should normalize to ${expected}`);
  }
  for (const value of [0, 17, 33, 50, 66, 83, 100]) {
    assert.equal(api.normalizeSize(value), value);
    assert.equal(plain(api.normalizePrefs({ ...api.DEFAULT_PREFS, size: value })).size, value);
  }
  assert.deepEqual(plain(api.normalizePrefs({ color: 'custom', customColor: '#A1B2C3' })).customColor, '#a1b2c3');
  assert.equal(plain(api.normalizePrefs({ color: 'custom', customColor: 'not-a-color' })).customColor, api.DEFAULT_CUSTOM_COLOR);
  assert.equal(api.customAccentContrast('#f4f4f4'), 'rgb(9 17 29)');
  assert.equal(api.customAccentContrast('#202020'), 'rgb(255 255 255)');
  assert.equal(api.isDefaultPrefs(api.DEFAULT_PREFS), true);
  assert.equal(api.isDefaultPrefs({ theme: 'dark', color: 'iris', size: 0, style: 'arcade' }), false);
  assert.equal(api.isDefaultPrefs({ ...api.DEFAULT_PREFS, size: 51 }), false);
  assert.equal(api.isDefaultPrefs({ ...api.DEFAULT_PREFS, style: 'ribbon' }), true);

  api.setPreferences({ theme: 'dark' });
  assert.deepEqual(plain(api.getPreferencesSnapshot()), { theme: 'dark', color: 'auto', size: 50, style: 'segments', customColor: '#4f7cff' });
  assert.deepEqual(JSON.parse(backing.get(api.PREF_STORAGE_KEY)), { theme: 'dark', color: 'auto', size: 50, style: 'segments', customColor: '#4f7cff' });
  api.setPreferences({ color: 'graphite', size: 73 });
  assert.deepEqual(plain(api.getPreferencesSnapshot()), { theme: 'dark', color: 'graphite', size: 73, style: 'segments', customColor: '#4f7cff' });
  assert.deepEqual(JSON.parse(backing.get(api.PREF_STORAGE_KEY)), { theme: 'dark', color: 'graphite', size: 73, style: 'segments', customColor: '#4f7cff' });
  api.setPreferences({ style: 'arcade' });
  assert.deepEqual(plain(api.getPreferencesSnapshot()), { theme: 'dark', color: 'graphite', size: 73, style: 'arcade', customColor: '#4f7cff' });
  assert.deepEqual(JSON.parse(backing.get(api.PREF_STORAGE_KEY)), { theme: 'dark', color: 'graphite', size: 73, style: 'arcade', customColor: '#4f7cff' });
  api.setPreferences({ style: 'orbit' });
  assert.deepEqual(plain(api.getPreferencesSnapshot()), { theme: 'dark', color: 'graphite', size: 73, style: 'orbit', customColor: '#4f7cff' });
  assert.equal(JSON.parse(backing.get(api.PREF_STORAGE_KEY)).style, 'orbit');
  api.setPreferences({ size: 'comfortable' });
  assert.equal(plain(api.getPreferencesSnapshot()).size, 100, 'legacy string sizes remain accepted at runtime');
  api.setPreferences({ size: 120 });
  assert.equal(plain(api.getPreferencesSnapshot()).size, 100);
  api.setPreferences({ size: 41 });
  assert.equal(JSON.parse(backing.get(api.PREF_STORAGE_KEY)).size, 41);
  api.setPreferences({ color: 'custom', customColor: '#A1B2c3' });
  assert.deepEqual(plain(api.getPreferencesSnapshot()), { theme: 'dark', color: 'custom', size: 41, style: 'orbit', customColor: '#a1b2c3' });
  assert.equal(JSON.parse(backing.get(api.PREF_STORAGE_KEY)).customColor, '#a1b2c3');
  api.setPreferences({ style: 'ribbon' });
  assert.equal(plain(api.getPreferencesSnapshot()).style, 'segments', 'a removed style supplied at runtime should fall back to the default');
  assert.equal(JSON.parse(backing.get(api.PREF_STORAGE_KEY)).style, 'segments');

  api.resetPreferences();
  assert.deepEqual(plain(api.getPreferencesSnapshot()), plain(api.DEFAULT_PREFS));
  assert.deepEqual(JSON.parse(backing.get(api.PREF_STORAGE_KEY)), plain(api.DEFAULT_PREFS));

  backing.set(api.PREF_STORAGE_KEY, '{not-json');
  assert.deepEqual(plain(api.loadPreferences()), plain(api.DEFAULT_PREFS));
  backing.set(api.PREF_STORAGE_KEY, JSON.stringify({ theme: 'light', color: 'sky', size: 'compact' }));
  assert.deepEqual(plain(api.loadPreferences()), { theme: 'light', color: 'sky', size: 0, style: 'segments', customColor: '#4f7cff' });
  backing.set(api.PREF_STORAGE_KEY, JSON.stringify({ theme: 'dark', color: 'custom', size: 'compact', style: 'arcade', customColor: '#FEDCBA' }));
  assert.deepEqual(plain(api.loadPreferences()), { theme: 'dark', color: 'custom', size: 0, style: 'arcade', customColor: '#fedcba' });
  backing.set(api.PREF_STORAGE_KEY, JSON.stringify({ theme: 'light', color: 'mint', size: 87, style: 'arcade' }));
  assert.deepEqual(plain(api.loadPreferences()), { theme: 'light', color: 'mint', size: 87, style: 'arcade', customColor: '#4f7cff' });
  backing.set(api.PREF_STORAGE_KEY, JSON.stringify({ theme: 'dark', color: 'iris', size: 73, style: 'orbit' }));
  assert.deepEqual(plain(api.loadPreferences()), { theme: 'dark', color: 'iris', size: 73, style: 'orbit', customColor: '#4f7cff' });
  for (const retired of ['ribbon', 'ruler']) {
    backing.set(api.PREF_STORAGE_KEY, JSON.stringify({ theme: 'dark', color: 'iris', size: 'comfortable', style: retired }));
    assert.deepEqual(plain(api.loadPreferences()), {
      theme: 'dark', color: 'iris', size: 100, style: 'segments', customColor: '#4f7cff',
    });
  }
});

test('terminal roots can be dismissed per session without reusing another root id', () => {
  const backing = new Map();
  const storage = {
    getItem(key) { return backing.has(key) ? backing.get(key) : null; },
    setItem(key, value) { backing.set(key, String(value)); },
  };
  const plugin = loadPlugin({ sessionStorage: storage });
  const api = plugin.__test;

  for (const status of ['completed', 'failed', 'skipped', 'cancelled', 'interrupted']) {
    assert.equal(api.isTerminalStatus(status), true, `${status} should be terminal`);
  }
  for (const status of ['pending', 'running', 'waiting', 'unknown']) {
    assert.equal(api.isTerminalStatus(status), false, `${status} should not be terminal`);
  }

  assert.equal(api.readDismissedRoot('session-a'), null);
  api.rememberDismissedRoot('session-a', 'root-1');
  assert.equal(api.readDismissedRoot('session-a'), 'root-1');
  assert.equal(api.readDismissedRoot('session-b'), null);
  api.rememberDismissedRoot('session-a', 'root-2');
  assert.equal(api.readDismissedRoot('session-a'), 'root-2');
  api.rememberDismissedRoot('session-b', 'root-1');
  assert.equal(api.readDismissedRoot('session-b'), 'root-1');
  assert.equal(JSON.parse(backing.get(api.DISMISS_STORAGE_KEY))['session-a'], 'root-2');
  api.forgetDismissedRoot('session-a');
  assert.equal(api.readDismissedRoot('session-a'), null);
  assert.equal(api.readDismissedRoot('session-b'), 'root-1');
  assert.equal('session-a' in JSON.parse(backing.get(api.DISMISS_STORAGE_KEY)), false);

  for (let index = 0; index < 70; index += 1) api.rememberDismissedRoot(`bulk-${index}`, `root-${index}`);
  const map = JSON.parse(backing.get(api.DISMISS_STORAGE_KEY));
  const keys = Object.keys(map);
  assert.equal(keys.length, 64);
  assert.equal(keys[0], 'bulk-6');
  assert.equal(map[keys[keys.length - 1]], 'root-69');

  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(api.readDismissedRoot('session-a', broken), null);
  assert.doesNotThrow(() => api.rememberDismissedRoot('session-a', 'root-1', broken));
  assert.doesNotThrow(() => api.forgetDismissedRoot('session-a', broken));
  assert.doesNotThrow(() => api.forgetDismissedRoot('', storage));
  backing.set(api.DISMISS_STORAGE_KEY, '[invalid');
  assert.equal(api.readDismissedRoot('session-a'), null);
  assert.doesNotThrow(() => api.forgetDismissedRoot('session-a'));
});

test('fluid sizes interpolate continuously and reservations keep bars and panels clear of content', () => {
  const api = loadPlugin().__test;
  const samples = [0, 10, 25, 37, 50, 64, 73, 90, 100];
  for (const style of api.STYLE_OPTIONS) {
    let previous = null;
    for (const value of samples) {
      const metrics = plain(api.sizeMetrics(style, value));
      assert.equal(metrics.size, value);
      assert.ok(metrics.pad > 0 && metrics.hit > metrics.thickness);
      assert.equal(metrics.hit, metrics.height + metrics.pad * 2);
      if (style === 'segments') {
        assert.ok(metrics.thickness >= 8 && metrics.thickness <= 14);
        assert.equal(metrics.height, metrics.thickness);
      } else if (style === 'arcade') {
        assert.ok(metrics.thickness >= 8 && metrics.thickness <= 14);
        assert.equal(metrics.height, metrics.head + metrics.gap + metrics.thickness);
        assert.ok(metrics.head >= 14 && metrics.gap >= 2 && metrics.fontSize >= 10);
      } else {
        assert.ok(metrics.thickness >= 3.5 && metrics.thickness <= 6);
        assert.ok(metrics.ring >= 40 && metrics.ring <= 64);
        assert.equal(metrics.height, metrics.ring);
        assert.ok(metrics.gap >= 8 && metrics.fontSize >= 10 && metrics.titleSize >= 12 && metrics.metaSize >= 9.5);
      }
      if (previous) {
        assert.ok(metrics.thickness >= previous.thickness, 'thickness must grow monotonically');
        assert.ok(metrics.hit >= previous.hit, 'hit area must grow monotonically');
        assert.ok(metrics.hit > previous.hit, 'strictly larger sizes produce strictly larger targets');
      }
      previous = { ...metrics, size: value };
      const contentTop = 900;
      const panelHeight = 320;
      const top = api.progressTop(contentTop, style, value);
      assert.equal(top, Math.floor(contentTop - metrics.hit - api.BAR_EDGE_GAP), 'top uses integer pixels and rounds toward a larger safe gap');
      assert.ok(top + metrics.hit <= contentTop - api.BAR_EDGE_GAP, 'the complete bar sits strictly above the composer content');
      const closedReservation = api.progressReservation(style, value, 0);
      assert.equal(closedReservation, Math.ceil(metrics.hit + api.BAR_EDGE_GAP * 2));
      const seatTop = contentTop - closedReservation;
      assert.ok(top - seatTop >= api.BAR_EDGE_GAP && top - seatTop < api.BAR_EDGE_GAP + 1, 'rounded padding keeps the bar edge gap without overlap');
      const openReservation = api.progressReservation(style, value, panelHeight);
      const seatTopOpen = contentTop - openReservation;
      const panelTop = top - api.PANEL_GAP - panelHeight;
      assert.ok(seatTopOpen <= panelTop - api.BAR_EDGE_GAP, 'reserved padding fully contains the open panel and its edge gap');
      const shiftedTextBottom = contentTop - 16 - openReservation;
      assert.ok(panelTop - shiftedTextBottom >= 20, 'conversation text keeps its original gap above the open panel');
      assert.equal(api.progressReservation(style, value, -50), closedReservation, 'negative panel measurements are ignored');
    }
  }
  assert.equal(api.sizeMetrics('segments', 25).thickness, 9);
  assert.equal(api.sizeMetrics('segments', 75).thickness, 12);
  assert.equal(api.sizeMetrics('segments', 25).pad, 8);
  assert.equal(api.sizeMetrics('segments', 75).pad, 8.5);
  assert.equal(api.sizeMetrics('arcade', 25).hit, 36);
  assert.equal(api.sizeMetrics('arcade', 75).hit, 44);
  assert.equal(api.sizeMetrics('orbit', 25).hit, 55);
  assert.equal(api.sizeMetrics('orbit', 75).hit, 71);
  assert.equal(api.sizeMetrics('segments', 999).size, 100);
  assert.equal(api.sizeMetrics('segments', -99).size, 0);
  assert.equal(api.sizeLabelKey(24), 'size_compact');
  assert.equal(api.sizeLabelKey(25), 'size_regular');
  assert.equal(api.sizeLabelKey(75), 'size_regular');
  assert.equal(api.sizeLabelKey(76), 'size_comfortable');
  assert.equal(api.panelHeightLimit(100, 'arcade', 100), 96, 'tiny viewports keep an accessible scrollable minimum');
  assert.equal(api.panelHeightLimit(1400, 'segments', 0), 480, 'large viewports keep the panel readable but bounded');
  assert.equal(api.panelHeightLimit(420, 'segments', 50), 216, 'shorter viewports keep a readable band for the conversation');
  assert.equal(api.panelHeightLimit(610, 'arcade', 100), 384, 'narrow windows cap the panel while preserving message space');
});

test('details expose gear-gated appearance settings with palette and continuous size control', () => {
  const plugin = loadPlugin();
  const { buildDisplay, Details, DEFAULT_PREFS, SIZE_OPTIONS } = plugin.__test;
  const t = (key) => plugin.__test.DICT.zh[key] ?? key;
  const display = buildDisplay({ enabled: true, snapshot: sampleSnapshot() });
  const base = { display, t, id: 'atp-details-session' };

  const closed = expand(Details(base));
  let closedGear = null;
  walk(closed, (node) => { if (node.props && 'data-atp-gear' in node.props) closedGear = node; });
  assert.ok(closedGear);
  assert.equal(closedGear.type, 'button');
  assert.equal(closedGear.props.type, 'button');
  assert.equal(closedGear.props['aria-label'], '外观设置');
  assert.equal(closedGear.props['aria-expanded'], false);
  assert.equal(closedGear.children[0].type, 'svg');
  assert.equal(closed.props['data-atp-view'], 'details');
  assert.doesNotMatch(textOf(closed), /外观设置|强调色|恢复默认/);

  const changes = [];
  let resets = 0;
  let toggles = 0;
  const open = expand(Details({
    ...base, settingsOpen: true,
    preferences: { theme: 'dark', color: 'iris', size: 64, style: 'arcade', customColor: '#4f7cff' },
    onToggleSettings: () => { toggles += 1; },
    onChangePreferences: (patch) => changes.push(plain(patch)),
    onResetPreferences: () => { resets += 1; },
  }));
  assert.equal(open.props['data-atp-view'], 'settings');
  assert.equal(open.props['aria-label'], '外观设置');
  let gear = null;
  let reset = null;
  const radios = [];
  const ranges = [];
  const colorInputs = [];
  const sizePresets = [];
  walk(open, (node) => {
    if (node.props && 'data-atp-gear' in node.props) gear = node;
    if (node.type === 'button' && node.props?.className === 'atp-reset') reset = node;
    if (node.type === 'input' && node.props?.type === 'radio') radios.push(node);
    if (node.type === 'input' && node.props?.type === 'range') ranges.push(node);
    if (node.type === 'input' && node.props?.type === 'color') colorInputs.push(node);
    if (node.type === 'button' && node.props?.['data-atp-size-preset'] !== undefined) sizePresets.push(node);
  });
  assert.ok(gear);
  assert.equal(gear.props['aria-expanded'], true);
  assert.equal(gear.props['aria-label'], '返回任务详情');
  gear.props.onClick();
  assert.equal(toggles, 1);

  const text = textOf(open);
  for (const label of ['外观设置', '主题', '强调色', '尺寸', '样式', '跟随 DSH', '雾白', '墨夜', '自动', '晴空', '鸢尾', '石墨', '晚霞', '薄荷', '琥珀', '莓果', '自定义', '紧凑', '标准', '舒适', '经典分段', '街机加载', '星环表盘', '恢复默认', '更改会自动保存']) {
    assert.ok(text.includes(label), 'settings should include ' + label);
  }
  assert.equal(radios.length, 14, 'theme, accent and style radios include Orbit; size no longer uses fixed radios');
  assert.deepEqual(radios.filter((radio) => radio.props.checked).map((radio) => radio.props.value).sort(), ['arcade', 'dark', 'iris']);
  assert.doesNotMatch(text, /流光丝带|仪表刻尺/);
  assert.equal(sizePresets.length, 3);
  assert.equal(sizePresets.map((button) => button.props['data-atp-size-preset']).join(','), SIZE_OPTIONS.map(String).join(','));
  assert.equal(sizePresets.map((button) => button.props['aria-pressed']).join(','), 'false,false,false', 'a value between presets should not be misrepresented as a preset');
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].props.type, 'range');
  assert.equal(ranges[0].props.min, 0);
  assert.equal(ranges[0].props.max, 100);
  assert.equal(ranges[0].props.step, 1);
  assert.equal(ranges[0].props.value, 64);
  assert.equal(ranges[0].props['aria-label'], '尺寸滑块');
  assert.equal(ranges[0].props['aria-valuetext'], '标准 · 64%');
  assert.match(text, /64%/);
  assert.equal(colorInputs.length, 1);
  assert.equal(colorInputs[0].props.value, '#4f7cff');
  assert.equal(colorInputs[0].props['aria-label'], '选择自定义强调色');
  assert.equal(radios.find((radio) => radio.props.value === 'auto' && radio.props.name.endsWith('-color')).props.checked, false);
  radios.find((radio) => radio.props.name.endsWith('-theme') && radio.props.value === 'light').props.onChange();
  radios.find((radio) => radio.props.name.endsWith('-color') && radio.props.value === 'sky').props.onChange();
  radios.find((radio) => radio.props.name.endsWith('-style') && radio.props.value === 'segments').props.onChange();
  radios.find((radio) => radio.props.name.endsWith('-style') && radio.props.value === 'orbit').props.onChange();
  assert.deepEqual(changes, [{ theme: 'light' }, { color: 'sky' }, { style: 'segments' }, { style: 'orbit' }]);
  changes.length = 0;
  sizePresets.find((button) => button.props['data-atp-size-preset'] === '100').props.onClick();
  ranges[0].props.onChange({ target: { value: '73' } });
  ranges[0].props.onChange({ target: { value: '0' } });
  colorInputs[0].props.onChange({ target: { value: '#A1B2C3' } });
  assert.deepEqual(changes, [{ size: 100 }, { size: 73 }, { size: 0 }, { color: 'custom', customColor: '#a1b2c3' }]);

  const custom = expand(Details({
    ...base, settingsOpen: true,
    preferences: { theme: 'dark', color: 'custom', size: 100, style: 'arcade', customColor: '#a1b2c3' },
  }));
  let customChoice = null;
  let customInput = null;
  walk(custom, (node) => {
    if (node.props?.['data-atp-choice'] === 'color:custom') customChoice = node;
    if (node.type === 'input' && node.props?.type === 'color') customInput = node;
  });
  assert.ok(customChoice?.props.className.includes('atp-choice--selected'));
  assert.equal(customInput.props.value, '#a1b2c3');
  assert.match(textOf(custom), /#A1B2C3/);
  let customRange = null;
  let customPreset = null;
  walk(custom, (node) => {
    if (node.type === 'input' && node.props?.type === 'range') customRange = node;
    if (node.type === 'button' && node.props?.['data-atp-size-preset'] === '100') customPreset = node;
  });
  assert.equal(customRange.props.value, 100);
  assert.equal(customRange.props['aria-valuetext'], '舒适 · 100%');
  assert.equal(customPreset.props['aria-pressed'], true);
  assert.equal(reset.props.disabled, false);
  reset.props.onClick();
  assert.equal(resets, 1);

  const defaults = expand(Details({
    ...base, settingsOpen: true, preferences: DEFAULT_PREFS,
    onResetPreferences: () => {},
  }));
  let defaultReset = null;
  let defaultRange = null;
  let defaultPreset = null;
  walk(defaults, (node) => {
    if (node.type === 'button' && node.props?.className === 'atp-reset') defaultReset = node;
    if (node.type === 'input' && node.props?.type === 'range') defaultRange = node;
    if (node.type === 'button' && node.props?.['data-atp-size-preset'] === '50') defaultPreset = node;
  });
  assert.equal(defaultReset.props.disabled, true);
  assert.equal(defaultRange.props.value, 50);
  assert.equal(defaultRange.props['aria-valuetext'], '标准 · 50%');
  assert.equal(defaultPreset.props['aria-pressed'], true);
});


test('three progress faces are distinct: classic segments, unified arcade fill and compact Orbit dial', () => {
  const plugin = loadPlugin();
  const api = plugin.__test;
  assert.deepEqual(plain(api.STYLE_OPTIONS), ['segments', 'arcade', 'orbit']);
  assert.deepEqual(plain(api.STYLE_METRICS.arcade), {
    compact: { size: 0, thickness: 8, pad: 4, head: 14, gap: 2, fontSize: 10, height: 24, hit: 32 },
    regular: { size: 50, thickness: 10, pad: 5, head: 16, gap: 4, fontSize: 11, height: 30, hit: 40 },
    comfortable: { size: 100, thickness: 14, pad: 6, head: 18, gap: 4, fontSize: 13, height: 36, hit: 48 },
  });
  assert.deepEqual(plain(api.STYLE_METRICS.orbit), {
    compact: { size: 0, thickness: 3.5, pad: 4, ring: 40, gap: 8, fontSize: 10, titleSize: 12, metaSize: 9.5, height: 40, hit: 48 },
    regular: { size: 50, thickness: 4.5, pad: 6, ring: 50, gap: 10, fontSize: 12, titleSize: 13, metaSize: 10.5, height: 50, hit: 62 },
    comfortable: { size: 100, thickness: 6, pad: 8, ring: 64, gap: 14, fontSize: 15, titleSize: 15, metaSize: 12, height: 64, hit: 80 },
  });
  for (const size of ['compact', 'regular', 'comfortable']) {
    assert.deepEqual(plain(api.STYLE_METRICS.segments[size]), plain(api.SIZE_METRICS[size]));
  }
  assert.deepEqual(Object.keys(api.STYLE_METRICS).sort(), ['arcade', 'orbit', 'segments']);
  const display = api.buildDisplay({ enabled: true, snapshot: sampleSnapshot() });
  const zones = plain(api.buildZones(display));
  assert.deepEqual(zones, [
    { status: 'completed', count: 1 },
    { status: 'running', count: 1 },
    { status: 'failed', count: 1 },
    { status: 'waiting', count: 1 },
    { status: 'pending', count: 1 },
  ]);
  assert.deepEqual(plain(api.buildZones({ ...display, segments: [] })), []);

  const faces = {};
  for (const style of api.STYLE_OPTIONS) {
    const face = api.ProgressFace({
      display, preferences: { ...api.DEFAULT_PREFS, style }, t: (key) => api.DICT.zh[key] ?? key,
    });
    faces[style] = plain(face);
    const expanded = expand(face);
    assert.equal(expanded.props['aria-hidden'], 'true', `${style} visual face is decorative`);
    if (style === 'segments') {
      let segments = 0;
      walk(expanded, (node) => { if (String(node.props?.className || '').split(' ').includes('atp-seg')) segments += 1; });
      assert.equal(segments, 5);
      assert.equal(expanded.props.className, 'atp-bar atp-bar--segments');
    } else if (style === 'arcade') {
      let zonesRendered = 0;
      let fills = 0;
      let fill = null;
      let hasRail = false;
      walk(expanded, (node) => {
        const classes = String(node.props?.className || '').split(' ');
        if (classes.includes('atp-zone')) zonesRendered += 1;
        if (classes.includes('atp-arcade-fill')) { fills += 1; fill = node; }
        if (classes.includes(`atp-bar--${style}`)) hasRail = true;
      });
      assert.equal(zonesRendered, 0, 'arcade must not paint a stack of status-colored zones');
      assert.equal(fills, 1, 'arcade should paint one continuous fill');
      assert.equal(fill.props.style.width, '40.00%');
      assert.equal(hasRail, true, `${style} should render its own rail`);
      assert.match(textOf(expanded), /2 \/ 5/);
      assert.match(textOf(expanded), /40%/);
    } else {
      let orbitFills = 0;
      let orbitFill = null;
      let orbitPercent = '';
      walk(expanded, (node) => {
        const classes = String(node.props?.className || '').split(' ');
        if (classes.includes('atp-orbit-fill')) { orbitFills += 1; orbitFill = node; }
        if (classes.includes('atp-orbit-percent')) orbitPercent = textOf(node);
        assert.equal(classes.includes('atp-seg') || classes.includes('atp-arcade-fill') || classes.includes('atp-zone'), false);
      });
      assert.equal(expanded.props.className, 'atp-orbit-shell');
      assert.equal(orbitFills, 1, 'Orbit should render exactly one radial fill');
      assert.equal(orbitFill.type, 'circle');
      assert.equal(orbitFill.props.strokeDashoffset, 60);
      assert.equal(orbitPercent, '40%');
      assert.match(textOf(expanded), /进行中/);
      assert.match(textOf(expanded), /2 \/ 5 步/);
      assert.match(textOf(expanded), /当前：/);
    }
  }
  assert.equal(faces.arcade.props.className, 'atp-bar-shell atp-bar-shell--arcade');

  const mid = api.ProgressFace({
    display, fractions: [0.25, 0.15, 0.08, 0.08, 0.08, 0.06, 0.05, 0.25],
    preferences: { ...api.DEFAULT_PREFS, style: 'arcade' }, t: (key) => api.DICT.zh[key] ?? key,
  });
  let midFill = null;
  walk(expand(mid), (node) => { if (String(node.props?.className || '').includes('atp-arcade-fill')) midFill = node; });
  assert.equal(midFill.props.style.width, '25.00%', 'fill width follows the interpolated completion fraction');
  assert.match(textOf(expand(mid)), /2 \/ 5/);
  assert.match(textOf(expand(mid)), /40%/, 'numeric readouts stay at the latest real snapshot');
  assert.equal(api.completionFraction(display, undefined), 0.4);
  assert.equal(api.completionFraction(display, [0.25, 0.15, 0.08, 0.08, 0.08, 0.06, 0.05, 0.25]), 0.25);

  const orbitMid = api.ProgressFace({
    display, fractions: [0.25, 0.15, 0.08, 0.08, 0.08, 0.06, 0.05, 0.25],
    preferences: { ...api.DEFAULT_PREFS, style: 'orbit' }, t: (key) => api.DICT.zh[key] ?? key,
  });
  let orbitMidFill = null;
  walk(expand(orbitMid), (node) => { if (String(node.props?.className || '').includes('atp-orbit-fill')) orbitMidFill = node; });
  assert.equal(orbitMidFill.props.strokeDashoffset, 75, 'ring fill follows only the interpolated completion fraction');
  assert.match(textOf(expand(orbitMid)), /40%/, 'Orbit percentage stays at the latest real snapshot');
  const orbitDone = api.ProgressFace({
    display: api.buildDisplay({ enabled: true, snapshot: sampleSnapshot({
      status: 'completed', completed: 5, total: 5,
      statusCounts: { completed: 5 },
      segments: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: '任务 ' + id, status: 'completed', attempts: 1 })),
    }) }),
    preferences: { ...api.DEFAULT_PREFS, style: 'orbit' }, t: (key) => api.DICT.zh[key] ?? key,
  });
  let orbitDoneFill = null;
  walk(expand(orbitDone), (node) => { if (String(node.props?.className || '').includes('atp-orbit-fill')) orbitDoneFill = node; });
  assert.equal(orbitDoneFill.props.strokeDashoffset, 0);
  assert.match(textOf(expand(orbitDone)), /100%/);
  assert.match(textOf(expand(orbitDone)), /5 \/ 5 步/);
});

test('progress interpolation is continuous, monotonic on completion and exact at both ends', () => {
  const api = loadPlugin().__test;
  assert.ok(api.PROGRESS_ANIMATION_MS >= 1200, 'the real-snapshot transition should be visibly slow');
  const before = api.buildDisplay({ enabled: true, snapshot: sampleSnapshot({
    completed: 1, total: 5, statusCounts: { pending: 1, running: 1, waiting: 1, completed: 1, failed: 1 },
  }) });
  const later = api.buildDisplay({ enabled: true, snapshot: sampleSnapshot({
    completed: 2, total: 5,
    statusCounts: { pending: 1, running: 0, waiting: 1, completed: 2, failed: 1 },
    segments: [
      { id: 'a', name: '需求确认', status: 'completed', attempts: 1 },
      { id: 'b', name: '构建', status: 'completed', attempts: 2 },
      { id: 'c', name: '等待审批', status: 'waiting', attempts: 0 },
      { id: 'd', name: '部署', status: 'failed', attempts: 3 },
      { id: 'e', name: '归档', status: 'unknown', attempts: 0 },
    ],
  }) });
  const from = plain(api.progressFractions(before));
  const to = plain(api.progressFractions(later));
  assert.equal(from.reduce((sum, value) => sum + value, 0), 1);
  assert.equal(to.reduce((sum, value) => sum + value, 0), 1);
  assert.equal(from[0], 0.2);
  assert.equal(from[1], 0.2);
  assert.equal(to[0], 0.4);
  assert.equal(to[1], 0);
  assert.ok(Array.isArray(api.progressFractions(null)) && api.progressFractions(null).every((value) => value === 0));
  const points = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((progress) => plain(api.progressAnimation(from, to, progress)));
  assert.deepEqual(points[0], from);
  assert.deepEqual(points[points.length - 1], to);
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    assert.ok(current[0] > previous[0], 'completed width should grow every sample');
    assert.ok(current[1] < previous[1], 'running width should shrink every sample');
    assert.ok(Math.abs(current.reduce((sum, value) => sum + value, 0) - 1) < 1e-12, 'fractions must keep filling the rail');
    for (const value of current) assert.ok(value >= 0 && value <= 1);
  }
  assert.deepEqual(plain(api.progressAnimation(from, to, -1)), from);
  assert.deepEqual(plain(api.progressAnimation(from, to, 2)), to);
  assert.equal(api.sameFractions([0.5, 0.5], [0.5, 0.5]), true);
  assert.equal(api.sameFractions([0.5, 0.5], [0.5, 0.25]), false);
  assert.equal(api.sameFractions([0.5], [0.5, 0.5]), false);
  assert.equal(api.prefersReducedProgressMotion(), false);
  const reduced = loadPlugin({ matchMedia: () => ({ matches: true }) }).__test;
  assert.equal(reduced.prefersReducedProgressMotion(), true);
});

test('both dictionaries stay complete and the CSS covers every status, appearance options and motion fallback', () => {
  const plugin = loadPlugin();
  const { DICT, STATUSES, CSS } = plugin.__test;
  assert.deepEqual(Object.keys(DICT.zh).sort(), Object.keys(DICT.en).sort());
  for (const status of STATUSES) {
    assert.ok(DICT.zh[`status_${status}`]);
    assert.ok(DICT.en[`status_${status}`]);
    assert.ok(CSS.includes(`.atp-status-${status}`));
  }
  assert.equal(STATUSES.length, 8);
  assert.match(CSS, /position:\s*absolute/);
  assert.match(CSS, /bottom:\s*calc\(100% \+ 6px\)/);
  assert.match(CSS, /height:\s*10px/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(CSS, /#[0-9a-fA-F]{3,8}\b/);
  for (const marker of [
    '.atp-dismiss', '.atp-icon-btn', '.atp-settings', '.atp-settings-grid', '.atp-choice-group', '.atp-choice-input', '.atp-reset',
    '.atp-choice-extra', '.atp-choice-custom', '.atp-color-input', '.atp-color-code', '.atp-size-range',
    '.atp-size-control', '.atp-size-presets', '.atp-size-preset', '.atp-size-readout', '.atp-size-unit', '--atp-panel-max-height',
    '.atp-style-grid', '.atp-style-option', '.atp-style-preview', '.atp-bar--segments', '.atp-seg-group',
    '.atp-bar--arcade', '.atp-arcade-fill', '.atp-arcade-count', '.atp-arcade-sep', '.atp-arcade-readout',
    '.atp-bar--arcade::after', '.atp-mini-arcade-fill', '.atp-mini-track--arcade::after', '@keyframes atp-flow',
    '.atp-root[data-atp-style="arcade"]',
    '.atp-orbit-shell', '.atp-orbit-ring', '.atp-orbit-graphic', '.atp-orbit-track', '.atp-orbit-fill',
    '.atp-orbit-percent', '.atp-orbit-copy', '.atp-orbit-statusline', '.atp-orbit-status', '.atp-orbit-steps',
    '.atp-orbit-title', '.atp-mini-orbit', '.atp-mini-orbit-graphic', '.atp-mini-orbit-fill',
    '.atp-root[data-atp-style="orbit"]',
    '.atp-root[data-atp-style="orbit"][data-atp-surface="solid"]',
    '.atp-root[data-atp-theme="light"]', '.atp-root[data-atp-theme="dark"]',
    '.atp-root[data-atp-color="sky"]', '.atp-root[data-atp-color="iris"]', '.atp-root[data-atp-color="graphite"]',
    '.atp-root[data-atp-color="sunset"]', '.atp-root[data-atp-color="mint"]', '.atp-root[data-atp-color="amber"]',
    '.atp-root[data-atp-color="berry"]', '.atp-root[data-atp-color="custom"]',
    '.atp-tone--sunset', '.atp-tone--mint', '.atp-tone--amber', '.atp-tone--berry',
  ]) assert.ok(CSS.includes(marker), `CSS should include ${marker}`);
  for (const key of ['hideProgress', 'settingsLabel', 'closeSettings', 'settingsTitle', 'theme_heading', 'color_heading', 'size_heading', 'style_heading', 'resetSettings', 'style_segments', 'style_arcade', 'style_orbit', 'style_orbit_hint', 'orbit_steps', 'orbit_current', 'color_sunset', 'color_mint', 'color_amber', 'color_berry', 'color_custom', 'color_custom_pick', 'size_slider']) {
    assert.ok(DICT.zh[key]);
    assert.ok(DICT.en[key]);
  }
  for (const retired of ['style_ribbon', 'style_ribbon_hint', 'style_ruler', 'style_ruler_hint']) {
    assert.equal(Object.hasOwn(DICT.zh, retired), false);
    assert.equal(Object.hasOwn(DICT.en, retired), false);
  }
  assert.doesNotMatch(CSS, /ribbon|ruler/i, 'retired style implementation should be gone');
  assert.doesNotMatch(CSS, /data-atp-size=/, 'fixed three-tier CSS size selectors must be gone');
  assert.doesNotMatch(CSS, /atp-arcade-run|atp-zone|atp-mini-zone|atp-mini-track-inner/, 'old stripe and multi-zone rendering must be gone');
  assert.match(CSS, /\.atp-arcade-fill\s*\{[^}]*background:\s*var\(--atp-arcade-fill\)/);
  assert.match(CSS, /\[data-atp-root-status="completed"\]\s*\{[^}]*--atp-arcade-fill:\s*var\(--dsw-alias-state-success-primary\)/);
  assert.match(CSS, /\.atp-bar--arcade::after\s*\{[^}]*animation:\s*atp-flow\s+1\.8s\s+linear\s+infinite/);
  assert.match(CSS, /\.atp-mini-track--arcade::after\s*\{[^}]*animation:\s*atp-flow\s+1\.8s\s+linear\s+infinite/);
  assert.doesNotMatch(CSS, /\.atp-root\[data-atp-style="arcade"\]\s+\.atp-bar--arcade[^{]*\{[^}]*repeating-linear-gradient/);
  assert.match(CSS, /\.atp-root--stale\[data-atp-style="arcade"\]\s+\.atp-bar--arcade::after\s*\{[^}]*animation:\s*none\s*!important/);
  assert.match(CSS, /\.atp-orbit-fill\s*\{[^}]*stroke:\s*var\(--atp-orbit-fill\)/);
  assert.match(CSS, /\.atp-root\[data-atp-style="orbit"\]\[data-atp-root-status="completed"\]\s*\{[^}]*--atp-orbit-fill:\s*var\(--dsw-alias-state-success-primary\)/);
  assert.match(CSS, /\.atp-root--live\[data-atp-style="orbit"\]\s+\.atp-orbit-fill\s*\{[^}]*animation:\s*atp-breathe\s+2\.4s\s+ease-in-out\s+infinite/);
  assert.match(CSS, /\.atp-root--stale\[data-atp-style="orbit"\]\s+\.atp-orbit-fill\s*\{[^}]*animation:\s*none\s*!important/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.atp-orbit-fill[\s\S]*?animation:\s*none\s*!important/);
  assert.equal(plugin.__test.readHostColorScheme(), 'light', 'non-browser test environments fall back to the light host scheme');
  assert.match(CSS, /\.atp-root\[data-atp-style="orbit"\]\[data-atp-surface="solid"\] \.atp-bar-row\s*\{[^}]*background:\s*var\(--dsw-specific-menu\)/);
  assert.match(CSS, /\.atp-dismiss:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  assert.match(CSS, /\.atp-choice-input:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  assert.match(CSS, /\.atp-icon-btn:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.atp-dismiss/s);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.atp-status-running[\s\S]*?background-image:\s*none\s*!important/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.atp-bar--arcade::after[\s\S]*?animation:\s*none\s*!important[\s\S]*?background-image:\s*none\s*!important/);
  assert.match(CSS, /@media \(max-width: 640px\)\s*\{[\s\S]*?\.atp-style-grid\s*\{\s*grid-template-columns:\s*repeat\(2/);
});
