// shadcn/ui Dropdown Menu (Radix): a short list of actions under the control that opened it, arrow keys included.
import * as React from "react";
import * as M from "@radix-ui/react-dropdown-menu";
import { cn } from "@/lib/utils";

export const DropdownMenu = M.Root;
export const DropdownMenuTrigger = M.Trigger;
export const DropdownMenuGroup = M.Group;
export const DropdownMenuSub = M.Sub;
export const DropdownMenuRadioGroup = M.RadioGroup;

export function DropdownMenuContent({ className, align = "start", sideOffset = 4, ...props }: React.ComponentProps<typeof M.Content>) {
  return <M.Portal><M.Content align={align} sideOffset={sideOffset} collisionPadding={16} className={cn("menu", className)} {...props} /></M.Portal>;
}
export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof M.Item>) {
  return <M.Item className={cn("menu-item", className)} {...props} />;
}
export function DropdownMenuRadioItem({ className, children, ...props }: React.ComponentProps<typeof M.RadioItem>) {
  return <M.RadioItem className={cn("menu-item", className)} {...props}>{children}<M.ItemIndicator className="menu-tick">✓</M.ItemIndicator></M.RadioItem>;
}
export function DropdownMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof M.SubTrigger>) {
  return <M.SubTrigger className={cn("menu-item", className)} {...props}>{children}<span className="menu-more" aria-hidden="true">›</span></M.SubTrigger>;
}
export function DropdownMenuSubContent({ className, ...props }: React.ComponentProps<typeof M.SubContent>) {
  return <M.Portal><M.SubContent sideOffset={4} collisionPadding={16} className={cn("menu", className)} {...props} /></M.Portal>;
}
export const DropdownMenuSeparator = ({ className, ...props }: React.ComponentProps<typeof M.Separator>) =>
  <M.Separator className={cn("menu-sep", className)} {...props} />;
