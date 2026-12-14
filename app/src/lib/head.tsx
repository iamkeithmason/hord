// What the current screen tells the shell: its trail (for the header), its title and its add action.
// Screens set this through TopBar; the header, the rail and the phone's bottom bar read it.
import { createContext, useContext } from "react";

export interface Crumb { href: string; label: string; icon?: string }
// add: the screen's main new thing. more: the other new things the + offers in its menu (HORD-38), e.g. a page or a
// table in this area. Home has neither: it stays clean (Keith, 9 Dec).
export interface AddItem { id: string; label: string; icon: string; run: () => void }
export interface Head { trail: Crumb[]; title?: string; add?: { label: string; icon?: string; run: () => void }; more?: AddItem[];
  /** HORD-89: the screen shows its own New button, so the header leaves its + out (the phone bar keeps it). */
  inline?: boolean }
export const HeadContext = createContext<{ setHead: (h: Head) => void }>({ setHead: () => {} });
export const useHead = () => useContext(HeadContext);
