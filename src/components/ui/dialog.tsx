import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createContext, useCallback, useContext, useState, type ComponentPropsWithoutRef, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

/**
 * Dialog and Sheet share one pattern: Radix handles focus trapping, scroll locking and ARIA;
 * Motion handles enter/exit via `forceMount` + AnimatePresence. Both honour reduced motion.
 */

const OpenContext = createContext(false);

interface RootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

function useOpenState({ open, defaultOpen = false, onOpenChange }: Omit<RootProps, 'children'>) {
  const [internal, setInternal] = useState(defaultOpen);
  const controlled = open !== undefined;
  const value = controlled ? open : internal;
  const onChange = useCallback(
    (next: boolean) => {
      if (!controlled) setInternal(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );
  return [value, onChange] as const;
}

export function Dialog({ children, ...rest }: RootProps) {
  const [open, onChange] = useOpenState(rest);
  return (
    <OpenContext.Provider value={open}>
      <DialogPrimitive.Root open={open} onOpenChange={onChange}>
        {children}
      </DialogPrimitive.Root>
    </OpenContext.Provider>
  );
}

export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const closeButton =
  'absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface ContentProps extends Omit<ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, 'asChild'> {
  hideClose?: boolean;
}

export function DialogContent({ className, children, hideClose, ...props }: ContentProps) {
  const open = useContext(OpenContext);
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {open && (
        <DialogPrimitive.Portal forceMount>
          <DialogPrimitive.Overlay asChild forceMount>
            <motion.div
              className="fixed inset-0 z-[60] bg-ink-950/45 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            />
          </DialogPrimitive.Overlay>
          <div className="pointer-events-none fixed inset-0 z-[61] flex items-end justify-center p-0 sm:items-center sm:p-4">
            <DialogPrimitive.Content asChild forceMount {...props}>
              <motion.div
                className={cn(
                  'pointer-events-auto relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border bg-card p-6 shadow-float sm:max-w-lg sm:rounded-2xl',
                  className,
                )}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
                transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
              >
                {children}
                {!hideClose && (
                  <DialogPrimitive.Close className={closeButton} aria-label="Close">
                    <X className="size-4" />
                  </DialogPrimitive.Close>
                )}
              </motion.div>
            </DialogPrimitive.Content>
          </div>
        </DialogPrimitive.Portal>
      )}
    </AnimatePresence>
  );
}

export function DialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mb-4 space-y-1.5 pr-8', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentPropsWithoutRef<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('font-display text-lg font-bold leading-tight tracking-tight', className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentPropsWithoutRef<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

/* ------------------------------------------------------------------- sheet */

export const Sheet = Dialog;
export const SheetTrigger = DialogTrigger;
export const SheetClose = DialogClose;
export const SheetTitle = DialogTitle;
export const SheetDescription = DialogDescription;

interface SheetContentProps extends ContentProps {
  side?: 'left' | 'right' | 'bottom';
}

const sideClasses = {
  left: 'inset-y-0 left-0 h-full w-[88%] max-w-sm rounded-r-2xl border-r',
  right: 'inset-y-0 right-0 h-full w-[92%] max-w-md rounded-l-2xl border-l',
  bottom: 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl border-t',
} as const;

const sideMotion = {
  left: { x: '-100%' },
  right: { x: '100%' },
  bottom: { y: '100%' },
} as const;

export function SheetContent({ side = 'right', className, children, hideClose, ...props }: SheetContentProps) {
  const open = useContext(OpenContext);
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {open && (
        <DialogPrimitive.Portal forceMount>
          <DialogPrimitive.Overlay asChild forceMount>
            <motion.div
              className="fixed inset-0 z-[60] bg-ink-950/45 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
            />
          </DialogPrimitive.Overlay>
          <DialogPrimitive.Content asChild forceMount {...props}>
            <motion.div
              className={cn('fixed z-[61] flex flex-col overflow-y-auto bg-card p-6 shadow-float', sideClasses[side], className)}
              initial={reduce ? { opacity: 0 } : sideMotion[side]}
              animate={reduce ? { opacity: 1 } : { x: 0, y: 0 }}
              exit={reduce ? { opacity: 0 } : sideMotion[side]}
              transition={{ type: 'spring', duration: 0.38, bounce: 0 }}
            >
              {children}
              {!hideClose && (
                <DialogPrimitive.Close className={closeButton} aria-label="Close">
                  <X className="size-4" />
                </DialogPrimitive.Close>
              )}
            </motion.div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      )}
    </AnimatePresence>
  );
}
