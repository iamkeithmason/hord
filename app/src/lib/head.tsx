// What the current screen tells the shell: its trail (for the header), its title and its add action.
// Screens set this through TopBar; the header, the rail and the phone's bottom bar read it.
import { createContext, useContext } from "react";

export interface Crumb { href: string; label: string; icon?: string }
export interface Head { trail: Crumb[]; title?: string; add?: { label: string; run: () => void } }
export const HeadContext = createContext<{ setHead: (h: Head) => void }>({ setHead: () => {} });
export const useHead = () => useContext(HeadContext);
