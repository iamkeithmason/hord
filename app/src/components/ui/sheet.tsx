// shadcn/ui Sheet (Radix Dialog): the record sheet and the drawer of areas.
import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";

export const Sheet = SheetPrimitive.Root;
export const SheetClose = SheetPrimitive.Close;
export const SheetTitle = SheetPrimitive.Title;
export const SheetDescription = SheetPrimitive.Description;

export function SheetContent({
  className, children, side = "right", overlayClassName, ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: "left" | "right" | "centre"; overlayClassName?: string }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className={cn("scrim", overlayClassName)} />
      <SheetPrimitive.Content data-side={side} className={cn("sheet-panel", className)} {...props}>
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}
