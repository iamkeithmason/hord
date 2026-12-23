// Small things that float beside the caret (Open, Note, the @ and / list): where they are drawn, and keeping them there.

/** Where a floating thing is drawn. An open row on a phone is a modal dialog, and everything outside a modal dialog takes
 *  no presses, so it goes inside the dialog its text sits in; anywhere else, in the page. */
export function floatHost(el: Element | null | undefined): HTMLElement {
  return el?.closest<HTMLElement>('[role="dialog"]') ?? document.body;
}

/** The lowest line that can be seen: a phone's keyboard may cover the foot of the page without resizing it (iOS). */
export function viewBottom(): number {
  const v = window.visualViewport;
  return v ? Math.min(innerHeight, v.offsetTop + v.height) : innerHeight;
}

/** Runs `fn` once a frame while the text may be moving under what floats over it: any scroll, or the keyboard opening. */
export function onMoved(fn: () => void): () => void {
  let raf = 0;
  const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fn); };
  addEventListener("scroll", soon, true); addEventListener("resize", soon); window.visualViewport?.addEventListener("resize", soon);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener("scroll", soon, true); removeEventListener("resize", soon); window.visualViewport?.removeEventListener("resize", soon);
  };
}
