// shadcn/ui Sheet (Radix Dialog): the record sheet and the drawer of areas.
// SideSheet (HORD-72): a sheet that, on a computer beside a table or page, opens in the page's side column, where open
// rows already sit, instead of over the page. It isn't modal there: the table stays live, and only Esc or its own
// close button shuts it. On a phone, or on Home, it is the usual sheet.
import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { useWide } from "@/lib/wide";

export const Sheet = SheetPrimitive.Root;
export const SheetClose = SheetPrimitive.Close;
export const SheetTitle = SheetPrimitive.Title;
export const SheetDescription = SheetPrimitive.Description;

// The side column's slot, rendered by the app shell on every screen but Home.
export const SIDE_SLOT = "side-slot";
const InPanel = React.createContext(false);

export function SideSheet({ children, ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  const wide = useWide();
  const panel = wide && typeof document !== "undefined" && !!document.getElementById(SIDE_SLOT);
  return (
    <InPanel.Provider value={panel}>
      <SheetPrimitive.Root modal={!panel} {...props}>{children}</SheetPrimitive.Root>
    </InPanel.Provider>
  );
}

export function SheetContent({
  className, children, side = "right", overlayClassName, onInteractOutside, onFocusOutside, ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: "left" | "right" | "centre"; overlayClassName?: string }) {
  const panel = React.useContext(InPanel) && side === "right";
  const slot = panel ? document.getElementById(SIDE_SLOT) : null;
  if (panel && slot) {
    const stay = (e: Event) => e.preventDefault(); // clicks and focus in the table leave the panel open
    return (
      <SheetPrimitive.Portal container={slot}>
        <SheetPrimitive.Content data-side="panel" className={cn("row-panel side-sheet", className)}
          onInteractOutside={stay} onFocusOutside={stay} {...props}>
          {children}
        </SheetPrimitive.Content>
      </SheetPrimitive.Portal>
    );
  }
  // HORD-139: the message at the foot (Undo, Retry, Dismiss) answers presses over a sheet and leaves the sheet open.
  // On touch, Radix judges a press at its click, after the toast may have redrawn; a press on something no longer in
  // the page can only have been the toast's own button.
  const atToast = (e: Event) => { const t = e.target as Element | null; return !!t && (!t.isConnected || !!t.closest?.("#toast")); };
  const outside = (e: Parameters<NonNullable<typeof onInteractOutside>>[0]) => { if (atToast(e)) e.preventDefault(); else onInteractOutside?.(e); };
  const focusOut = (e: Parameters<NonNullable<typeof onFocusOutside>>[0]) => { if (atToast(e)) e.preventDefault(); else onFocusOutside?.(e); };
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className={cn("scrim", overlayClassName)} />
      <SheetPrimitive.Content data-side={side} className={cn("sheet-panel", className)}
        onInteractOutside={outside} onFocusOutside={focusOut} {...props}>
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}
