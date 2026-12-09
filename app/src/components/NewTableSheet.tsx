// Make a table from an area (HORD-20): a name and a starting shape. Its icon and columns can change afterwards,
// from the table's own stone and header.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

const SHAPES = [
  { shape: "blank", label: "Blank", icon: "table", says: "A name, and when each row was kept and changed." },
  { shape: "tasks", label: "Tasks", icon: "check-square", says: "Adds a status (To do, Doing, Done) and a due date, with a board." },
];

export function NewTableSheet({ open, onOpenChange, area }: { open: boolean; onOpenChange: (o: boolean) => void; area: { slug: string; name: string } }) {
  const { refreshOutline, toast, fail } = useApp();
  const { go } = useNav();
  const [name, setName] = useState("");
  const [shape, setShape] = useState("blank");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(""); setShape("blank"); setBusy(false); } }, [open]);

  async function make(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      const out = await api<{ slug: string }>("create_collection", { name: n, area: area.slug, shape });
      await refreshOutline();
      onOpenChange(false);
      toast(`Made ${n} in ${area.name}.`);
      go(`/c/${out.slug}`);
    } catch (err) { fail(err); setBusy(false); }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="new-table" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">New table in {area.name}</SheetTitle>
        </div>
        <form className="sheet-body col-form" onSubmit={make}>
          <label className="field"><span className="k">Name</span>
            <input id="table-name" value={name} autoFocus maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Reading list" /></label>
          <fieldset className="field"><legend className="k">Start with</legend>
            <div className="shape-pick" role="radiogroup" aria-label="Start with">
              {SHAPES.map((s) => (
                <label key={s.shape} className="shape-opt">
                  <input type="radio" name="shape" value={s.shape} checked={shape === s.shape} onChange={() => setShape(s.shape)} />
                  <Icon name={s.icon} /><span className="tx"><span className="t">{s.label}</span><span className="w">{s.says}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="w">Change its icon and columns afterwards, from the table itself.</p>
          <div className="actions"><Button type="submit" id="table-make" disabled={busy || !name.trim()}>Make table</Button></div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
