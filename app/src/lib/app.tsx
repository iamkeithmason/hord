// What every screen can reach: the outline (areas, tables, pins), a toast, and the error handler.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Area, CollectionSummary, Outline } from "./types";

export interface AppCtx {
  outline: Outline | null;
  refreshOutline: () => Promise<void>;
  // A note that fades; with undo it offers to take the change back for a few seconds (HORD-36).
  toast: (text: string, opts?: { undo?: () => Promise<unknown> }) => void;
  // An error stays until dismissed, in plain words, with Retry when the step can be tried again.
  fail: (e: unknown, retry?: () => unknown) => void;
  // Reload the open table after a change made outside it (an undo, a closed row).
  refresh: () => void;
}
export const AppContext = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(AppContext);

// Test rows and test pages live here; the app never shows them.
export const HIDDEN = new Set(["scratch"]);
// How long a screen that draws in one piece (home, an area) waits for its reads before it draws what it has anyway.
// Waiting is what keeps cards from moving under a finger as later reads arrive; the cap keeps a dying connection from
// leaving the screen blank (19 Dec).
export const HOLD_MS = 2000;

// A screen's own reads, asked for as it opens, beside the outline rather than after it: waiting for one and then the other
// was half of home's wait (2 Jan 2027). They run again when the outline changes, but not when it first arrives.
// True once they have come back (or HOLD_MS after the outline has); `current` says whether an answer is still wanted.
export function useScreenReads(key: string, reads: (current: () => boolean) => Promise<unknown>): boolean {
  const { outline } = useApp();
  const [done, setDone] = useState(false);
  const last = useRef<{ key: string; outline: Outline | null } | null>(null), turn = useRef(0);
  useEffect(() => {
    const was = last.current;
    last.current = { key, outline };
    if (was?.key === key && !was.outline && outline) return; // it arrived: the reads are already on their way
    const mine = ++turn.current, current = () => mine === turn.current;
    reads(current).catch(() => { /* the screen draws what it has */ }).finally(() => { if (current()) setDone(true); });
  }, [key, outline]);
  useEffect(() => {
    if (!outline) return;
    const cap = setTimeout(() => setDone(true), HOLD_MS); // a dying connection doesn't keep the screen blank
    return () => clearTimeout(cap);
  }, [key, !outline]);
  return done && !!outline;
}

export function allCollections(o: Outline | null): CollectionSummary[] {
  if (!o) return [];
  return [...o.loose, ...o.areas.flatMap((a) => a.collections)];
}
export const areaOf = (o: Outline | null, slug?: string | null): Area | undefined => o?.areas.find((a) => a.slug === slug);
export const collectionOf = (o: Outline | null, slug?: string | null) => allCollections(o).find((c) => c.slug === slug);

// The areas in their order, without the hidden ones: a gem's place comes from here (components/Cuts.tsx, gemOf).
export function useAreaSlugs(): string[] {
  const { outline } = useApp();
  return (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug)).map((a) => a.slug);
}
