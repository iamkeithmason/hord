// HORD-25: a table's row template, the body every new row starts with (a checklist, headings to fill). Empty means none.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

export function TemplateSheet({ open, onOpenChange, col, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: { slug: string; name: string; template?: string }; onSaved: (t: string) => void;
}) {
  const { toast, fail } = useApp();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setText(col.template ?? ""); setBusy(false); } }, [open]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const out = await api<{ template: string }>("template", { collection: col.slug, template: text });
      onSaved(out.template);
      onOpenChange(false);
      toast(out.template ? `New rows in ${col.name} start with this template.` : `New rows in ${col.name} start empty.`);
    } catch (err) { fail(err); setBusy(false); }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="template-sheet" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">Row template for {col.name}</SheetTitle>
        </div>
        <form className="sheet-body col-form" onSubmit={save}>
          <label className="field"><span className="k">Every new row starts with</span>
            <textarea id="template-text" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={"## Notes\n\n- [ ] First step"} /></label>
          <p className="w">Markdown, as in a page. Rows already kept don't change. Leave it empty for blank rows.</p>
          <div className="actions"><Button type="submit" id="template-save" disabled={busy}>Keep template</Button></div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
