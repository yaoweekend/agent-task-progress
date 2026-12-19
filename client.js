/* DSH Web client module. No build step and no external dependencies beyond React. */
(function () {
  if (typeof window === 'undefined' || !window.__ModuleLoader__) return;

  window.__ModuleLoader__.load({
    id: '@local/dsh-agent-task-progress',
    factory(require) {
      const React = require('react');
      const h = React.createElement;
      const NS = 'agentTaskProgress';
      const STREAM_PATH = '/api/agent-task-progress/stream';
      const TOGGLE_PATH = '/api/agent-task-progress/toggle';
      const PREF_STORAGE_KEY = 'dsh-agent-task-progress:preferences:v1';
      const DISMISS_STORAGE_KEY = 'dsh-agent-task-progress:dismissed:v1';
      const STATUSES = ['pending', 'running', 'waiting', 'completed', 'failed', 'skipped', 'cancelled', 'interrupted'];
      const COUNT_ORDER = ['failed', 'skipped', 'cancelled', 'interrupted', 'running', 'waiting', 'pending'];
      const TERMINAL_STATUSES = Object.freeze(['completed', 'failed', 'skipped', 'cancelled', 'interrupted']);
      const THEME_OPTIONS = Object.freeze(['auto', 'light', 'dark']);
      const COLOR_OPTIONS = Object.freeze(['auto', 'sky', 'iris', 'graphite', 'sunset', 'mint', 'amber', 'berry', 'custom']);
      const SIZE_MIN = 0;
      const SIZE_MAX = 100;
      const SIZE_DEFAULT = 50;
      const SIZE_OPTIONS = Object.freeze([0, 50, 100]);
      const STYLE_OPTIONS = Object.freeze(['segments', 'arcade', 'orbit']);
      const DEFAULT_CUSTOM_COLOR = '#4f7cff';
      const DEFAULT_PREFS = Object.freeze({ theme: 'auto', color: 'auto', size: SIZE_DEFAULT, style: 'segments', customColor: DEFAULT_CUSTOM_COLOR });
      const PROGRESS_ANIMATION_MS = 1600;
      const BAR_EDGE_GAP = 4;
      const PANEL_GAP = 6;
      const PANEL_MESSAGE_RESERVE = 160;
      const ZONE_ORDER = Object.freeze(['completed', 'running', 'failed', 'waiting', 'interrupted', 'skipped', 'cancelled', 'pending']);
      const THEME_CHOICES = Object.freeze([
        { id: 'auto', labelKey: 'theme_auto' },
        { id: 'light', labelKey: 'theme_light' },
        { id: 'dark', labelKey: 'theme_dark' },
      ]);
      const COLOR_CHOICES = Object.freeze([
        { id: 'auto', labelKey: 'color_auto', tone: 'auto' },
        { id: 'sky', labelKey: 'color_sky', tone: 'sky' },
        { id: 'iris', labelKey: 'color_iris', tone: 'iris' },
        { id: 'graphite', labelKey: 'color_graphite', tone: 'graphite' },
        { id: 'sunset', labelKey: 'color_sunset', tone: 'sunset' },
        { id: 'mint', labelKey: 'color_mint', tone: 'mint' },
        { id: 'amber', labelKey: 'color_amber', tone: 'amber' },
        { id: 'berry', labelKey: 'color_berry', tone: 'berry' },
      ]);
      const SIZE_CHOICES = Object.freeze([
        { id: 'compact', value: 0, labelKey: 'size_compact' },
        { id: 'regular', value: 50, labelKey: 'size_regular' },
        { id: 'comfortable', value: 100, labelKey: 'size_comfortable' },
      ]);
      const STYLE_CHOICES = Object.freeze([
        { id: 'segments', labelKey: 'style_segments', hintKey: 'style_segments_hint' },
        { id: 'arcade', labelKey: 'style_arcade', hintKey: 'style_arcade_hint' },
        { id: 'orbit', labelKey: 'style_orbit', hintKey: 'style_orbit_hint' },
      ]);

      function normalizeSize(value) {
        if (typeof value === 'string') {
          const raw = value.trim().toLowerCase();
          if (raw === 'compact') return 0;
          if (raw === 'comfortable') return 100;
          if (raw === 'regular' || raw === '') return SIZE_DEFAULT;
          const numeric = Number(raw);
          if (Number.isFinite(numeric)) return Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(numeric)));
          return SIZE_DEFAULT;
        }
        if (typeof value === 'number' && Number.isFinite(value)) {
          return Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(value)));
        }
        return SIZE_DEFAULT;
      }

      function sizeCurve(value, compact, regular, comfortable) {
        const size = normalizeSize(value);
        return size <= 50
          ? compact + (regular - compact) * (size / 50)
          : regular + (comfortable - regular) * ((size - 50) / 50);
      }

      function sizeLabelKey(value) {
        const size = normalizeSize(value);
        if (size < 25) return 'size_compact';
        if (size > 75) return 'size_comfortable';
        return 'size_regular';
      }

      function sizeMetrics(styleId, value) {
        const size = normalizeSize(value);
        const thickness = sizeCurve(size, 8, 10, 14);
        if (styleId === 'orbit') {
          const pad = sizeCurve(size, 4, 6, 8);
          const ring = sizeCurve(size, 40, 50, 64);
          return Object.freeze({
            size,
            thickness: sizeCurve(size, 3.5, 4.5, 6),
            pad,
            ring,
            gap: sizeCurve(size, 8, 10, 14),
            fontSize: sizeCurve(size, 10, 12, 15),
            titleSize: sizeCurve(size, 12, 13, 15),
            metaSize: sizeCurve(size, 9.5, 10.5, 12),
            height: ring,
            hit: ring + pad * 2,
          });
        }
        if (styleId === 'arcade') {
          const pad = sizeCurve(size, 4, 5, 6);
          const head = sizeCurve(size, 14, 16, 18);
          const gap = sizeCurve(size, 2, 4, 4);
          const fontSize = sizeCurve(size, 10, 11, 13);
          const height = head + gap + thickness;
          return Object.freeze({ size, thickness, pad, head, gap, fontSize, height, hit: height + pad * 2 });
        }
        const pad = sizeCurve(size, 8, 8, 9);
        return Object.freeze({ size, thickness, pad, height: thickness, hit: thickness + pad * 2 });
      }

      function progressReservation(styleId, value, panelHeight) {
        const metrics = sizeMetrics(styleId, value);
        const panel = Math.max(0, Math.ceil(Number(panelHeight) || 0));
        return Math.ceil(metrics.hit + BAR_EDGE_GAP * 2 + (panel > 0 ? panel + PANEL_GAP : 0));
      }

      function progressTop(contentTop, styleId, value) {
        const metrics = sizeMetrics(styleId, value);
        return Math.max(BAR_EDGE_GAP, Math.floor(Number(contentTop || 0) - metrics.hit - BAR_EDGE_GAP));
      }

      function panelHeightLimit(contentTop, styleId, value) {
        const metrics = sizeMetrics(styleId, value);
        // Keep a readable band of the conversation above the panels even in
        // short/narrow windows; the panel itself remains scrollable.
        return Math.max(96, Math.min(480, Math.floor(Number(contentTop || 0) - metrics.hit - 18 - PANEL_MESSAGE_RESERVE)));
      }

      // Preset snapshots stay available for documentation and deep links; every
      // continuous value uses sizeMetrics() above.
      const SIZE_METRICS = Object.freeze({
        compact: sizeMetrics('segments', 0),
        regular: sizeMetrics('segments', 50),
        comfortable: sizeMetrics('segments', 100),
      });
      const STYLE_METRICS = Object.freeze({
        segments: SIZE_METRICS,
        arcade: Object.freeze({
          compact: sizeMetrics('arcade', 0),
          regular: sizeMetrics('arcade', 50),
          comfortable: sizeMetrics('arcade', 100),
        }),
        orbit: Object.freeze({
          compact: sizeMetrics('orbit', 0),
          regular: sizeMetrics('orbit', 50),
          comfortable: sizeMetrics('orbit', 100),
        }),
      });

      const DICT = {
        zh: {
          progressLabel: '任务进度',
          detailsAria: '任务进度详情',
          completed: '已完成',
          activeTitle: '当前在做',
          treeTitle: '步骤',
          attempt: '尝试',
          untitled: '未命名任务',
          mode_sequence: '顺序',
          mode_parallel: '并行',
          status_pending: '未开始',
          status_running: '进行中',
          status_waiting: '等待',
          status_completed: '已完成',
          status_failed: '失败',
          status_skipped: '跳过',
          status_cancelled: '已取消',
          status_interrupted: '已中断',
          staleTitle: '暂无更新',
          staleText: '暂时没有新的有效信号；保留上次状态，不表示失败。',
          syncTitle: '同步异常',
          syncText: '上次有效状态已保留；下一条有效快照到达后恢复。',
          settingText: '进度',
          settingLabel: '任务进度显示',
          settingOn: '任务进度显示已开启，点击关闭',
          settingOff: '任务进度显示已关闭，点击开启',
          settingUnavailable: '进度开关暂时不可用',
          hideProgress: '隐藏进度条',
          settingsLabel: '外观设置',
          closeSettings: '返回任务详情',
          settingsTitle: '外观设置',
          settingsHint: '只影响此浏览器里的进度条外观，修改后立即保存并生效。',
          theme_heading: '主题',
          color_heading: '强调色',
          size_heading: '尺寸',
          style_heading: '样式',
          theme_auto: '跟随 DSH',
          theme_light: '雾白',
          theme_dark: '墨夜',
          color_auto: '自动',
          color_sky: '晴空',
          color_iris: '鸢尾',
          color_graphite: '石墨',
          color_sunset: '晚霞',
          color_mint: '薄荷',
          color_amber: '琥珀',
          color_berry: '莓果',
          color_custom: '自定义',
          color_custom_pick: '选择自定义强调色',
          size_compact: '紧凑',
          size_regular: '标准',
          size_comfortable: '舒适',
          size_slider: '尺寸滑块',
          style_segments: '经典分段',
          style_segments_hint: '等宽分段 · 平滑推进',
          style_arcade: '街机加载',
          style_arcade_hint: '单条充能 · 整条脉冲',
          style_orbit: '星环表盘',
          style_orbit_hint: '紧凑径向环 · 聚焦读数',
          orbit_steps: '步',
          orbit_current: '当前：',
          resetSettings: '恢复默认',
          settingsSaved: '更改会自动保存',
        },
        en: {
          progressLabel: 'Task progress',
          detailsAria: 'Task progress details',
          completed: 'Completed',
          activeTitle: 'In progress',
          treeTitle: 'Steps',
          attempt: 'Attempt',
          untitled: 'Untitled task',
          mode_sequence: 'sequence',
          mode_parallel: 'parallel',
          status_pending: 'Pending',
          status_running: 'Running',
          status_waiting: 'Waiting',
          status_completed: 'Completed',
          status_failed: 'Failed',
          status_skipped: 'Skipped',
          status_cancelled: 'Cancelled',
          status_interrupted: 'Interrupted',
          staleTitle: 'No updates',
          staleText: 'No fresh valid signal recently; the last state is kept, not marked failed.',
          syncTitle: 'Sync issue',
          syncText: 'The last valid state is kept; it recovers when the next valid snapshot arrives.',
          settingText: 'Progress',
          settingLabel: 'Show task progress',
          settingOn: 'Task progress is on. Click to turn off.',
          settingOff: 'Task progress is off. Click to turn on.',
          settingUnavailable: 'The progress switch is temporarily unavailable',
          hideProgress: 'Hide task progress',
          settingsLabel: 'Appearance settings',
          closeSettings: 'Back to task details',
          settingsTitle: 'Appearance',
          settingsHint: 'Changes the progress bar in this browser only. Every change saves and applies immediately.',
          theme_heading: 'Theme',
          color_heading: 'Accent color',
          size_heading: 'Size',
          style_heading: 'Style',
          theme_auto: 'Match DSH',
          theme_light: 'Mist',
          theme_dark: 'Ink',
          color_auto: 'Auto',
          color_sky: 'Sky',
          color_iris: 'Iris',
          color_graphite: 'Graphite',
          color_sunset: 'Sunset',
          color_mint: 'Mint',
          color_amber: 'Amber',
          color_berry: 'Berry',
          color_custom: 'Custom',
          color_custom_pick: 'Choose a custom accent color',
          size_compact: 'Compact',
          size_regular: 'Regular',
          size_comfortable: 'Comfort',
          size_slider: 'Size slider',
          style_segments: 'Classic segments',
          style_segments_hint: 'Equal segments · smooth advance',
          style_arcade: 'Arcade loading',
          style_arcade_hint: 'Single fill · whole-bar pulse',
          style_orbit: 'Orbit dial',
          style_orbit_hint: 'Compact radial ring · focused readout',
          orbit_steps: 'steps',
          orbit_current: 'Now: ',
          resetSettings: 'Reset defaults',
          settingsSaved: 'Changes save automatically',
        },
      };

      function normalizeStatus(status) {
        return STATUSES.includes(status) ? status : 'pending';
      }

      function buildDisplay(view) {
        if (!view || typeof view !== 'object' || view.enabled === false || !view.snapshot || typeof view.snapshot !== 'object') return null;
        const s = view.snapshot;
        if (!Array.isArray(s.segments) || s.segments.length === 0 || !s.tree || typeof s.tree !== 'object') return null;
        const segments = [];
        for (const segment of s.segments) {
          if (!segment || typeof segment !== 'object') continue;
          segments.push({ ...segment, status: normalizeStatus(segment.status) });
        }
        if (segments.length === 0) return null;
        const total = Number.isFinite(s.total) && s.total >= 0 ? s.total : segments.length;
        const completed = Number.isFinite(s.completed) && s.completed >= 0 ? s.completed : 0;
        const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
        const statusCounts = s.statusCounts && typeof s.statusCounts === 'object' ? s.statusCounts : {};
        const counts = [];
        for (const status of COUNT_ORDER) {
          const count = Number(statusCounts[status] || 0);
          if (count > 0) counts.push({ status, count });
        }
        const rawActive = Array.isArray(s.active) ? s.active : [];
        const active = [];
        for (const item of rawActive) {
          if (!item || typeof item !== 'object') continue;
          let displayPath = typeof item.displayPath === 'string' ? item.displayPath : '';
          if (!displayPath && Array.isArray(item.path)) {
            displayPath = item.path.map((entry) => entry && typeof entry.name === 'string' ? entry.name : '').filter(Boolean).join(' › ');
          }
          active.push({
            id: item.id,
            name: typeof item.name === 'string' ? item.name : '',
            status: normalizeStatus(item.status),
            displayPath,
            reason: typeof item.reason === 'string' ? item.reason : '',
          });
        }
        const trust = s.trust && typeof s.trust === 'object' ? s.trust : {};
        return {
          rootId: typeof s.rootId === 'string' ? s.rootId : '',
          rootName: typeof s.rootName === 'string' ? s.rootName : '',
          rootStatus: normalizeStatus(s.rootStatus),
          completed,
          total,
          percent,
          statusCounts,
          counts,
          active,
          segments,
          tree: s.tree,
          trust: { stale: Boolean(trust.stale), syncAnomaly: Boolean(trust.syncAnomaly) },
        };
      }

      // New continuous styles aggregate leaves by semantic status. Adjacent
      // zones share one rail without gaps, so the fractions still add up to
      // the same total the segmented style uses.
      function buildZones(display) {
        if (!display || !Array.isArray(display.segments) || display.segments.length === 0) return [];
        const tally = new Map();
        for (const segment of display.segments) {
          const status = normalizeStatus(segment && segment.status);
          tally.set(status, (tally.get(status) || 0) + 1);
        }
        const zones = [];
        for (const status of ZONE_ORDER) {
          const count = tally.get(status) || 0;
          if (count > 0) zones.push({ status, count });
        }
        return zones;
      }

      // The host only advances progress when a real step changes state. The
      // browser therefore animates between two real snapshots instead of
      // inventing elapsed-progress or extrapolating while the task is idle.
      function progressFractions(display) {
        const fractions = ZONE_ORDER.map(() => 0);
        if (!display || !Array.isArray(display.segments) || display.segments.length === 0) return fractions;
        const tally = new Map();
        for (const segment of display.segments) {
          const status = normalizeStatus(segment && segment.status);
          tally.set(status, (tally.get(status) || 0) + 1);
        }
        return ZONE_ORDER.map((status) => (tally.get(status) || 0) / display.segments.length);
      }

      function progressAnimation(from, to, progress) {
        const target = Array.isArray(to) ? to : [];
        const t = Math.min(1, Math.max(0, Number(progress) || 0));
        const eased = 1 - Math.pow(1 - t, 3);
        return target.map((value, index) => {
          const start = Array.isArray(from) && Number.isFinite(from[index]) ? from[index] : value;
          return start + (value - start) * eased;
        });
      }

      function prefersReducedProgressMotion() {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }

      function readHostColorScheme() {
        if (typeof document === 'undefined' || !document.documentElement) return 'light';
        let declared = '';
        try {
          declared = String(getComputedStyle(document.documentElement).colorScheme || '').toLowerCase();
        } catch (error) {
          declared = '';
        }
        const hasDark = /\bdark\b/.test(declared);
        const hasLight = /\blight\b/.test(declared);
        if (hasDark && !hasLight) return 'dark';
        if (hasLight && !hasDark) return 'light';
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }

      function sameFractions(left, right) {
        if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
        return left.every((value, index) => Math.abs(value - right[index]) <= 1e-9);
      }

      function useSmoothProgress(display) {
        const target = React.useMemo(() => progressFractions(display), [display]);
        const targetKey = target.map((value) => value.toFixed(6)).join('|');
        const rootId = display && display.rootId ? display.rootId : '';
        const [smooth, setSmooth] = React.useState(() => target);
        const smoothRef = React.useRef(smooth);
        const rootRef = React.useRef(rootId);

        React.useEffect(() => {
          const previousRoot = rootRef.current;
          rootRef.current = rootId;
          const raf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
            ? window.requestAnimationFrame.bind(window) : null;
          // React StrictMode runs effects twice on mount. Keep the "from"
          // value in a ref instead of memoizing whether the target changed in
          // the effect itself, so the second run resumes from the same start
          // rather than mistaking the first run for an already-finished one.
          if (!display || previousRoot !== rootId || !raf || prefersReducedProgressMotion()
              || sameFractions(smoothRef.current, target)) {
            smoothRef.current = target;
            setSmooth(target);
            return undefined;
          }
          const from = smoothRef.current.slice();
          let startTime = null;
          let frame = 0;
          const tick = (now) => {
            if (startTime === null) startTime = now;
            const elapsed = Math.max(0, now - startTime);
            if (elapsed >= PROGRESS_ANIMATION_MS) {
              smoothRef.current = target;
              setSmooth(target);
              return;
            }
            const next = progressAnimation(from, target, elapsed / PROGRESS_ANIMATION_MS);
            smoothRef.current = next;
            setSmooth(next);
            frame = raf(tick);
          };
          frame = raf(tick);
          return () => {
            if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
          };
        }, [display, rootId, targetKey]);

        return smooth;
      }

      function buildAriaLabel(display, t) {
        const parts = [
          t('progressLabel'),
          display.rootName || t('untitled'),
          t('status_' + display.rootStatus),
          `${t('completed')} ${display.completed} / ${display.total}`,
        ];
        for (const { status, count } of display.counts) {
          parts.push(`${t('status_' + status)} ${count}`);
        }
        if (display.active.length > 0) {
          parts.push(`${t('activeTitle')}: ${display.active.map((item) =>
            `${item.name || t('untitled')} ${t('status_' + item.status)}`
          ).join('; ')}`);
        }
        if (display.trust.syncAnomaly) parts.push(t('syncTitle'));
        else if (display.trust.stale) parts.push(t('staleTitle'));
        return parts.join(', ');
      }

      // One shared EventSource per session, fanned out to the bar and the setting switch.
      const sessions = new Map();
      const DEFAULT_STATE = Object.freeze({ enabled: true, view: null, connected: false, error: false });

      function publish(entry) {
        entry.state = { enabled: entry.enabled, view: entry.view, connected: entry.connected, error: entry.error };
        for (const listener of [...entry.listeners]) {
          try { listener(); } catch { /* A broken consumer must not break the stream. */ }
        }
      }

      function closeEntry(entry) {
        if (entry.es) {
          try { entry.es.close(); } catch { /* already closed */ }
          entry.es = null;
        }
        entry.connected = false;
      }

      function applyView(entry, view) {
        if (!view || typeof view !== 'object') return;
        entry.enabled = view.enabled !== false;
        entry.view = entry.enabled && view.snapshot ? view : null;
        entry.connected = true;
        entry.error = false;
        publish(entry);
      }

      function openStream(entry) {
        if (typeof EventSource !== 'function') {
          entry.error = true;
          publish(entry);
          return;
        }
        let es;
        try {
          es = new EventSource(`${STREAM_PATH}?sessionId=${encodeURIComponent(entry.id)}`);
        } catch {
          entry.error = true;
          publish(entry);
          return;
        }
        entry.es = es;
        const current = () => entry.es === es;
        es.addEventListener('view', (event) => {
          if (!current()) return;
          try { applyView(entry, JSON.parse(event.data)?.view); } catch { /* ignore a malformed frame, keep the last good view */ }
        });
        es.onopen = () => {
          if (!current()) return;
          entry.connected = true;
          publish(entry);
        };
        es.onerror = () => {
          if (!current()) return;
          entry.connected = false;
          entry.error = true;
          publish(entry);
        };
      }

      function ensureEntry(id) {
        let entry = sessions.get(id);
        if (!entry) {
          entry = {
            id, enabled: true, view: null, connected: false, error: false,
            listeners: new Set(), es: null, state: DEFAULT_STATE,
          };
          sessions.set(id, entry);
        }
        return entry;
      }

      function subscribeView(id, listener) {
        if (!id || typeof id !== 'string') return () => {};
        const entry = ensureEntry(id);
        entry.listeners.add(listener);
        if (!entry.es) openStream(entry);
        return () => {
          entry.listeners.delete(listener);
          if (entry.listeners.size === 0) {
            closeEntry(entry);
            if (sessions.get(id) === entry) sessions.delete(id);
          }
        };
      }

      function peekView(id) {
        if (!id || typeof id !== 'string') return DEFAULT_STATE;
        return sessions.get(id)?.state || DEFAULT_STATE;
      }

      function useProgress(sessionId) {
        const subscribe = React.useCallback((listener) => subscribeView(sessionId, listener), [sessionId]);
        const getSnapshot = React.useCallback(() => peekView(sessionId), [sessionId]);
        return React.useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_STATE);
      }

      async function requestToggle(sessionId, enabled) {
        try {
          const response = await fetch(TOGGLE_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ sessionId, enabled }),
          });
          if (!response.ok) return false;
          const payload = await response.json();
          if (!payload || payload.ok !== true || typeof payload.enabled !== 'boolean') return false;
          const entry = sessions.get(sessionId);
          if (entry) {
            entry.enabled = payload.enabled;
            entry.view = payload.enabled && payload.view && typeof payload.view === 'object' && payload.view.enabled !== false ? payload.view : null;
            entry.connected = true;
            entry.error = false;
            publish(entry);
          }
          return true;
        } catch {
          return false;
        }
      }

      function safeT(t) {
        if (typeof t === 'function') {
          return (key) => {
            try {
              const value = t(key);
              if (typeof value === 'string' && value.length > 0) return value;
            } catch { /* fall through */ }
            return DICT.zh[key] || key;
          };
        }
        return (key) => DICT.zh[key] || key;
      }

      function localStorageOrNull() {
        try {
          return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
        } catch {
          return null;
        }
      }

      function sessionStorageOrNull() {
        try {
          return typeof globalThis.sessionStorage === 'undefined' ? null : globalThis.sessionStorage;
        } catch {
          return null;
        }
      }

      function normalizeCustomColor(value) {
        return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
          ? value.toLowerCase() : DEFAULT_CUSTOM_COLOR;
      }

      function customAccentContrast(value) {
        const hex = normalizeCustomColor(value);
        const channels = [0, 2, 4].map((index) => {
          const channel = parseInt(hex.slice(index + 1, index + 3), 16) / 255;
          return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
        });
        const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
        return luminance > 0.42 ? 'rgb(9 17 29)' : 'rgb(255 255 255)';
      }

      function normalizePrefs(value) {
        const source = value && typeof value === 'object' ? value : {};
        return {
          theme: THEME_OPTIONS.includes(source.theme) ? source.theme : DEFAULT_PREFS.theme,
          color: COLOR_OPTIONS.includes(source.color) ? source.color : DEFAULT_PREFS.color,
          size: normalizeSize(source.size),
          style: STYLE_OPTIONS.includes(source.style) ? source.style : DEFAULT_PREFS.style,
          customColor: normalizeCustomColor(source.customColor),
        };
      }

      function loadPreferences(storage = localStorageOrNull()) {
        if (!storage) return DEFAULT_PREFS;
        try {
          const raw = storage.getItem(PREF_STORAGE_KEY);
          return raw ? normalizePrefs(JSON.parse(raw)) : DEFAULT_PREFS;
        } catch {
          return DEFAULT_PREFS;
        }
      }

      function isDefaultPrefs(prefs) {
        const value = normalizePrefs(prefs);
        return value.theme === DEFAULT_PREFS.theme && value.color === DEFAULT_PREFS.color
          && value.size === DEFAULT_PREFS.size && value.style === DEFAULT_PREFS.style;
      }

      const preferenceStore = { value: loadPreferences(), listeners: new Set() };

      function subscribePreferences(listener) {
        preferenceStore.listeners.add(listener);
        return () => { preferenceStore.listeners.delete(listener); };
      }

      function getPreferencesSnapshot() {
        return preferenceStore.value;
      }

      function publishPreferences(next) {
        const normalized = normalizePrefs(next);
        if (normalized.theme === preferenceStore.value.theme
          && normalized.color === preferenceStore.value.color
          && normalized.size === preferenceStore.value.size
          && normalized.style === preferenceStore.value.style
          && normalized.customColor === preferenceStore.value.customColor) return;
        preferenceStore.value = normalized;
        try {
          localStorageOrNull()?.setItem(PREF_STORAGE_KEY, JSON.stringify(normalized));
        } catch { /* Preferences still apply for this page when storage is unavailable. */ }
        for (const listener of Array.from(preferenceStore.listeners)) {
          try { listener(); } catch { /* Keep one broken subscriber from blocking other views. */ }
        }
      }

      function setPreferences(patch) {
        publishPreferences({ ...preferenceStore.value, ...(patch && typeof patch === 'object' ? patch : {}) });
      }

      function resetPreferences() {
        publishPreferences(DEFAULT_PREFS);
      }

      function usePreferences() {
        return React.useSyncExternalStore(subscribePreferences, getPreferencesSnapshot, () => DEFAULT_PREFS);
      }

      function isTerminalStatus(status) {
        return TERMINAL_STATUSES.includes(normalizeStatus(status));
      }

      function readDismissedRoot(sessionId, storage = sessionStorageOrNull()) {
        if (!sessionId || !storage) return null;
        try {
          const raw = storage.getItem(DISMISS_STORAGE_KEY);
          const map = raw ? JSON.parse(raw) : null;
          return map && typeof map === 'object' && typeof map[sessionId] === 'string' ? map[sessionId] : null;
        } catch {
          return null;
        }
      }

      function rememberDismissedRoot(sessionId, rootId, storage = sessionStorageOrNull()) {
        if (!sessionId || !rootId || !storage) return;
        try {
          const raw = storage.getItem(DISMISS_STORAGE_KEY);
          const parsed = raw ? JSON.parse(raw) : null;
          const map = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
          delete map[sessionId];
          map[sessionId] = rootId;
          const keys = Object.keys(map);
          for (const key of keys.slice(0, Math.max(0, keys.length - 64))) delete map[key];
          storage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(map));
        } catch { /* Hiding still works for this render when session storage is unavailable. */ }
      }

      function forgetDismissedRoot(sessionId, storage = sessionStorageOrNull()) {
        if (!sessionId || !storage) return;
        try {
          const raw = storage.getItem(DISMISS_STORAGE_KEY);
          const parsed = raw ? JSON.parse(raw) : null;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !(sessionId in parsed)) return;
          delete parsed[sessionId];
          storage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(parsed));
        } catch { /* The in-memory state still clears below when storage is unavailable. */ }
      }

      function stateClass(prefix, status) {
        return `${prefix} atp-state--${status}`;
      }

      function GearIcon() {
        return h('svg', {
          width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
        },
          h('circle', { cx: 12, cy: 12, r: 3 }),
          h('path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z' })
        );
      }

      function CloseIcon() {
        return h('svg', {
          width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
          strokeWidth: 2.2, strokeLinecap: 'round', 'aria-hidden': 'true', focusable: 'false',
        }, h('path', { d: 'M6 6l12 12M18 6L6 18' }));
      }

      function ChoiceGroup({ name, title, options, value, onChange, t, scope, extra }) {
        return h('div', { className: 'atp-choice-group', role: 'radiogroup', 'aria-label': title, 'data-atp-group': name },
          h('div', { className: 'atp-settings-label' }, title),
          h('div', { className: 'atp-choice-list' }, options.map((option) => h('label', {
            key: option.id, className: `atp-choice${value === option.id ? ' atp-choice--selected' : ''}`,
            'data-atp-choice': `${name}:${option.id}`,
          },
            h('input', {
              type: 'radio', className: 'atp-choice-input', name: `${scope}-${name}`, value: option.id,
              checked: value === option.id, onChange: () => { if (typeof onChange === 'function') onChange(option.id); },
            }),
            option.tone ? h('span', { className: `atp-tone atp-tone--${option.tone}`, 'aria-hidden': 'true' }) : null,
            h('span', { className: 'atp-choice-label' }, t(option.labelKey))
          ))),
          extra ? h('div', { className: 'atp-choice-extra' }, extra) : null
        );
      }

      function CustomColorControl({ selected, color, onChange, t }) {
        const safeColor = normalizeCustomColor(color);
        return h('label', {
          className: `atp-choice atp-choice-custom${selected ? ' atp-choice--selected' : ''}`,
          'data-atp-choice': 'color:custom',
        },
          h('input', {
            type: 'color', className: 'atp-color-input', value: safeColor,
            'aria-label': t('color_custom_pick'), title: t('color_custom_pick'),
            onChange: (event) => {
              if (typeof onChange === 'function') onChange(normalizeCustomColor(event.target.value));
            },
          }),
          h('span', { className: 'atp-choice-label' }, t('color_custom')),
          h('span', { className: 'atp-color-code', 'aria-hidden': 'true' }, safeColor.toUpperCase())
        );
      }

      function SizeRange({ value, onChange, t }) {
        const size = normalizeSize(value);
        const spoken = `${t(sizeLabelKey(size))} · ${size}%`;
        return h('div', { className: 'atp-size-control' },
          h('input', {
            type: 'range', className: 'atp-size-range', min: SIZE_MIN, max: SIZE_MAX, step: 1,
            value: size, 'aria-label': t('size_slider'), 'aria-valuetext': spoken, title: spoken,
            onChange: (event) => {
              if (typeof onChange === 'function') onChange(normalizeSize(Number(event.target.value)));
            },
          }),
          h('output', { className: 'atp-size-readout', 'data-atp-size-readout': '', 'aria-hidden': 'true' },
            String(size), h('span', { className: 'atp-size-unit' }, '%')
          )
        );
      }

      function SizePresets({ value, onChange, t }) {
        const size = normalizeSize(value);
        return h('div', { className: 'atp-size-presets' }, SIZE_CHOICES.map((option) => h('button', {
          key: option.id, type: 'button',
          className: `atp-choice atp-size-preset${size === option.value ? ' atp-choice--selected' : ''}`,
          'data-atp-size-preset': String(option.value),
          'aria-pressed': size === option.value,
          onClick: () => { if (typeof onChange === 'function') onChange(option.value); },
        }, t(option.labelKey))));
      }

      function SizeGroup({ value, onChange, t }) {
        const size = normalizeSize(value);
        return h('div', {
          className: 'atp-choice-group atp-size-group', role: 'group', 'aria-label': t('size_heading'),
          'data-atp-group': 'size',
        },
          h('div', { className: 'atp-settings-label' }, t('size_heading')),
          h(SizePresets, { value: size, onChange, t }),
          h(SizeRange, { value: size, onChange, t })
        );
      }

      function StylePreview({ style, t }) {
        const tr = typeof t === 'function' ? t : (key) => DICT.zh[key] || key;
        const segments = ['completed', 'completed', 'running', 'waiting', 'failed', 'pending'];
        if (style === 'segments') {
          return h('span', { className: 'atp-style-preview atp-style-preview--segments', 'aria-hidden': 'true' },
            h('span', { className: 'atp-mini-track atp-mini-track--segments' },
              segments.map((status, index) => h('span', {
                key: `${status}-${index}`, className: `atp-mini-seg atp-mini-${status}`,
              }))
            )
          );
        }
        if (style === 'arcade') {
          return h('span', { className: 'atp-style-preview atp-style-preview--arcade', 'aria-hidden': 'true' },
            h('span', { className: 'atp-mini-hud' },
              h('span', { className: 'atp-mini-hud-label' }, 'LOADING'),
              h('span', { className: 'atp-mini-hud-value' }, '64%')
            ),
            h('span', { className: 'atp-mini-track atp-mini-track--arcade' },
              h('span', { className: 'atp-mini-arcade-fill', style: { width: '64%' } })
            )
          );
        }
        if (style === 'orbit') {
          return h('span', { className: 'atp-style-preview atp-style-preview--orbit', 'aria-hidden': 'true' },
            h('span', { className: 'atp-mini-orbit' },
              h('svg', { className: 'atp-mini-orbit-graphic', viewBox: '0 0 36 36', 'aria-hidden': 'true' },
                h('circle', { className: 'atp-mini-orbit-track', cx: 18, cy: 18, r: 14 }),
                h('circle', {
                  className: 'atp-mini-orbit-fill', cx: 18, cy: 18, r: 14, pathLength: 100,
                  strokeDasharray: 100, strokeDashoffset: 43,
                })
              ),
              h('span', { className: 'atp-mini-orbit-value' }, '57%')
            ),
            h('span', { className: 'atp-mini-orbit-copy' },
              h('span', { className: 'atp-mini-orbit-status' }, tr('status_running')),
              h('span', { className: 'atp-mini-orbit-steps' }, `4 / 7 ${tr('orbit_steps')}`)
            )
          );
        }
        return null;
      }

      function StyleChooser({ value, onChange, t, scope }) {
        return h('div', {
          className: 'atp-style-group', role: 'radiogroup', 'aria-label': t('style_heading'),
          'data-atp-group': 'style',
        },
          h('div', { className: 'atp-settings-label' }, t('style_heading')),
          h('div', { className: 'atp-style-grid' }, STYLE_CHOICES.map((option) => h('label', {
            key: option.id,
            className: `atp-style-option${value === option.id ? ' atp-style-option--selected' : ''}`,
            'data-atp-choice': `style:${option.id}`,
          },
            h('input', {
              type: 'radio', className: 'atp-choice-input', name: `${scope}-style`, value: option.id,
              checked: value === option.id,
              onChange: () => { if (typeof onChange === 'function') onChange(option.id); },
            }),
            h(StylePreview, { style: option.id, t }),
            h('span', { className: 'atp-style-copy' },
              h('span', { className: 'atp-style-name' }, t(option.labelKey)),
              h('span', { className: 'atp-style-desc' }, t(option.hintKey))
            )
          )))
        );
      }

      function SettingsView({ t, preferences, onChangePreferences, onResetPreferences, scope }) {
        const prefs = normalizePrefs(preferences);
        const change = (key) => (value) => {
          if (typeof onChangePreferences === 'function') onChangePreferences({ [key]: value });
        };
        const chooseCustomColor = (customColor) => {
          if (typeof onChangePreferences === 'function') onChangePreferences({ color: 'custom', customColor });
        };
        const changeSize = (size) => {
          if (typeof onChangePreferences === 'function') onChangePreferences({ size });
        };
        return h('div', { className: 'atp-settings', 'data-atp-settings': '' },
          h('p', { className: 'atp-settings-hint' }, t('settingsHint')),
          h('div', { className: 'atp-settings-grid' },
            h(ChoiceGroup, { name: 'theme', title: t('theme_heading'), options: THEME_CHOICES, value: prefs.theme, onChange: change('theme'), t, scope }),
            h(ChoiceGroup, {
              name: 'color', title: t('color_heading'), options: COLOR_CHOICES, value: prefs.color,
              onChange: change('color'), t, scope,
              extra: h(CustomColorControl, { selected: prefs.color === 'custom', color: prefs.customColor, onChange: chooseCustomColor, t }),
            }),
            h(SizeGroup, { value: prefs.size, onChange: changeSize, t })
          ),
          h(StyleChooser, { value: prefs.style, onChange: change('style'), t, scope }),
          h('div', { className: 'atp-settings-footer' },
            h('button', {
              type: 'button', className: 'atp-reset', disabled: isDefaultPrefs(prefs),
              onClick: () => { if (typeof onResetPreferences === 'function') onResetPreferences(); },
            }, t('resetSettings')),
            h('span', { className: 'atp-settings-note' }, t('settingsSaved'))
          )
        );
      }

      function TreeNode({ node, t }) {
        if (!node || typeof node !== 'object') return null;
        const status = normalizeStatus(node.status);
        const label = t('status_' + status);
        if (node.kind === 'leaf' || !Array.isArray(node.children)) {
          return h('li', { className: 'atp-node atp-leaf' },
            h('div', { className: 'atp-row' },
              h('span', { className: `atp-swatch atp-status-${status}`, 'aria-hidden': 'true' }),
              h('span', { className: 'atp-name' }, typeof node.name === 'string' ? node.name : ''),
              h('span', { className: `atp-state atp-state--${status}` }, label),
              node.attempts > 1 ? h('span', { className: 'atp-attempt' }, `${t('attempt')} ×${node.attempts}`) : null
            ),
            typeof node.reason === 'string' && node.reason.length > 0 ? h('div', { className: 'atp-reason' }, node.reason) : null
          );
        }
        const children = node.children.map((child, index) => h(TreeNode, { key: child?.id ?? index, node: child, t }));
        const completed = Number.isFinite(node.completed) ? node.completed : 0;
        const total = Number.isFinite(node.total) ? node.total : children.length;
        const mode = node.mode === 'parallel' ? 'parallel' : 'sequence';
        return h('li', { className: 'atp-node atp-branch' },
          h('div', { className: 'atp-row' },
            h('span', { className: 'atp-branch-title' }, typeof node.name === 'string' ? node.name : ''),
            h('span', { className: 'atp-mode' }, t('mode_' + mode)),
            h('span', { className: 'atp-branch-count' }, `${completed}/${total}`),
            h('span', { className: `atp-state atp-state--${status}` }, label)
          ),
          children.length > 0 ? h('ul', { className: 'atp-children' }, children) : null
        );
      }

      function Details({
        display, t, id, preferences = DEFAULT_PREFS, settingsOpen = false,
        onToggleSettings, onChangePreferences, onResetPreferences, panelRef,
      }) {
        const treeNodes = display.tree.kind === 'container' && Array.isArray(display.tree.children) ? display.tree.children : [display.tree];
        const activeNodes = display.active.map((item, index) => h('div', { className: 'atp-active', key: item.id ?? index },
          h('span', { className: `atp-swatch atp-status-${item.status}`, 'aria-hidden': 'true' }),
          h('div', { className: 'atp-active-main' },
            h('div', { className: 'atp-active-top' },
              h('span', { className: 'atp-name' }, item.name),
              h('span', { className: `atp-state atp-state--${item.status}` }, t('status_' + item.status))
            ),
            item.displayPath ? h('div', { className: 'atp-active-path' }, item.displayPath) : null,
            item.reason ? h('div', { className: 'atp-reason' }, item.reason) : null
          )
        ));
        const countNodes = display.counts.map(({ status, count }) => h('span', { className: 'atp-chip', key: status },
          h('span', { className: `atp-swatch atp-status-${status}`, 'aria-hidden': 'true' }),
          h('span', null, `${t('status_' + status)} ${count}`)
        ));
        const trustNodes = [];
        if (display.trust.syncAnomaly) {
          trustNodes.push(h('div', { className: 'atp-trust atp-trust--sync', key: 'sync' },
            h('strong', null, t('syncTitle')), ' · ', t('syncText')
          ));
        }
        if (display.trust.stale) {
          trustNodes.push(h('div', { className: 'atp-trust atp-trust--stale', key: 'stale' },
            h('strong', null, t('staleTitle')), ' · ', t('staleText')
          ));
        }
        const settingsLabel = t(settingsOpen ? 'closeSettings' : 'settingsLabel');
        const head = h('div', { className: 'atp-head' },
          h('div', { className: 'atp-title' }, settingsOpen ? t('settingsTitle') : (display.rootName || t('untitled'))),
          h('div', { className: 'atp-head-actions' },
            settingsOpen ? null : h('div', { className: 'atp-summary' },
              h('span', { className: `atp-state atp-state--${display.rootStatus}` }, t('status_' + display.rootStatus)),
              h('span', { className: 'atp-summary-count' }, `${t('completed')} ${display.completed} / ${display.total} · ${display.percent}%`)
            ),
            h('button', {
              type: 'button', className: 'atp-icon-btn', 'data-atp-gear': '',
              'aria-label': settingsLabel, title: settingsLabel, 'aria-expanded': settingsOpen,
              onClick: typeof onToggleSettings === 'function' ? onToggleSettings : undefined,
            }, h(GearIcon))
          )
        );
        const content = settingsOpen
          ? h(SettingsView, {
            t, preferences, scope: id,
            onChangePreferences, onResetPreferences,
          })
          : [
            countNodes.length > 0 ? h('div', { className: 'atp-counts', key: 'counts' }, countNodes) : null,
            trustNodes.length > 0 ? h('div', { className: 'atp-trust-stack', key: 'trust' }, trustNodes) : null,
            activeNodes.length > 0 ? h('section', { className: 'atp-section', key: 'active' },
              h('h4', { className: 'atp-section-title' }, t('activeTitle')),
              h('div', { className: 'atp-active-list' }, activeNodes)
            ) : null,
            h('section', { className: 'atp-section', key: 'tree' },
              h('h4', { className: 'atp-section-title' }, t('treeTitle')),
              h('ul', { className: 'atp-tree' }, treeNodes.map((node, index) => h(TreeNode, { key: node?.id ?? index, node, t })))
            ),
          ];
        return h('div', {
          ref: panelRef || null, id, className: 'atp-panel', role: 'dialog', tabIndex: 0,
          'aria-label': settingsOpen ? t('settingsTitle') : t('detailsAria'),
          'data-atp-panel': '', 'data-atp-view': settingsOpen ? 'settings' : 'details',
        }, head, content);
      }

      // Classic keeps one equal pill per leaf at rest. Leaf pills are grouped
      // by status only while that group's proportional width is interpolated.
      function SmoothSegments({ display, fractions }) {
        const target = buildZones(display);
        const counts = new Map(target.map((zone) => [zone.status, zone.count]));
        const smooth = Array.isArray(fractions) && fractions.length === ZONE_ORDER.length;
        const groups = ZONE_ORDER.map((status, index) => {
          const count = counts.get(status) || 0;
          const grow = smooth ? Math.max(0, Number(fractions[index]) || 0) : count;
          if (count === 0 && (!smooth || grow <= 0.0001)) return null;
          const leaves = count > 0 ? count : 1;
          return h('span', {
            key: status, className: 'atp-seg-group',
            style: { flexGrow: grow, flexBasis: 0 },
          }, Array.from({ length: leaves }, (_, index) => h('span', {
            key: index, className: `atp-seg atp-status-${status}`,
          })));
        }).filter(Boolean);
        return h('span', { className: 'atp-bar atp-bar--segments', 'aria-hidden': 'true' }, groups);
      }

      function completionFraction(display, fractions) {
        const smooth = Array.isArray(fractions) && fractions.length === ZONE_ORDER.length
          ? Number(fractions[0]) : NaN;
        const total = display && Number.isFinite(display.total) ? display.total : 0;
        const fallback = total > 0 && display && Number.isFinite(display.completed)
          ? display.completed / total : 0;
        const value = Number.isFinite(smooth) ? smooth : fallback;
        return Math.min(1, Math.max(0, value));
      }

      function ProgressFace({ display, t, preferences, fractions }) {
        const style = STYLE_OPTIONS.includes(preferences.style) ? preferences.style : 'segments';
        if (style === 'orbit') {
          const progress = completionFraction(display, fractions);
          const active = Array.isArray(display.active)
            ? display.active.find((item) => item && typeof item.name === 'string' && item.name.trim()) : null;
          const rootName = typeof display.rootName === 'string' ? display.rootName.trim() : '';
          const title = active ? `${t('orbit_current')}${active.name}` : (rootName || t('untitled'));
          return h('span', { className: 'atp-orbit-shell', 'aria-hidden': 'true' },
            h('span', { className: 'atp-orbit-ring' },
              h('svg', { className: 'atp-orbit-graphic', viewBox: '0 0 56 56', 'aria-hidden': 'true' },
                h('circle', { className: 'atp-orbit-track', cx: 28, cy: 28, r: 23 }),
                h('circle', {
                  className: 'atp-orbit-fill', cx: 28, cy: 28, r: 23, pathLength: 100,
                  strokeDasharray: 100, strokeDashoffset: 100 - progress * 100,
                })
              ),
              h('span', { className: 'atp-orbit-percent' }, `${display.percent}%`)
            ),
            h('span', { className: 'atp-orbit-copy' },
              h('span', { className: 'atp-orbit-statusline' },
                h('span', { className: 'atp-orbit-status' }, t('status_' + display.rootStatus)),
                h('span', { className: 'atp-orbit-steps' }, `${display.completed} / ${display.total} ${t('orbit_steps')}`)
              ),
              h('span', { className: 'atp-orbit-title' }, title)
            )
          );
        }
        if (style === 'arcade') {
          const progress = completionFraction(display, fractions);
          const progressWidth = `${(progress * 100).toFixed(2)}%`;
          return h('span', { className: 'atp-bar-shell atp-bar-shell--arcade', 'aria-hidden': 'true' },
            h('span', { className: 'atp-arcade-head' },
              h('span', { className: 'atp-arcade-state' }, t('status_' + display.rootStatus)),
              h('span', { className: 'atp-arcade-readout' },
                h('span', { className: 'atp-arcade-count' }, `${display.completed} / ${display.total}`),
                h('span', { className: 'atp-arcade-sep', 'aria-hidden': 'true' }, '·'),
                h('span', { className: 'atp-arcade-percent' }, `${display.percent}%`)
              )
            ),
            h('span', { className: 'atp-bar atp-bar--arcade' },
              h('span', { className: 'atp-arcade-fill', style: { width: progressWidth } })
            )
          );
        }
        return h(SmoothSegments, { display, fractions });
      }

      function ProgressBarInner({ sessionId, t, useDocumentPortal }) {
        const Portal = typeof useDocumentPortal === 'function' ? useDocumentPortal() : null;
        const state = useProgress(sessionId);
        const tr = safeT(t);
        const preferences = usePreferences();
        const display = React.useMemo(() => buildDisplay(state.view), [state.view]);
        const smoothFractions = useSmoothProgress(display);
        const visible = Boolean(sessionId && display);
        const ended = Boolean(display && isTerminalStatus(display.rootStatus));
        const [dismissedState, setDismissedState] = React.useState(() => ({
          sessionId, rootId: readDismissedRoot(sessionId),
        }));
        const dismissed = Boolean(sessionId && display && dismissedState.sessionId === sessionId
          && dismissedState.rootId === display.rootId);
        const shown = visible && !dismissed;
        const [open, setOpen] = React.useState(false);
        const [pinned, setPinned] = React.useState(false);
        const [settingsOpen, setSettingsOpen] = React.useState(false);
        const [panelHeight, setPanelHeight] = React.useState(0);
        const [hostScheme, setHostScheme] = React.useState(readHostColorScheme);
        const openRef = React.useRef(false);
        const pinnedRef = React.useRef(false);
        const wasDisabledBySwitchRef = React.useRef(false);
        const focusInsideRef = React.useRef(false);
        const focusArmedRef = React.useRef(false);
        const rootRef = React.useRef(null);
        const buttonRef = React.useRef(null);
        const anchorRef = React.useRef(null);
        const panelRef = React.useRef(null);
        const seatRef = React.useRef(null);
        const seatPadRef = React.useRef(null);
        const appliedReservationRef = React.useRef(0);
        const followBottomRef = React.useRef(false);
        const [anchorRect, setAnchorRect] = React.useState(null);
        const timersRef = React.useRef({ open: null, close: null });
        openRef.current = open;
        pinnedRef.current = pinned;
        const styleId = STYLE_OPTIONS.includes(preferences.style) ? preferences.style : 'segments';
        const metrics = sizeMetrics(styleId, preferences.size);
        const orbitSurface = styleId === 'orbit' && preferences.theme !== 'auto' && preferences.theme !== hostScheme;
        const reservation = shown
          ? progressReservation(styleId, preferences.size, open ? panelHeight : 0) : 0;

        const clearTimer = (name) => {
          if (timersRef.current[name] !== null) {
            clearTimeout(timersRef.current[name]);
            timersRef.current[name] = null;
          }
        };
        const clearTimers = () => { clearTimer('open'); clearTimer('close'); };
        React.useEffect(() => () => clearTimers(), []);

        React.useEffect(() => {
          if (typeof document === 'undefined' || !document.documentElement) return undefined;
          const sync = () => setHostScheme(readHostColorScheme());
          sync();
          const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)') : null;
          if (media && typeof media.addEventListener === 'function') media.addEventListener('change', sync);
          const observer = typeof MutationObserver === 'function'
            ? new MutationObserver(sync) : null;
          if (observer) observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-ds-theme-source'] });
          return () => {
            if (media && typeof media.removeEventListener === 'function') media.removeEventListener('change', sync);
            if (observer) observer.disconnect();
          };
        }, []);

        React.useEffect(() => {
          setDismissedState({ sessionId, rootId: readDismissedRoot(sessionId) });
        }, [sessionId]);

        // Turning the session switch off then on is an explicit request to
        // bring the bar back, even when this root was closed with its ×.
        React.useEffect(() => {
          if (!sessionId) return;
          if (state.enabled === false) {
            wasDisabledBySwitchRef.current = true;
            return;
          }
          if (!wasDisabledBySwitchRef.current) return;
          wasDisabledBySwitchRef.current = false;
          forgetDismissedRoot(sessionId);
          setDismissedState({ sessionId, rootId: null });
        }, [sessionId, state.enabled]);

        // Reserve real layout space above the composer instead of covering the
        // runtime status row or the last visible message. The bar and its panel
        // live inside this reserved strip; scrollTop compensates by the same
        // amount so the composer itself stays anchored to the bottom.
        React.useLayoutEffect(() => {
          if (!shown) return undefined;
          const anchor = anchorRef.current;
          const seat = anchor?.closest('[data-composer-seat]') || anchor?.closest('[data-composer-card]');
          if (!seat) return undefined;
          const previous = {
            value: seat.style.getPropertyValue('padding-top'),
            priority: seat.style.getPropertyPriority('padding-top'),
            backgroundColor: seat.style.getPropertyValue('background-color'),
            backgroundColorPriority: seat.style.getPropertyPriority('background-color'),
            backgroundImage: seat.style.getPropertyValue('background-image'),
            backgroundImagePriority: seat.style.getPropertyPriority('background-image'),
          };
          const scroller = seat.parentElement;
          const computed = window.getComputedStyle(seat);
          const colors = computed.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g) || [];
          const opaque = colors.length ? colors[colors.length - 1] : computed.backgroundColor;
          if (opaque && opaque !== 'rgba(0, 0, 0, 0)') {
            // The host fades the original composer seat from transparent to an
            // opaque surface over its first 36px. Stretch that opaque surface
            // over our new strip so scrolled conversation text cannot show
            // through behind the bar or its open panel.
            seat.style.setProperty('background-image', 'none');
            seat.style.setProperty('background-color', opaque);
          }
          followBottomRef.current = Boolean(scroller
            && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 2);
          const onScroll = () => {
            if (!scroller) return;
            const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            if (followBottomRef.current) {
              if (scroller.scrollTop < max) scroller.scrollTop = max;
            } else if (max - scroller.scrollTop <= 2) {
              followBottomRef.current = true;
            }
          };
          const stopFollowing = () => { followBottomRef.current = false; };
          const onKeyDown = (event) => {
            if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) stopFollowing();
          };
          const onPointerDown = (event) => {
            if (event.target === scroller || !event.target.closest?.('[data-composer-seat]')) stopFollowing();
          };
          scroller?.addEventListener('scroll', onScroll, { passive: true });
          scroller?.addEventListener('wheel', stopFollowing, { passive: true });
          scroller?.addEventListener('touchmove', stopFollowing, { passive: true });
          scroller?.addEventListener('pointerdown', onPointerDown, { passive: true });
          window.addEventListener('keydown', onKeyDown, { passive: true });
          seatRef.current = seat;
          seatPadRef.current = previous;
          appliedReservationRef.current = 0;
          return () => {
            if (seatRef.current !== seat) return;
            scroller?.removeEventListener('scroll', onScroll);
            scroller?.removeEventListener('wheel', stopFollowing);
            scroller?.removeEventListener('touchmove', stopFollowing);
            scroller?.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('keydown', onKeyDown);
            const applied = appliedReservationRef.current;
            seat.style.setProperty('padding-top', previous.value, previous.priority);
            seat.style.setProperty('background-color', previous.backgroundColor, previous.backgroundColorPriority);
            seat.style.setProperty('background-image', previous.backgroundImage, previous.backgroundImagePriority);
            if (scroller) {
              if (applied > 0) scroller.scrollTop = Math.max(0, scroller.scrollTop - applied);
              const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
              if (scroller.scrollTop > max) scroller.scrollTop = max;
            }
            seatRef.current = null;
            seatPadRef.current = null;
            appliedReservationRef.current = 0;
            followBottomRef.current = false;
          };
        }, [shown, sessionId]);

        React.useLayoutEffect(() => {
          if (!shown) return;
          const seat = seatRef.current;
          if (!seat) return;
          const previous = appliedReservationRef.current;
          if (previous === reservation) return;
          seat.style.paddingTop = `${reservation}px`;
          appliedReservationRef.current = reservation;
          const scroller = seat.parentElement;
          if (!scroller) return;
          const delta = reservation - previous;
          let frame = 0;
          let timeout = 0;
          if (delta !== 0) {
            const target = Math.max(0, scroller.scrollTop + delta);
            const apply = () => {
              if (!seat.isConnected || seatRef.current !== seat) return;
              const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
              scroller.scrollTop = Math.min(target, max);
            };
            apply();
            // The host may restore its own scroll position after our layout
            // effect on first paint. Re-assert the compensated position after
            // that work settles; a short trailing check covers passive effects.
            frame = window.requestAnimationFrame(() => {
              apply();
              frame = window.requestAnimationFrame(apply);
            });
            timeout = window.setTimeout(apply, 80);
          }
          return () => {
            if (frame) window.cancelAnimationFrame(frame);
            if (timeout) window.clearTimeout(timeout);
          };
        }, [shown, reservation, sessionId]);

        React.useLayoutEffect(() => {
          if (!shown || !open) {
            setPanelHeight(0);
            return undefined;
          }
          const panel = panelRef.current;
          if (!panel) {
            setPanelHeight(0);
            return undefined;
          }
          const update = () => {
            const next = Math.ceil(panel.getBoundingClientRect().height);
            setPanelHeight((previous) => previous === next ? previous : next);
          };
          update();
          const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
          observer?.observe(panel);
          window.addEventListener('resize', update);
          window.visualViewport?.addEventListener('resize', update);
          return () => {
            observer?.disconnect();
            window.removeEventListener('resize', update);
            window.visualViewport?.removeEventListener('resize', update);
          };
        }, [shown, open]);

        // The host slot spans the conversation column. Use the input card's
        // horizontal bounds and the un-padded top of the composer stack so the
        // bar aligns with the card while staying above every optional dock row.
        React.useLayoutEffect(() => {
          if (!shown) {
            setAnchorRect(null);
            return undefined;
          }
          const measure = () => {
            const anchor = anchorRef.current;
            if (!anchor) return;
            const seat = anchor.closest('[data-composer-seat]') || anchor.closest('[data-composer-card]');
            if (!seat) return;
            const seatBox = seat.getBoundingClientRect();
            const pad = parseFloat(window.getComputedStyle(seat).paddingTop) || 0;
            const card = anchor.closest('[data-composer-card]') || seat;
            const cardBox = card.getBoundingClientRect();
            const next = {
              left: Math.round(cardBox.left),
              width: Math.round(cardBox.width),
              top: Math.round(seatBox.top + pad),
            };
            setAnchorRect((prev) => prev && prev.left === next.left && prev.width === next.width && prev.top === next.top ? prev : next);
          };
          measure();
          const anchor = anchorRef.current;
          const seat = anchor?.closest('[data-composer-seat]') || anchor?.closest('[data-composer-card]');
          const card = anchor?.closest('[data-composer-card]') || seat;
          const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
          if (observer) {
            if (seat) observer.observe(seat);
            if (card && card !== seat) observer.observe(card);
          }
          window.addEventListener('resize', measure);
          window.addEventListener('scroll', measure, true);
          window.visualViewport?.addEventListener('resize', measure);
          return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
            window.removeEventListener('scroll', measure, true);
            window.visualViewport?.removeEventListener('resize', measure);
          };
        }, [shown, sessionId, preferences.size, preferences.style, reservation]);

        React.useEffect(() => {
          if (shown) return;
          clearTimers();
          focusInsideRef.current = false;
          focusArmedRef.current = false;
          pinnedRef.current = false;
          openRef.current = false;
          setPinned(false);
          setOpen(false);
          setSettingsOpen(false);
        }, [shown, sessionId]);

        React.useEffect(() => {
          if (!open || !shown) return undefined;
          const onPointerDown = (event) => {
            const root = rootRef.current;
            if (root && event.target && root.contains(event.target)) return;
            clearTimers();
            focusInsideRef.current = false;
            focusArmedRef.current = false;
            pinnedRef.current = false;
            openRef.current = false;
            setPinned(false);
            setOpen(false);
            setSettingsOpen(false);
          };
          const onKeyDown = (event) => {
            if (event.key !== 'Escape') return;
            clearTimers();
            focusArmedRef.current = false;
            pinnedRef.current = false;
            openRef.current = false;
            setPinned(false);
            setOpen(false);
            setSettingsOpen(false);
            const root = rootRef.current;
            if (root && document.activeElement && root.contains(document.activeElement)) {
              event.preventDefault();
              buttonRef.current?.focus();
            }
          };
          document.addEventListener('pointerdown', onPointerDown, true);
          document.addEventListener('keydown', onKeyDown, true);
          return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
          };
        }, [open, shown, sessionId]);

        if (!shown) return null;
        const ariaLabel = buildAriaLabel(display, tr);
        const panelId = `atp-details-${String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const panelLimit = anchorRect ? panelHeightLimit(anchorRect.top, styleId, preferences.size) : 480;
        const hasRunning = display.segments.some((segment) => segment.status === 'running');
        const rootClass = `atp-root atp-root--${styleId}${hasRunning ? ' atp-root--live' : ''}${display.trust.syncAnomaly ? ' atp-root--anomaly' : ''}${display.trust.stale ? ' atp-root--stale' : ''}${ended ? ' atp-root--ended' : ''}`;
        const isDismissTarget = (target) => Boolean(target && typeof target.closest === 'function' && target.closest('[data-atp-dismiss]'));

        const scheduleOpen = (event) => {
          clearTimer('close');
          if (!shown || isDismissTarget(event?.target)) return;
          if (openRef.current || pinnedRef.current || timersRef.current.open !== null) return;
          timersRef.current.open = setTimeout(() => {
            timersRef.current.open = null;
            if (pinnedRef.current) return;
            focusArmedRef.current = false;
            openRef.current = true;
            setOpen(true);
          }, 180);
        };
        const scheduleClose = () => {
          clearTimer('open');
          if (pinnedRef.current) return;
          clearTimer('close');
          timersRef.current.close = setTimeout(() => {
            timersRef.current.close = null;
            if (pinnedRef.current || (focusInsideRef.current && focusArmedRef.current)) return;
            openRef.current = false;
            setOpen(false);
          }, 220);
        };
        const handleFocus = (event) => {
          const wasInside = focusInsideRef.current;
          focusInsideRef.current = true;
          if (!wasInside && !openRef.current && isDismissTarget(event?.target)) {
            clearTimer('close');
            return;
          }
          if (!wasInside) focusArmedRef.current = true;
          clearTimer('close');
          if (!openRef.current && !wasInside) {
            openRef.current = true;
            setOpen(true);
          }
        };
        const handleBlur = (event) => {
          const root = rootRef.current;
          if (root && event.relatedTarget && root.contains(event.relatedTarget)) return;
          focusInsideRef.current = false;
          focusArmedRef.current = false;
          if (pinnedRef.current) return;
          clearTimers();
          openRef.current = false;
          setOpen(false);
        };
        const handleBarClick = () => {
          clearTimers();
          if (pinnedRef.current) {
            focusArmedRef.current = false;
            pinnedRef.current = false;
            openRef.current = false;
            setPinned(false);
            setOpen(false);
            setSettingsOpen(false);
          } else {
            pinnedRef.current = true;
            openRef.current = true;
            setPinned(true);
            setOpen(true);
          }
        };
        const handleDismiss = () => {
          clearTimers();
          focusInsideRef.current = false;
          focusArmedRef.current = false;
          pinnedRef.current = false;
          openRef.current = false;
          setPinned(false);
          setOpen(false);
          setSettingsOpen(false);
          rememberDismissedRoot(sessionId, display.rootId);
          setDismissedState({ sessionId, rootId: display.rootId });
        };

        const customAccent = preferences.color === 'custom' ? {
          '--atp-custom-accent': normalizeCustomColor(preferences.customColor),
          '--dsw-alias-label-on-color': customAccentContrast(preferences.customColor),
        } : {};
        const sizeVars = {
          '--atp-thickness': `${metrics.thickness.toFixed(2)}px`,
          '--atp-pad': `${metrics.pad.toFixed(2)}px`,
          '--atp-hit': `${metrics.hit.toFixed(2)}px`,
          ...(styleId === 'arcade' ? {
            '--atp-arcade-head': `${metrics.head.toFixed(2)}px`,
            '--atp-arcade-gap': `${metrics.gap.toFixed(2)}px`,
            '--atp-arcade-count-size': `${metrics.fontSize.toFixed(2)}px`,
          } : {}),
          ...(styleId === 'orbit' ? {
            '--atp-orbit-ring': `${metrics.ring.toFixed(2)}px`,
            '--atp-orbit-gap': `${metrics.gap.toFixed(2)}px`,
            '--atp-orbit-percent-size': `${metrics.fontSize.toFixed(2)}px`,
            '--atp-orbit-title-size': `${metrics.titleSize.toFixed(2)}px`,
            '--atp-orbit-meta-size': `${metrics.metaSize.toFixed(2)}px`,
          } : {}),
        };
        const node = h('div', {
          ref: rootRef, className: rootClass, 'data-atp-root': '',
          'data-atp-theme': preferences.theme, 'data-atp-color': preferences.color, 'data-atp-size': String(metrics.size),
          'data-atp-style': styleId, 'data-atp-root-status': display.rootStatus,
          'data-atp-surface': orbitSurface ? 'solid' : undefined,
          style: anchorRect ? {
            left: anchorRect.left, width: anchorRect.width,
            top: progressTop(anchorRect.top, styleId, preferences.size),
            '--atp-panel-max-height': `${panelLimit}px`,
            ...sizeVars,
            ...customAccent,
          } : undefined,
          'data-atp-anchor': anchorRect ? `${anchorRect.left},${anchorRect.top},${anchorRect.width}` : '',
          onMouseEnter: scheduleOpen, onMouseMove: scheduleOpen, onMouseLeave: scheduleClose,
          onFocus: handleFocus, onBlur: handleBlur,
        },
          h('div', { className: 'atp-bar-row' },
            h('button', {
              ref: buttonRef, type: 'button', className: `atp-bar-hit${open ? ' atp-bar-hit--open' : ''}`,
              'data-atp-bar': '', 'aria-label': ariaLabel, 'aria-expanded': open,
              'aria-controls': panelId, 'aria-haspopup': 'dialog',
              onClick: handleBarClick,
            },
              h(ProgressFace, { display, t: tr, preferences, fractions: smoothFractions })
            ),
            ended ? h('button', {
              type: 'button', className: 'atp-dismiss', 'data-atp-dismiss': '',
              'aria-label': tr('hideProgress'), title: tr('hideProgress'), onClick: handleDismiss,
            }, h(CloseIcon)) : null
          ),
          open ? h(Details, {
            display, t: tr, id: panelId, preferences, settingsOpen, panelRef,
            onToggleSettings: () => setSettingsOpen((value) => !value),
            onChangePreferences: setPreferences, onResetPreferences: resetPreferences,
          }) : null,
          h('span', {
            className: 'atp-sr', role: 'status', 'aria-live': 'polite',
            'aria-atomic': 'true', 'data-atp-live': '',
          }, ariaLabel)
        );
        return h(React.Fragment, null,
          h('span', {
            ref: anchorRef, 'aria-hidden': 'true', 'data-atp-measure': '',
            style: { position: 'absolute', inset: '0 auto auto 0', width: 0, height: 0, pointerEvents: 'none' },
          }),
          anchorRect ? (Portal ? h(Portal, null, node) : node) : null
        );
      }

      function ProgressSettingInner({ sessionId, t }) {
        const state = useProgress(sessionId);
        const tr = safeT(t);
        const [busy, setBusy] = React.useState(false);
        const [failed, setFailed] = React.useState(false);
        React.useEffect(() => { setBusy(false); setFailed(false); }, [sessionId]);
        if (!sessionId) return null;
        const enabled = state.enabled !== false;
        const handleClick = () => {
          if (busy) return;
          setBusy(true);
          setFailed(false);
          requestToggle(sessionId, !enabled).then((ok) => {
            if (!ok) setFailed(true);
            setBusy(false);
          });
        };
        return h('button', {
          type: 'button', role: 'switch', 'aria-checked': enabled, 'aria-label': tr('settingLabel'),
          title: failed ? tr('settingUnavailable') : tr(enabled ? 'settingOn' : 'settingOff'),
          className: `atp-setting${enabled ? ' atp-setting--on' : ''}${busy ? ' atp-setting--busy' : ''}`,
          'data-atp-setting': '', disabled: busy, onClick: handleClick,
        },
          h('span', { className: 'atp-setting-label', 'aria-hidden': 'true' }, tr('settingText')),
          h('span', { className: 'atp-setting-track', 'aria-hidden': 'true' },
            h('span', { className: 'atp-setting-thumb' })
          )
        );
      }

      class SlotBoundary extends React.Component {
        constructor(props) { super(props); this.state = { failed: false }; }
        static getDerivedStateFromError() { return { failed: true }; }
        componentDidCatch() { /* Keep a rendering failure inside this optional slot. */ }
        render() { return this.state.failed ? null : this.props.children; }
      }

      function ProgressBar(props) {
        return h(SlotBoundary, { key: String(props.sessionId ?? '') }, h(ProgressBarInner, props));
      }

      function ProgressSetting(props) {
        return h(SlotBoundary, { key: String(props.sessionId ?? '') }, h(ProgressSettingInner, props));
      }

      const CSS = `
.atp-root {
  position: fixed;
  z-index: 90;
  box-sizing: border-box;
  pointer-events: none;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.45;
  text-align: left;
}
.atp-root *, .atp-root *::before, .atp-root *::after { box-sizing: border-box; }
.atp-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.atp-bar-hit {
  display: block;
  width: 100%;
  height: 20px;
  margin: 0;
  padding: 5px 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}
.atp-bar {
  display: flex;
  align-items: stretch;
  gap: 2px;
  width: 100%;
  height: 10px;
  font-size: 0;
  line-height: 0;
}
.atp-seg {
  display: block;
  flex: 1 1 0;
  min-width: 0;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
}
.atp-bar-hit:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 3px; }
.atp-root--anomaly .atp-bar { outline: 1px dashed var(--dsw-alias-state-warn-primary); outline-offset: 3px; }
.atp-root--stale .atp-bar { opacity: .72; }
.atp-root--stale .atp-status-running,
.atp-root--stale .atp-status-waiting { animation: none !important; }

.atp-panel {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 6px);
  max-height: min(var(--atp-panel-max-height, 480px), 52vh);
  overflow: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
  padding: 14px 16px 15px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-panel, 16px);
  background: var(--dsw-specific-menu);
  -webkit-backdrop-filter: blur(18px);
  backdrop-filter: blur(18px);
  box-shadow: var(--dsw-elevation-prominent, 0 10px 32px rgba(0, 0, 0, .18));
  color: var(--dsw-alias-label-primary);
  cursor: default;
  font-size: 13px;
  line-height: 1.45;
  text-align: left;
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
}
.atp-panel:focus { outline: none; }
.atp-panel:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.atp-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 5px 14px;
}
.atp-title { font-size: 15px; line-height: 1.35; font-weight: 600; overflow-wrap: anywhere; }
.atp-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}
.atp-counts { display: flex; flex-wrap: wrap; gap: 6px 8px; margin-top: 8px; }
.atp-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}
.atp-trust-stack { display: flex; flex-direction: column; gap: 5px; margin-top: 9px; }
.atp-trust {
  padding: 7px 10px;
  border-radius: 9px;
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.atp-trust--sync { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); }
.atp-trust strong { font-weight: 600; color: var(--dsw-alias-label-primary); }
.atp-section { margin-top: 14px; }
.atp-section-title {
  margin: 0 0 6px;
  padding: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .03em;
  line-height: 16px;
}
.atp-active-list { display: flex; flex-direction: column; gap: 6px; }
.atp-active {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 10px;
  background: var(--dsw-alias-interactive-bg-hover);
}
.atp-active > .atp-swatch { margin-top: 4px; }
.atp-active-main { flex: 1 1 auto; min-width: 0; }
.atp-active-top { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
.atp-name { min-width: 0; font-weight: 500; overflow-wrap: anywhere; }
.atp-active-path { margin-top: 1px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; }
.atp-reason { margin-top: 3px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; white-space: pre-wrap; }
.atp-tree, .atp-children { list-style: none; margin: 0; padding: 0; }
.atp-tree { display: flex; flex-direction: column; gap: 6px; }
.atp-children { display: flex; flex-direction: column; gap: 6px; margin-top: 5px; margin-left: 7px; padding-left: 12px; border-left: 1px solid var(--dsw-alias-border-l2); }
.atp-node { min-width: 0; }
.atp-row { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 7px; min-width: 0; }
.atp-leaf > .atp-row .atp-name { flex: 1 1 100px; }
.atp-branch-title { font-weight: 600; overflow-wrap: anywhere; }
.atp-branch-count { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
.atp-branch > .atp-row .atp-state { margin-left: auto; }
.atp-mode {
  flex: 0 0 auto;
  padding: 0 5px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 5px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10px;
  line-height: 16px;
  white-space: nowrap;
}
.atp-state { display: inline-flex; align-items: center; gap: 5px; flex: 0 0 auto; font-size: 12px; line-height: 18px; white-space: nowrap; }
.atp-state--running { color: var(--dsw-alias-state-business-primary); }
.atp-state--waiting, .atp-state--interrupted { color: var(--dsw-alias-state-warn-label); }
.atp-state--completed { color: var(--dsw-alias-state-success-primary); }
.atp-state--failed { color: var(--dsw-alias-state-error-primary); }
.atp-state--skipped, .atp-state--cancelled, .atp-state--pending { color: var(--dsw-alias-label-tertiary); }
.atp-attempt {
  flex: 0 0 auto;
  padding: 0 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent);
  color: var(--dsw-alias-state-warn-label);
  font-size: 11px;
  font-weight: 600;
  line-height: 17px;
  white-space: nowrap;
}
.atp-leaf > .atp-reason { margin-left: 17px; }
.atp-swatch {
  display: inline-block;
  align-self: center;
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background-color: var(--dsw-alias-state-idle-primary);
}
.atp-swatch.atp-status-running { background-image: none; animation: none; }
.atp-swatch.atp-status-waiting { animation: none; }

.atp-status-pending { background-color: color-mix(in srgb, var(--dsw-alias-label-tertiary) 26%, transparent); }
.atp-status-running {
  background-color: var(--dsw-alias-state-business-primary);
  background-image: linear-gradient(100deg, transparent 0%, transparent 38%, color-mix(in srgb, var(--dsw-alias-label-on-color) 34%, transparent) 50%, transparent 62%, transparent 100%);
  background-size: 220% 100%;
  animation: atp-flow 1.8s linear infinite;
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--dsw-alias-label-on-color) 30%, transparent);
}
.atp-status-waiting {
  background-color: var(--dsw-alias-state-warn-primary);
  background-image: radial-gradient(circle, color-mix(in srgb, var(--dsw-alias-label-on-color) 48%, transparent) 0 1px, transparent 1.25px);
  background-size: 5px 100%;
  animation: atp-breathe 3s ease-in-out infinite;
}
.atp-status-completed { background-color: var(--dsw-alias-state-success-primary); background-image: none; }
.atp-status-failed {
  background-color: var(--dsw-alias-state-error-primary);
  background-image: repeating-linear-gradient(135deg, color-mix(in srgb, var(--dsw-alias-label-on-color) 52%, transparent) 0 1.5px, transparent 1.5px 4px);
}
.atp-status-skipped {
  background-color: var(--dsw-alias-state-idle-primary);
  background-image: linear-gradient(135deg, transparent 0 40%, color-mix(in srgb, var(--dsw-alias-label-primary) 34%, transparent) 40% 56%, transparent 56% 100%);
  background-repeat: no-repeat;
}
.atp-status-cancelled {
  background-color: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 62%, var(--dsw-alias-label-primary));
  background-image: repeating-linear-gradient(0deg, color-mix(in srgb, var(--dsw-alias-label-on-color) 46%, transparent) 0 1px, transparent 1px 3px);
}
.atp-status-interrupted {
  background-color: var(--dsw-alias-state-warn-label);
  background-image: repeating-linear-gradient(90deg, transparent 0 6px, color-mix(in srgb, var(--dsw-alias-label-on-color) 58%, transparent) 6px 8px);
}

.atp-setting {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  margin: 0;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
}
.atp-setting:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.atp-setting:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.atp-setting:disabled { opacity: .62; cursor: default; }
.atp-setting-track {
  position: relative;
  display: inline-block;
  flex: 0 0 auto;
  width: 26px;
  height: 15px;
  border-radius: 999px;
  background: var(--dsw-alias-border-l4);
  transition: background .15s ease;
}
.atp-setting--on .atp-setting-track { background: var(--dsw-alias-state-business-primary); }
.atp-setting-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--dsw-alias-label-on-color);
  box-shadow: 0 1px 2px rgba(0, 0, 0, .25);
  transition: transform .15s ease;
}
.atp-setting--on .atp-setting-thumb { transform: translateX(11px); }

@keyframes atp-flow { from { background-position: 180% 0; } to { background-position: -180% 0; } }
@keyframes atp-breathe { 0%, 100% { opacity: .72; } 50% { opacity: 1; } }
@media (max-width: 520px) {
  .atp-panel { padding: 12px; max-height: min(var(--atp-panel-max-height, 480px), 46vh); }
}
@media (prefers-reduced-motion: reduce) {
  .atp-status-running { animation: none !important; }
  .atp-status-waiting { animation: none !important; }
  .atp-setting-track, .atp-setting-thumb { transition: none !important; }
}

/* Quiet Rail: one calm rail, one accent, and semantic status patterns that stay legible at every size. */
.atp-root {
  --atp-thickness: 10px;
  --atp-pad: 8px;
  --atp-hit: 26px;
  --atp-panel-max-height: 480px;
  --atp-highlight: color-mix(in srgb, var(--dsw-alias-label-on-color) 36%, transparent);
  --atp-rail: color-mix(in srgb, var(--dsw-alias-label-tertiary) 13%, transparent);
  --atp-rail-border: color-mix(in srgb, var(--dsw-alias-label-tertiary) 11%, transparent);
  --atp-shadow: var(--dsw-elevation-prominent, 0 10px 32px rgba(0, 0, 0, .18));
}
.atp-root[data-atp-theme="light"] {
  color-scheme: light;
  --dsw-alias-label-primary: rgb(24 32 47);
  --dsw-alias-label-secondary: rgb(71 85 105);
  --dsw-alias-label-tertiary: rgb(108 122 142);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --dsw-alias-border-l2: rgb(148 163 184 / .28);
  --dsw-alias-border-l4: rgb(100 116 139 / .42);
  --dsw-alias-interactive-bg-hover: rgb(100 116 139 / .085);
  --dsw-specific-menu: rgb(255 255 255 / .96);
  --dsw-alias-state-business-primary: rgb(37 99 235);
  --dsw-alias-state-success-primary: rgb(22 146 103);
  --dsw-alias-state-error-primary: rgb(205 55 78);
  --dsw-alias-state-warn-primary: rgb(214 133 18);
  --dsw-alias-state-warn-label: rgb(166 93 8);
  --dsw-alias-state-idle-primary: rgb(148 163 184);
  --dsw-alias-scrollbar-bg-l2: rgb(100 116 139 / .24);
  --dsw-alias-scrollbar-hover-l2: rgb(100 116 139 / .38);
  --atp-shadow: 0 18px 48px rgb(15 23 42 / .16), 0 3px 8px rgb(15 23 42 / .07);
}
.atp-root[data-atp-theme="dark"] {
  color-scheme: dark;
  --dsw-alias-label-primary: rgb(241 245 249);
  --dsw-alias-label-secondary: rgb(190 201 215);
  --dsw-alias-label-tertiary: rgb(142 156 175);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --dsw-alias-border-l2: rgb(148 163 184 / .2);
  --dsw-alias-border-l4: rgb(148 163 184 / .34);
  --dsw-alias-interactive-bg-hover: rgb(148 163 184 / .1);
  --dsw-specific-menu: rgb(17 25 40 / .96);
  --dsw-alias-state-business-primary: rgb(96 165 250);
  --dsw-alias-state-success-primary: rgb(52 196 137);
  --dsw-alias-state-error-primary: rgb(248 113 125);
  --dsw-alias-state-warn-primary: rgb(234 171 59);
  --dsw-alias-state-warn-label: rgb(245 191 93);
  --dsw-alias-state-idle-primary: rgb(100 116 139);
  --dsw-alias-scrollbar-bg-l2: rgb(148 163 184 / .26);
  --dsw-alias-scrollbar-hover-l2: rgb(148 163 184 / .4);
  --atp-shadow: 0 20px 52px rgb(0 0 0 / .44), 0 3px 10px rgb(0 0 0 / .26);
}

.atp-root[data-atp-color="sky"] {
  --dsw-alias-state-business-primary: rgb(20 105 214);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="iris"] {
  --dsw-alias-state-business-primary: rgb(104 72 210);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="graphite"] {
  --dsw-alias-state-business-primary: rgb(54 68 87);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="sunset"] {
  --dsw-alias-state-business-primary: rgb(201 78 55);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="mint"] {
  --dsw-alias-state-business-primary: rgb(15 134 117);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="amber"] {
  --dsw-alias-state-business-primary: rgb(172 107 8);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="berry"] {
  --dsw-alias-state-business-primary: rgb(176 58 124);
  --dsw-alias-label-on-color: rgb(255 255 255);
  --atp-highlight: rgb(255 255 255 / .36);
}
.atp-root[data-atp-color="custom"] {
  --dsw-alias-state-business-primary: var(--atp-custom-accent, rgb(79 124 255));
}
.atp-root[data-atp-theme="dark"][data-atp-color="sky"] {
  --dsw-alias-state-business-primary: rgb(96 165 250);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}
.atp-root[data-atp-theme="dark"][data-atp-color="iris"] {
  --dsw-alias-state-business-primary: rgb(167 139 250);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}
.atp-root[data-atp-theme="dark"][data-atp-color="graphite"] {
  --dsw-alias-state-business-primary: rgb(148 163 184);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}
.atp-root[data-atp-theme="dark"][data-atp-color="sunset"] {
  --dsw-alias-state-business-primary: rgb(251 146 60);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}
.atp-root[data-atp-theme="dark"][data-atp-color="mint"] {
  --dsw-alias-state-business-primary: rgb(45 212 191);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}
.atp-root[data-atp-theme="dark"][data-atp-color="amber"] {
  --dsw-alias-state-business-primary: rgb(251 191 36);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}
.atp-root[data-atp-theme="dark"][data-atp-color="berry"] {
  --dsw-alias-state-business-primary: rgb(244 114 182);
  --dsw-alias-label-on-color: rgb(9 17 29);
  --atp-highlight: rgb(9 17 29 / .42);
}

.atp-bar-row { display: flex; align-items: center; gap: 6px; }
.atp-bar-hit {
  flex: 1 1 auto;
  min-width: 0;
  width: auto;
  height: var(--atp-hit);
  padding: var(--atp-pad) 0;
  border-radius: 999px;
}
.atp-bar-hit:focus-visible { outline-offset: 1px; border-radius: 999px; }
.atp-bar {
  height: var(--atp-thickness);
  padding: 0;
  overflow: hidden;
  border-radius: 999px;
  background: var(--atp-rail);
  box-shadow: 0 0 0 1px var(--atp-rail-border);
}
.atp-bar--segments { display: flex; gap: 2px; overflow: hidden; background: transparent; box-shadow: none; }
.atp-seg-group { display: flex; gap: 2px; min-width: 0; height: 100%; overflow: hidden; border-radius: 999px; }
.atp-seg { flex: 1 1 0; min-width: 0; height: 100%; border-radius: 999px; }
.atp-status-running {
  box-shadow: inset 0 0 0 1.5px var(--atp-highlight);
}
.atp-swatch.atp-status-running { box-shadow: none; }
.atp-root--anomaly .atp-bar { outline-offset: 3px; }

.atp-dismiss {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: var(--atp-hit);
  height: var(--atp-hit);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  pointer-events: auto;
  outline: none;
  transition: background .15s ease, color .15s ease, transform .15s ease;
  -webkit-tap-highlight-color: transparent;
}
.atp-dismiss:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, var(--dsw-alias-interactive-bg-hover)); color: var(--dsw-alias-label-primary); }
.atp-dismiss:active { transform: scale(.94); }
.atp-dismiss:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.atp-dismiss svg { display: block; width: 13px; height: 13px; }

.atp-panel {
  padding: 16px 18px 17px;
  border-radius: calc(var(--dsw-radius-panel, 16px) + 2px);
  background: var(--dsw-specific-menu);
  -webkit-backdrop-filter: blur(22px) saturate(1.16);
  backdrop-filter: blur(22px) saturate(1.16);
  box-shadow: var(--atp-shadow);
  border-color: var(--dsw-alias-border-l2);
}
.atp-head { gap: 6px 12px; }
.atp-head-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px 8px; flex: 0 1 auto; margin-left: auto; }
.atp-title { flex: 1 1 160px; min-width: 0; padding-top: 1px; font-size: 16px; line-height: 24px; font-weight: 600; }
.atp-summary { gap: 4px 8px; line-height: 24px; }
.atp-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  margin: -2px -4px -2px 0;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  outline: none;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.atp-icon-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.atp-icon-btn[aria-expanded="true"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 26%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, transparent);
  color: var(--dsw-alias-state-business-primary);
}
.atp-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.atp-icon-btn svg { display: block; width: 16px; height: 16px; }

.atp-counts { gap: 6px 7px; margin-top: 10px; }
.atp-chip { padding: 3px 9px 3px 8px; }
.atp-trust { border-radius: 11px; }
.atp-section { margin-top: 15px; }
.atp-section-title { margin-bottom: 7px; letter-spacing: .045em; }
.atp-active-list { gap: 7px; }
.atp-active { gap: 9px; padding: 8px 10px; border-radius: 12px; }
.atp-tree { gap: 7px; }
.atp-children { gap: 7px; margin-top: 6px; padding-left: 13px; }
.atp-mode { padding: 0 6px; border-radius: 6px; }
.atp-attempt { padding: 1px 6px; border-radius: 999px; line-height: 16px; }
.atp-swatch { border-radius: 4px; }

.atp-settings { display: flex; flex-direction: column; gap: 12px; margin-top: 11px; padding-bottom: 1px; }
.atp-settings-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.atp-settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap: 9px; }
.atp-choice-group {
  min-width: 0;
  padding: 10px 11px 11px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3.5%, transparent);
}
.atp-settings-label { margin-bottom: 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; line-height: 16px; letter-spacing: .045em; }
.atp-choice-list { display: flex; flex-wrap: wrap; gap: 5px; }
.atp-choice-extra { margin-top: 7px; }
.atp-choice {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 30px;
  padding: 0 7px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.atp-choice:hover { border-color: var(--dsw-alias-border-l4); background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.atp-choice--selected {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 72%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, transparent);
  color: var(--dsw-alias-label-primary);
}
.atp-choice-input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.atp-choice-input:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; border-radius: 9px; }
.atp-choice-custom { width: 100%; justify-content: flex-start; gap: 7px; }
.atp-color-input {
  flex: 0 0 auto;
  width: 21px;
  height: 21px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}
.atp-color-input::-webkit-color-swatch-wrapper { padding: 0; }
.atp-color-input::-webkit-color-swatch { border: 1px solid var(--dsw-alias-border-l4); border-radius: 6px; }
.atp-color-input::-moz-color-swatch { border: 1px solid var(--dsw-alias-border-l4); border-radius: 6px; }
.atp-color-input:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.atp-color-code {
  margin-left: auto;
  color: var(--dsw-alias-label-tertiary);
  font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  letter-spacing: .02em;
}
.atp-size-range {
  display: block;
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  height: 20px;
  margin: 0;
  padding: 0;
  accent-color: var(--dsw-alias-state-business-primary);
  cursor: pointer;
}
.atp-size-range:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; border-radius: 6px; }
.atp-size-control { display: flex; align-items: center; gap: 9px; width: 100%; margin-top: 4px; }
.atp-size-presets { display: flex; flex-wrap: wrap; gap: 5px; }
.atp-size-preset:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.atp-size-readout {
  display: inline-flex;
  align-items: baseline;
  justify-content: flex-end;
  flex: 0 0 auto;
  min-width: 45px;
  padding: 2px 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent);
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 16px;
}
.atp-size-unit { margin-left: 1px; color: var(--dsw-alias-label-tertiary); font-size: 10px; font-weight: 500; }
.atp-tone { display: inline-block; flex: 0 0 auto; width: 10px; height: 10px; border-radius: 50%; background: rgb(59 130 246); }
.atp-tone--auto { background: linear-gradient(135deg, rgb(56 189 248), rgb(129 140 248) 55%, rgb(167 139 250)); }
.atp-tone--sky { background: rgb(20 105 214); }
.atp-tone--iris { background: rgb(104 72 210); }
.atp-tone--graphite { background: rgb(54 68 87); }
.atp-tone--sunset { background: rgb(201 78 55); }
.atp-tone--mint { background: rgb(15 134 117); }
.atp-tone--amber { background: rgb(172 107 8); }
.atp-tone--berry { background: rgb(176 58 124); }
.atp-root[data-atp-theme="dark"] .atp-tone--sky { background: rgb(96 165 250); }
.atp-root[data-atp-theme="dark"] .atp-tone--iris { background: rgb(167 139 250); }
.atp-root[data-atp-theme="dark"] .atp-tone--graphite { background: rgb(148 163 184); }
.atp-root[data-atp-theme="dark"] .atp-tone--sunset { background: rgb(251 146 60); }
.atp-root[data-atp-theme="dark"] .atp-tone--mint { background: rgb(45 212 191); }
.atp-root[data-atp-theme="dark"] .atp-tone--amber { background: rgb(251 191 36); }
.atp-root[data-atp-theme="dark"] .atp-tone--berry { background: rgb(244 114 182); }
.atp-settings-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 14px; padding-top: 2px; }
.atp-reset {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  margin: 0;
  padding: 0 11px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  outline: none;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.atp-reset:hover:not(:disabled) { border-color: var(--dsw-alias-border-l4); background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.atp-reset:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.atp-reset:disabled { opacity: .46; cursor: default; }
.atp-settings-note { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }

/* Style chooser: compact visual specimens sharing the same theme tokens. */
.atp-style-group {
  min-width: 0;
  margin-top: 9px;
  padding: 10px 11px 11px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3.5%, transparent);
}
.atp-style-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.atp-style-option {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  padding: 8px 9px 9px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 11px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  user-select: none;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.atp-style-option:hover { border-color: var(--dsw-alias-border-l4); background: var(--dsw-alias-interactive-bg-hover); }
.atp-style-option--selected {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 72%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, transparent);
}
.atp-style-option .atp-choice-input { border-radius: 11px; }
.atp-style-option .atp-choice-input:focus-visible { border-radius: 11px; }
.atp-style-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.atp-style-name { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; line-height: 16px; white-space: nowrap; }
.atp-style-option--selected .atp-style-name { color: var(--dsw-alias-label-primary); }
.atp-style-desc { overflow: hidden; color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 14px; white-space: nowrap; text-overflow: ellipsis; }
.atp-style-preview { display: flex; align-items: center; min-width: 0; height: 26px; pointer-events: none; }
.atp-style-preview--arcade { flex-direction: column; align-items: stretch; justify-content: center; gap: 3px; height: 32px; }
.atp-mini-track { position: relative; display: flex; width: 100%; min-width: 0; overflow: hidden; }
.atp-mini-track--segments { align-items: center; gap: 2px; height: 6px; overflow: visible; background: transparent; }
.atp-mini-seg { display: block; flex: 1 1 0; min-width: 0; height: 5px; border-radius: 999px; }
.atp-mini-completed { background: var(--dsw-alias-state-success-primary); }
.atp-mini-running { background: var(--dsw-alias-state-business-primary); }
.atp-mini-waiting { background: var(--dsw-alias-state-warn-label); }
.atp-mini-failed { background: var(--dsw-alias-state-error-primary); }
.atp-mini-pending { background: color-mix(in srgb, var(--dsw-alias-label-tertiary) 28%, transparent); }
.atp-mini-hud { display: flex; align-items: center; justify-content: space-between; gap: 6px; height: 10px; color: var(--dsw-alias-label-secondary); font-size: 8px; font-weight: 600; line-height: 10px; letter-spacing: .04em; }
.atp-mini-hud-label { overflow: hidden; white-space: nowrap; }
.atp-mini-hud-value { flex: 0 0 auto; color: var(--dsw-alias-label-primary); font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-variant-numeric: tabular-nums; }
.atp-mini-track--arcade { display: block; height: 8px; overflow: hidden; border-radius: 999px; background: var(--atp-rail); box-shadow: inset 0 1px 2px rgb(0 0 0 / 22%), 0 0 0 1px var(--atp-rail-border); }
.atp-mini-arcade-fill { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-state-business-primary); }
.atp-mini-track--arcade::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: inherit;
  pointer-events: none;
  background-image: linear-gradient(100deg, transparent 0%, transparent 38%, color-mix(in srgb, var(--dsw-alias-label-on-color) 34%, transparent) 50%, transparent 62%, transparent 100%);
  background-size: 220% 100%;
  animation: atp-flow 1.8s linear infinite;
}
.atp-style-preview--orbit { justify-content: flex-start; gap: 7px; height: 32px; }
.atp-mini-orbit { position: relative; display: grid; place-items: center; flex: 0 0 auto; width: 30px; height: 30px; }
.atp-mini-orbit-graphic { position: absolute; inset: 0; display: block; width: 100%; height: 100%; transform: rotate(-90deg); }
.atp-mini-orbit-track { fill: none; stroke: var(--atp-rail); stroke-width: 3; }
.atp-mini-orbit-fill { fill: none; stroke: var(--dsw-alias-state-business-primary); stroke-width: 3; stroke-linecap: round; }
.atp-mini-orbit-value { position: relative; color: var(--dsw-alias-label-primary); font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-size: 8px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; }
.atp-mini-orbit-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; text-align: left; }
.atp-mini-orbit-status { display: inline-flex; align-items: center; gap: 3px; overflow: hidden; color: var(--dsw-alias-state-business-primary); font-size: 9px; font-weight: 600; line-height: 12px; white-space: nowrap; }
.atp-mini-orbit-status::before { content: ""; display: block; flex: 0 0 auto; width: 4px; height: 4px; border-radius: 50%; background: currentcolor; }
.atp-mini-orbit-steps { overflow: hidden; color: var(--dsw-alias-label-tertiary); font-size: 8px; font-weight: 500; font-variant-numeric: tabular-nums; line-height: 11px; white-space: nowrap; text-overflow: ellipsis; }

/* Arcade is one continuous fill driven by the same whole-bar pulse as classic running. */
.atp-root[data-atp-style="arcade"] {
  --atp-arcade-fill: var(--dsw-alias-state-business-primary);
}
.atp-root[data-atp-style="arcade"][data-atp-root-status="completed"] {
  --atp-arcade-fill: var(--dsw-alias-state-success-primary);
}
.atp-root[data-atp-style="arcade"][data-atp-root-status="failed"] {
  --atp-arcade-fill: var(--dsw-alias-state-error-primary);
}
.atp-root[data-atp-style="arcade"][data-atp-root-status="waiting"],
.atp-root[data-atp-style="arcade"][data-atp-root-status="interrupted"] {
  --atp-arcade-fill: var(--dsw-alias-state-warn-primary);
}
.atp-root[data-atp-style="arcade"][data-atp-root-status="pending"],
.atp-root[data-atp-style="arcade"][data-atp-root-status="skipped"],
.atp-root[data-atp-style="arcade"][data-atp-root-status="cancelled"] {
  --atp-arcade-fill: var(--dsw-alias-state-idle-primary);
}

.atp-root[data-atp-style="arcade"] .atp-bar-hit { border-radius: 10px; }
.atp-root[data-atp-style="arcade"] .atp-bar-hit:focus-visible { border-radius: 10px; }
.atp-bar-shell--arcade { display: flex; flex-direction: column; justify-content: center; gap: var(--atp-arcade-gap); width: 100%; height: 100%; }
.atp-arcade-head {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  align-self: flex-end;
  width: max-content;
  max-width: 100%;
  height: var(--atp-arcade-head);
  padding: 0 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--dsw-specific-menu);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary);
  font-size: var(--atp-arcade-count-size, 11px);
  font-weight: 600;
  line-height: 1;
  letter-spacing: .05em;
}
.atp-arcade-state { display: inline-flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-transform: uppercase; }
.atp-arcade-state::before { content: ""; display: block; flex: 0 0 auto; width: 5px; height: 5px; border-radius: 50%; background: var(--atp-arcade-fill, var(--dsw-alias-state-business-primary)); }
.atp-arcade-readout { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; white-space: nowrap; }
.atp-arcade-count {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: var(--atp-arcade-count-size, 11px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  letter-spacing: .01em;
}
.atp-arcade-sep { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 1; }
.atp-arcade-percent {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: var(--atp-arcade-count-size, 11px);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  letter-spacing: .02em;
}
.atp-bar--arcade {
  position: relative;
  display: block;
  overflow: hidden;
  width: 100%;
  height: var(--atp-thickness);
  border-radius: 999px;
  background: var(--atp-rail);
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 24%), 0 0 0 1px var(--atp-rail-border);
}
.atp-arcade-fill {
  position: absolute;
  inset: 0 auto 0 0;
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--atp-arcade-fill);
}
/* The same atp-flow sheen as a running classic segment, but spanning the whole bar. */
.atp-bar--arcade::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: inherit;
  pointer-events: none;
  background-image: linear-gradient(100deg, transparent 0%, transparent 38%, color-mix(in srgb, var(--dsw-alias-label-on-color) 34%, transparent) 50%, transparent 62%, transparent 100%);
  background-size: 220% 100%;
  animation: atp-flow 1.8s linear infinite;
}
.atp-root--stale[data-atp-style="arcade"] .atp-bar--arcade::after {
  animation: none !important;
  background-image: none !important;
}

/* Orbit dial keeps the visual weight inside one compact ring; no full-width color band. */
.atp-root[data-atp-style="orbit"] {
  --atp-orbit-fill: var(--dsw-alias-state-business-primary);
}
.atp-root[data-atp-style="orbit"][data-atp-root-status="completed"] {
  --atp-orbit-fill: var(--dsw-alias-state-success-primary);
}
.atp-root[data-atp-style="orbit"][data-atp-root-status="failed"] {
  --atp-orbit-fill: var(--dsw-alias-state-error-primary);
}
.atp-root[data-atp-style="orbit"][data-atp-root-status="waiting"],
.atp-root[data-atp-style="orbit"][data-atp-root-status="interrupted"] {
  --atp-orbit-fill: var(--dsw-alias-state-warn-primary);
}
.atp-root[data-atp-style="orbit"][data-atp-root-status="pending"],
.atp-root[data-atp-style="orbit"][data-atp-root-status="skipped"],
.atp-root[data-atp-style="orbit"][data-atp-root-status="cancelled"] {
  --atp-orbit-fill: var(--dsw-alias-state-idle-primary);
}
.atp-root[data-atp-style="orbit"] .atp-bar-hit { border-radius: 14px; }
.atp-root[data-atp-style="orbit"] .atp-bar-hit:focus-visible { border-radius: 14px; }
.atp-root[data-atp-style="orbit"] .atp-dismiss {
  width: max(30px, calc(var(--atp-orbit-ring) * .7));
  height: max(30px, calc(var(--atp-orbit-ring) * .7));
}
.atp-root[data-atp-style="orbit"][data-atp-surface="solid"] .atp-bar-row {
  padding: 0 8px;
  border-radius: 14px;
  background: var(--dsw-specific-menu);
  box-shadow: var(--atp-shadow);
}
.atp-root[data-atp-style="orbit"][data-atp-surface="solid"] .atp-dismiss { background: transparent; }
.atp-orbit-shell { display: flex; align-items: center; gap: var(--atp-orbit-gap); width: 100%; height: 100%; min-width: 0; }
.atp-orbit-ring { position: relative; display: grid; place-items: center; flex: 0 0 auto; width: var(--atp-orbit-ring); height: var(--atp-orbit-ring); }
.atp-orbit-graphic { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: visible; transform: rotate(-90deg); }
.atp-orbit-track { fill: none; stroke: var(--atp-rail); stroke-width: var(--atp-thickness); }
.atp-orbit-fill { fill: none; stroke: var(--atp-orbit-fill); stroke-width: var(--atp-thickness); stroke-linecap: round; }
.atp-orbit-percent {
  position: relative;
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: var(--atp-orbit-percent-size);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  letter-spacing: -.035em;
}
.atp-orbit-copy { display: flex; flex: 1 1 auto; flex-direction: column; justify-content: center; gap: max(1px, calc(var(--atp-orbit-gap) * .16)); min-width: 0; text-align: left; }
.atp-orbit-statusline { display: flex; align-items: center; gap: 8px; min-width: 0; }
.atp-orbit-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  color: var(--atp-orbit-fill);
  font-size: var(--atp-orbit-meta-size);
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
}
.atp-orbit-status::before { content: ""; display: block; flex: 0 0 auto; width: 5px; height: 5px; border-radius: 50%; background: var(--atp-orbit-fill); }
.atp-orbit-steps {
  flex: 0 0 auto;
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-size: var(--atp-orbit-meta-size);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  white-space: nowrap;
}
.atp-orbit-title {
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: var(--atp-orbit-title-size);
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.atp-root--live[data-atp-style="orbit"] .atp-orbit-fill { animation: atp-breathe 2.4s ease-in-out infinite; }
.atp-root--stale[data-atp-style="orbit"] .atp-orbit-fill { animation: none !important; }
.atp-root--stale[data-atp-style="orbit"] .atp-orbit-shell { opacity: .72; }
.atp-root--anomaly[data-atp-style="orbit"] .atp-orbit-ring { outline: 1px dashed var(--dsw-alias-state-warn-primary); outline-offset: 2px; border-radius: 50%; }

@media (max-width: 640px) {
  .atp-panel { padding: 14px 14px 15px; }
  .atp-style-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .atp-style-desc { white-space: normal; }
}
@media (max-width: 380px) {
  .atp-style-grid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .atp-dismiss, .atp-icon-btn, .atp-choice, .atp-reset, .atp-style-option { transition: none !important; }
  .atp-dismiss:active { transform: none; }
  .atp-root .atp-bar .atp-status-running,
  .atp-root .atp-bar .atp-status-waiting,
  .atp-root .atp-bar .atp-status-completed,
  .atp-root .atp-bar .atp-status-failed,
  .atp-root .atp-bar .atp-status-skipped,
  .atp-root .atp-bar .atp-status-cancelled,
  .atp-root .atp-bar .atp-status-interrupted,
  .atp-root .atp-bar .atp-status-pending {
    animation: none !important;
    background-image: none !important;
    box-shadow: none !important;
  }
  .atp-bar--arcade::after,
  .atp-mini-track--arcade::after,
  .atp-orbit-fill {
    animation: none !important;
    background-image: none !important;
  }
}
`;

      function apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'zh', DICT.zh));
        ctx.effect(() => ctx.locale.register(NS, 'en', DICT.en));
        const t = ctx.locale.bind(NS);

        ctx.effect(() => {
          if (typeof document === 'undefined') return undefined;
          for (const existing of document.querySelectorAll('style[data-atp-style]')) existing.remove();
          const style = document.createElement('style');
          style.setAttribute('data-atp-style', '');
          style.textContent = CSS;
          document.head.appendChild(style);
          return () => style.remove();
        });
        ctx.effect(() => () => {
          for (const entry of sessions.values()) closeEntry(entry);
          sessions.clear();
        });

        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay',
          id: 'agent-task-progress-bar',
          order: 40,
          label: () => t('progressLabel'),
          inject: () => ({ t }),
        }, ProgressBar));
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'agent-task-progress-setting',
          order: 120,
          label: () => t('progressLabel'),
          inject: () => ({ t }),
        }, ProgressSetting));
      }

      return {
        inject: ['slots', 'locale'],
        apply,
        __test: {
          DICT, STATUSES, COUNT_ORDER, buildDisplay, buildAriaLabel, normalizeStatus, Details, CSS,
          PREF_STORAGE_KEY, DISMISS_STORAGE_KEY, DEFAULT_PREFS, DEFAULT_CUSTOM_COLOR, THEME_OPTIONS, COLOR_OPTIONS, SIZE_OPTIONS,
          SIZE_MIN, SIZE_MAX, THEME_CHOICES, COLOR_CHOICES, SIZE_CHOICES, SIZE_METRICS,
          STYLE_OPTIONS, STYLE_CHOICES, STYLE_METRICS, PROGRESS_ANIMATION_MS, BAR_EDGE_GAP, PANEL_GAP,
          buildZones, progressFractions,
          progressAnimation, prefersReducedProgressMotion, readHostColorScheme, completionFraction, SmoothSegments, ProgressFace, StylePreview, StyleChooser,
          CustomColorControl, SizeRange, SizePresets, SizeGroup, SettingsView, normalizeSize, sizeCurve, sizeLabelKey,
          sizeMetrics, progressReservation, progressTop, panelHeightLimit, normalizeCustomColor, customAccentContrast, sameFractions,
          normalizePrefs, isDefaultPrefs, loadPreferences, isTerminalStatus,
          readDismissedRoot, rememberDismissedRoot, forgetDismissedRoot, getPreferencesSnapshot, setPreferences, resetPreferences,
        },
      };
    },
  });
})();
