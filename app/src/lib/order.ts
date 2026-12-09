// A view's full column list with its shown columns put in a new order; the title and anything else keep their places.
export function reorder(full: string[], shown: string[], next: string[]): string[] {
  let i = 0;
  return full.map((k) => (shown.includes(k) ? next[i++] : k));
}
// Move one key before another (or to the end), as a drop does.
export function moveBefore(list: string[], key: string, before: string | null): string[] {
  const out = list.filter((k) => k !== key);
  const at = before ? out.indexOf(before) : out.length;
  out.splice(at < 0 ? out.length : at, 0, key);
  return out;
}
