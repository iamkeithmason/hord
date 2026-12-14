// HORD-24 trial: write where you read. The page shows formatted, and typing edits it in place; the stored text stays
// markdown. Only pages in the hidden Scratch area use it until Keith says otherwise. Loaded on demand (Tiptap).
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";

export default function LiveEditor({ body, onChange, onBlur }: { body: string; onChange: (md: string) => void; onBlur: () => void }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      Image, TableKit, TaskList, TaskItem.configure({ nested: true }), Markdown,
    ],
    content: body,
    contentType: "markdown",
    injectCSS: false, // its own styles would sit outside the design tokens; index.css carries what it needs
    editorProps: {
      attributes: { id: "live-body", class: "reading live-body", "aria-label": "Page text", role: "textbox", "aria-multiline": "true" },
      // A link opens with Cmd or Ctrl and a click, as in a text editor; a plain click places the caret.
      handleDOMEvents: {
        click: (_view, e) => {
          const a = (e.target as HTMLElement).closest("a");
          if (!a || !(e.metaKey || e.ctrlKey)) return false;
          e.preventDefault(); window.open(a.href, a.origin === location.origin ? "_self" : "_blank", "noopener");
          return true;
        },
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getMarkdown().trimEnd()),
    onBlur: () => onBlur(),
    immediatelyRender: true,
  });
  return <EditorContent editor={editor} className="live" />;
}
