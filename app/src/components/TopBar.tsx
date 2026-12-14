import { useEffect, type ReactNode } from "react";
import { useHead, type Crumb, type Head } from "@/lib/head";

export type { Crumb };

// A screen's own bar (HORD-26): its title and actions, under the full-width header. The trail and the add action
// go up to the shell, which shows them in the header on a computer and as ← and New on a phone.
export function TopBar({ children, after, trail = [], title, add, more, inline }: {
  children?: ReactNode; after?: ReactNode; trail?: Crumb[]; title?: string; add?: Head["add"]; more?: Head["more"]; inline?: boolean;
}) {
  const { setHead } = useHead();
  useEffect(() => { setHead({ trail, title, add, more, inline }); });
  if (!children && !after) return null;
  return (
    <div className="topbar" id="screenbar">
      {children && <div className="bar">{children}</div>}
      {after}
    </div>
  );
}
