// The text editor's code is its own file, fetched after the app's. Every release renames that file, so an app left open
// through a release asks for one that is gone; a weak signal can lose it too. Keith, 26 Dec: that failure took the whole
// app down to a black screen. So it is fetched ahead, while the connection is there (the service worker keeps it), tried
// twice, and a failure is an answer the screen can show rather than an error that ends the app.
import { useEffect, useState } from "react";
import { track } from "./usage";

type Editor = typeof import("@/components/LiveEditor").default;
let loaded: Editor | null = null;
let coming: Promise<Editor> | null = null;
const fetchIt = () => import("@/components/LiveEditor").then((m) => (loaded = m.default));

export function loadEditor(): Promise<Editor> {
  if (loaded) return Promise.resolve(loaded);
  return (coming ??= fetchIt().catch(() => new Promise((r) => setTimeout(r, 1000)).then(fetchIt))
    .catch((e) => { coming = null; throw e; }));
}

// null while it is on its way; "failed" once both tries are spent. A signal coming back tries again.
export function useEditor(): Editor | "failed" | null {
  const [got, setGot] = useState<{ it: Editor | "failed" | null }>({ it: loaded });
  useEffect(() => {
    if (loaded) { setGot({ it: loaded }); return; }
    let live = true;
    const go = () => { loadEditor().then((it) => { if (live) setGot({ it }); }, () => {
      if (!live) return;
      setGot({ it: "failed" }); track("error", { kind: "editor" });
    }); };
    go();
    addEventListener("online", go);
    return () => { live = false; removeEventListener("online", go); };
  }, []);
  return got.it;
}
