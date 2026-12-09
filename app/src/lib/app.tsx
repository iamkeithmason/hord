// What every screen can reach: the outline (areas, tables, pins), a toast, and the error handler.
import { createContext, useContext } from "react";
import type { Area, CollectionSummary, Outline } from "./types";

export interface AppCtx {
  outline: Outline | null;
  refreshOutline: () => Promise<void>;
  toast: (text: string) => void;
  fail: (e: unknown) => void;
  openDrawer: () => void;
}
export const AppContext = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(AppContext);

// Test rows and test pages live here; the app never shows them.
export const HIDDEN = new Set(["scratch"]);

export function allCollections(o: Outline | null): CollectionSummary[] {
  if (!o) return [];
  return [...o.loose, ...o.areas.flatMap((a) => a.collections)];
}
export const areaOf = (o: Outline | null, slug?: string | null): Area | undefined => o?.areas.find((a) => a.slug === slug);
export const collectionOf = (o: Outline | null, slug?: string | null) => allCollections(o).find((c) => c.slug === slug);
