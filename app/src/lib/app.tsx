// What every screen can reach: the outline (areas, tables, pins), a toast, and the error handler.
import { createContext, useContext } from "react";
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
