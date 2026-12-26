// The live editor, or the text as it reads until the editor's code is in. If the code can't be had, the text stays
// readable and a line says how to get writing back; nothing else on the screen is touched.
import type { ComponentProps, ReactNode } from "react";
import type LiveEditor from "@/components/LiveEditor";
import { useEditor } from "@/lib/editor";

export function Editor({ reading, ...rest }: ComponentProps<typeof LiveEditor> & { reading: ReactNode }) {
  const Live = useEditor();
  if (Live && Live !== "failed") return <Live {...rest} />;
  return <>
    {reading}
    {Live === "failed" && <p className="note editor-gone" id="editor-gone" role="status">
      The text can be read but not changed just now: its editor didn't load, usually because Hord was updated while it was open.
      <button type="button" className="word-btn" id="editor-reload" onClick={() => location.reload()}>Reload Hord</button>
    </p>}
  </>;
}
