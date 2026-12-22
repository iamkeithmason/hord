// HORD-140 (Keith, 21 Dec): a form never greys its button out for something missing. The button stays pressable, and
// pressing it says what is needed in a line under the field, which takes the focus and a warm tint until it is filled.
import { useState } from "react";
import { NotOwner, Offline, SignedOut } from "@/lib/api";
import { Icon } from "./icons";

export function Need({ need, at }: { need: { at: string; text: string } | null; at: string }) {
  if (need?.at !== at) return null;
  return <p className="need" id={`${at}-need`} role="alert"><Icon name="warning-circle" /><span>{need.text}</span></p>;
}

/** A form's one missing thing: `ask` names the field (its element id) and says what it needs, then focuses it. */
export function useNeed() {
  const [need, setNeed] = useState<{ at: string; text: string } | null>(null);
  const ask = (at: string, text: string) => {
    setNeed({ at, text });
    requestAnimationFrame(() => (document.getElementById(at) as HTMLElement | null)?.focus());
  };
  // Spread on the field: marks it while it is the one asked about, and clears the ask once it changes.
  const mark = (at: string) => (need?.at === at ? { "aria-invalid": true as const, "aria-describedby": `${at}-need` } : {});
  return { need, ask, clear: () => setNeed(null), mark };
}

/** HORD-139: the server's refusal as a sentence, for the line beside a field; null for a lost connection, which the
 *  message at the foot already covers with Retry. */
export function refusal(e: unknown): string | null {
  const m = e instanceof Error ? e.message : "";
  const lost = e instanceof Offline || e instanceof SignedOut || e instanceof NotOwner || e instanceof TypeError;
  return e instanceof Error && !lost && /[.?!]$/.test(m) && !m.startsWith("Hord error:") ? m : null;
}
