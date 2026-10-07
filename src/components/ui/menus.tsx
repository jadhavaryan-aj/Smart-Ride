import { Check } from 'lucide-react';
import { DropdownMenu as DropdownPrimitive, Popover as PopoverPrimitive, Tooltip as TooltipPrimitive } from 'radix-ui';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '@/utils/cn';

const surface = 'z-[70] rounded-xl border bg-popover text-popover-foreground shadow-raised data-[state=open]:animate-[popover-in_140ms_ease-out]';

/* ----------------------------------------------------------------- popover */

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export const PopoverContent = forwardRef<ElementRef<typeof PopoverPrimitive.Content>, ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>>(
  function PopoverContent({ className, align = 'center', sideOffset = 8, ...props }, ref) {
    return (
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content ref={ref} align={align} sideOffset={sideOffset} className={cn(surface, 'w-72 p-4 outline-none', className)} {...props} />
      </PopoverPrimitive.Portal>
    );
  },
);

/* ---------------------------------------------------------------- dropdown */

export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;
export const DropdownMenuGroup = DropdownPrimitive.Group;

export const DropdownMenuContent = forwardRef<ElementRef<typeof DropdownPrimitive.Content>, ComponentPropsWithoutRef<typeof DropdownPrimitive.Content>>(
  function DropdownMenuContent({ className, sideOffset = 8, align = 'end', ...props }, ref) {
    return (
      <DropdownPrimitive.Portal>
        <DropdownPrimitive.Content ref={ref} sideOffset={sideOffset} align={align} className={cn(surface, 'min-w-[12rem] p-1.5', className)} {...props} />
      </DropdownPrimitive.Portal>
    );
  },
);

export const DropdownMenuItem = forwardRef<ElementRef<typeof DropdownPrimitive.Item>, ComponentPropsWithoutRef<typeof DropdownPrimitive.Item> & { destructive?: boolean }>(
  function DropdownMenuItem({ className, destructive, ...props }, ref) {
    return (
      <DropdownPrimitive.Item
        ref={ref}
        className={cn(
          'relative flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none transition-colors',
          'data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-500',
          destructive && 'text-destructive data-[highlighted]:bg-destructive/8 [&_svg]:text-destructive',
          className,
        )}
        {...props}
      />
    );
  },
);

export const DropdownMenuCheckboxItem = forwardRef<ElementRef<typeof DropdownPrimitive.CheckboxItem>, ComponentPropsWithoutRef<typeof DropdownPrimitive.CheckboxItem>>(
  function DropdownMenuCheckboxItem({ className, children, ...props }, ref) {
    return (
      <DropdownPrimitive.CheckboxItem
        ref={ref}
        className={cn('relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-2.5 text-sm outline-none data-[highlighted]:bg-muted', className)}
        {...props}
      >
        <span className="absolute left-2.5 flex size-4 items-center justify-center">
          <DropdownPrimitive.ItemIndicator>
            <Check className="size-4 text-brand-700" />
          </DropdownPrimitive.ItemIndicator>
        </span>
        {children}
      </DropdownPrimitive.CheckboxItem>
    );
  },
);

export const DropdownMenuLabel = forwardRef<ElementRef<typeof DropdownPrimitive.Label>, ComponentPropsWithoutRef<typeof DropdownPrimitive.Label>>(
  function DropdownMenuLabel({ className, ...props }, ref) {
    return <DropdownPrimitive.Label ref={ref} className={cn('px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400', className)} {...props} />;
  },
);

export const DropdownMenuSeparator = forwardRef<ElementRef<typeof DropdownPrimitive.Separator>, ComponentPropsWithoutRef<typeof DropdownPrimitive.Separator>>(
  function DropdownMenuSeparator({ className, ...props }, ref) {
    return <DropdownPrimitive.Separator ref={ref} className={cn('-mx-1.5 my-1.5 h-px bg-border', className)} {...props} />;
  },
);

/* ----------------------------------------------------------------- tooltip */

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export const TooltipContent = forwardRef<ElementRef<typeof TooltipPrimitive.Content>, ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>>(
  function TooltipContent({ className, sideOffset = 6, ...props }, ref) {
    return (
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          ref={ref}
          sideOffset={sideOffset}
          className={cn('z-[80] max-w-xs rounded-lg bg-ink-900 px-3 py-2 text-xs leading-relaxed text-white shadow-raised data-[state=delayed-open]:animate-[popover-in_120ms_ease-out]', className)}
          {...props}
        />
      </TooltipPrimitive.Portal>
    );
  },
);
