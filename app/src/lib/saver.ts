// Autosave: changes gather into one patch, sent after a pause or when a field is left. One save at a time;
// edits made while a save is in flight go in the next one. A failed save keeps its change for the next try.
export type Patch = { title?: string; body?: string; properties?: Record<string, unknown> };

/** Writing that was undone again leaves the text as it is kept: nothing to send, so "last touched" stays true. */
export function sameBody(patch: Patch, kept: string | null | undefined): boolean {
  return patch.body !== undefined && patch.body === (kept ?? "") && patch.title === undefined && !patch.properties;
}

export class Saver {
  patch: Patch | null = null;
  kept = false;
  unsure = false; // the last save failed, and may have reached the server all the same
  private timer = 0;
  private saving: Promise<void> | null = null;

  constructor(
    private save: (patch: Patch) => Promise<void>,
    private status: (text: string, err?: boolean) => void,
    private ready: (patch: Patch) => boolean = () => true,
    private signedOut: (e: unknown) => boolean = () => false,
  ) {}

  change(what: string, value: unknown, wait: number) {
    this.patch ??= {};
    if (what === "title") this.patch.title = value as string;
    else if (what === "body") this.patch.body = value as string;
    else (this.patch.properties ??= {})[what.slice(2)] = value;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), wait);
  }

  drop() { clearTimeout(this.timer); this.patch = null; }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.saving) { await this.saving; if (this.patch) return this.flush(); return; }
    if (!this.patch || !this.ready(this.patch)) return;
    const patch = this.patch; this.patch = null;
    this.status("Keeping…");
    this.saving = (async () => {
      try {
        await this.save(patch);
        this.kept = true; this.unsure = false;
        this.status("Kept.");
      } catch (e) {
        this.unsure = true;
        if (this.signedOut(e)) return;
        const later = this.patch as Patch | null;
        this.patch = { ...patch, ...(later ?? {}), properties: { ...(patch.properties ?? {}), ...(later?.properties ?? {}) } };
        if (!Object.keys(this.patch.properties!).length) delete this.patch.properties;
        this.status(`Not kept: ${(e as Error).message}`, true);
      }
    })();
    await this.saving; this.saving = null;
  }
}

// A box grows to its text. HORD-106 (Keith, 14 Dec): measuring meant squashing the box to one line for a moment,
// which shrank the panel or page around it, so the browser pulled the scroll back up and every keystroke in a long
// text jumped to its top. Now every scroller around the box keeps its place while the box is measured.
export function grow(t: HTMLTextAreaElement | null) {
  if (!t) return;
  const kept: [Element, number][] = [];
  for (let e: Element | null = t.parentElement; e; e = e.parentElement) if (e.scrollTop) kept.push([e, e.scrollTop]);
  const root = document.scrollingElement;
  if (root && root.scrollTop && !kept.some(([e]) => e === root)) kept.push([root, root.scrollTop]);
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight + 2}px`;
  for (const [e, top] of kept) if (e.scrollTop !== top) e.scrollTop = top;
}
