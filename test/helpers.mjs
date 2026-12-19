let revisionCounter = 100;
export function leaf(id, status = 'pending', extra = {}) {
  return { id, name: id, kind: 'leaf', status, ...extra };
}
export function container(id, mode, children, extra = {}) {
  return { id, name: id, kind: 'container', mode, children, ...extra };
}
export function snap(rootId, root, revision = ++revisionCounter) {
  return { version: 1, rootId, revision, root };
}
export function nextRevision() { return ++revisionCounter; }
export function resetRevision(value = 100) { revisionCounter = value; }
export const S = 'session-a';
