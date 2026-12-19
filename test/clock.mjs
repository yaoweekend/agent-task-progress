/** Deterministic timer queue shared by core and transport tests. */
export class FakeClock {
  constructor(start = 1_000_000) {
    this.time = start;
    this.nextId = 1;
    this.timers = [];
    this.now = () => this.time;
  }

  _add(fn, ms, interval) {
    const handle = { id: this.nextId++, fn, due: this.time + Math.max(1, ms), interval, active: true };
    this.timers.push(handle);
    return handle;
  }

  setTimeout(fn, ms) { return this._add(fn, ms, null); }
  setInterval(fn, ms) { return this._add(fn, ms, Math.max(1, ms)); }

  _clear(handle) {
    if (handle && typeof handle === 'object') handle.active = false;
  }

  clearTimeout(handle) { this._clear(handle); }
  clearInterval(handle) { this._clear(handle); }

  advance(ms) {
    const target = this.time + ms;
    let guard = 0;
    for (;;) {
      const due = this.timers
        .filter((handle) => handle.active && handle.due <= target)
        .sort((a, b) => a.due - b.due || a.id - b.id);
      const handle = due[0];
      if (!handle) break;
      this.time = handle.due;
      if (handle.interval !== null) handle.due = this.time + handle.interval;
      else handle.active = false;
      handle.fn();
      if (++guard > 100000) throw new Error('timer loop');
    }
    this.time = target;
    this.timers = this.timers.filter((handle) => handle.active);
  }
}
