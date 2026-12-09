// shadcn/ui Command (cmdk): a list to type into and pick from with the arrow keys. The Combobox is this in a Popover.
import * as React from "react";
import { Command as Cmdk } from "cmdk";
import { cn } from "@/lib/utils";

export function Command({ className, ...props }: React.ComponentProps<typeof Cmdk>) {
  return <Cmdk className={cn("cmd", className)} {...props} />;
}
export function CommandInput({ className, ...props }: React.ComponentProps<typeof Cmdk.Input>) {
  return <Cmdk.Input className={cn("cmd-input", className)} {...props} />;
}
export function CommandList({ className, ...props }: React.ComponentProps<typeof Cmdk.List>) {
  return <Cmdk.List className={cn("cmd-list", className)} {...props} />;
}
export const CommandEmpty = ({ className, ...props }: React.ComponentProps<typeof Cmdk.Empty>) => <Cmdk.Empty className={cn("cmd-empty", className)} {...props} />;
export const CommandGroup = ({ className, ...props }: React.ComponentProps<typeof Cmdk.Group>) => <Cmdk.Group className={cn("cmd-group", className)} {...props} />;
export function CommandItem({ className, ...props }: React.ComponentProps<typeof Cmdk.Item>) {
  return <Cmdk.Item className={cn("menu-item", className)} {...props} />;
}
