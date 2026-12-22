// An empty place says so in large words on its area's colour (HORD-131), with a plain line under it when there's more to say.
import { wordSize } from "@/lib/words";

export function EmptyWords({ say, note, tint = "stone", id }: { say: string; note?: string; tint?: string; id?: string }) {
  return (
    <div className="empty-words" id={id} data-tint={tint}>
      <p className="words" {...wordSize(say)}>{say}</p>
      {note && <p className="ew-n">{note}</p>}
    </div>
  );
}
