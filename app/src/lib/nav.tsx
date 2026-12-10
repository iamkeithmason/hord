// A small router over the History API: the app has few addresses and needs nothing more.
//   /            home: search, pinned, recent
//   /c/<slug>    a table (collection) with its saved views
//   /a/<slug>    an area: its tables and pages
//   /r/<id>      a record (opens in the sheet over its table) or a standalone page (reading view)
//   /r/new       a new record in the current table
//   /new-page?area=<slug>&parent=<id>   a new page, kept once it has a name
import { createContext, useContext, type AnchorHTMLAttributes, type MouseEvent } from "react";

// keep: stay where the page is scrolled (a row opening beside its table, HORD-46).
export type Go = (path: string, opts?: { replace?: boolean; keep?: boolean }) => void;
export const NavContext = createContext<{ path: string; go: Go }>({ path: "/", go: () => {} });
export const useNav = () => useContext(NavContext);

export function A({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const { go } = useNav();
  return (
    <a
      href={href}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(href);
      }}
      {...rest}
    />
  );
}

// Links inside page text: Hord's own addresses stay in the app; everything else opens in a new tab.
export function internalPath(href: string): string | null {
  try {
    const u = new URL(href, location.origin);
    if (u.origin === location.origin || u.hostname === "hord-keith.vercel.app") return u.pathname + u.search;
  } catch { /* not a URL */ }
  return null;
}
