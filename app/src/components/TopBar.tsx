import type { ReactNode } from "react";
import { useApp } from "@/lib/app";
import { A } from "@/lib/nav";
import { Icon, Stone } from "./icons";

export interface Crumb { href: string; label: string; icon?: string }

// Every screen's top bar (HORD-16): where you are, then the screen's actions. On a computer it shows the whole
// trail (Area › Parent › Title), each step a link. On a phone a screen with a trail shows ← and the step above,
// so the way out is always one tap; screens without one (home, an area) keep the button for the drawer of areas.
export function TopBar({ children, after, trail = [], title }: {
  children?: ReactNode; after?: ReactNode; trail?: Crumb[]; title?: ReactNode;
}) {
  const { openDrawer } = useApp();
  const up = trail[trail.length - 1];
  return (
    <header className="topbar" id="top">
      <div className="bar">
        {up
          ? <A href={up.href} className="up-link" id="up-link" aria-label={`Back to ${up.label}`}><Icon name="arrow-left" /><span className="lbl">{up.label}</span></A>
          : null}
        <button type="button" className={`icon-btn drawer-btn${up ? " has-trail" : ""}`} id="drawer-btn" aria-label="Areas" onClick={openDrawer}><Icon name="list" /></button>
        {(trail.length > 0 || title) && (
          <nav className="trail" id="trail" aria-label="Where this sits">
            {trail.map((c) => (
              <span key={c.href} className="step"><A href={c.href}>{c.icon && <Stone name={c.icon} />}<span className="lbl">{c.label}</span></A><span className="sep" aria-hidden="true">›</span></span>
            ))}
            {title}
          </nav>
        )}
        {children}
      </div>
      {after}
    </header>
  );
}
