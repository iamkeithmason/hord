import type { ReactNode } from "react";
import { useApp } from "@/lib/app";
import { Icon } from "./icons";

// Every screen's top bar: on a phone it starts with the button that opens the drawer of areas.
export function TopBar({ children, after }: { children?: ReactNode; after?: ReactNode }) {
  const { openDrawer } = useApp();
  return (
    <header className="topbar" id="top">
      <div className="bar">
        <button type="button" className="icon-btn drawer-btn" id="drawer-btn" aria-label="Areas" onClick={openDrawer}><Icon name="list" /></button>
        {children}
      </div>
      {after}
    </header>
  );
}
