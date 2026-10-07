import { motion, useReducedMotion } from 'motion/react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { createContext, forwardRef, useContext, useId, useState, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '@/utils/cn';

interface TabsContextValue {
  value: string | undefined;
  indicatorId: string;
}

const TabsContext = createContext<TabsContextValue>({ value: undefined, indicatorId: 'tabs' });

type TabsProps = ComponentPropsWithoutRef<typeof TabsPrimitive.Root>;

/** Tabs with a sliding indicator. Works controlled (`value`) or uncontrolled (`defaultValue`). */
export function Tabs({ value, defaultValue, onValueChange, ...props }: TabsProps) {
  const [internal, setInternal] = useState(defaultValue);
  const indicatorId = useId();
  const current = value ?? internal;
  return (
    <TabsContext.Provider value={{ value: current, indicatorId }}>
      <TabsPrimitive.Root
        value={current}
        onValueChange={(next) => {
          setInternal(next);
          onValueChange?.(next);
        }}
        {...props}
      />
    </TabsContext.Provider>
  );
}

export const TabsList = forwardRef<ElementRef<typeof TabsPrimitive.List>, ComponentPropsWithoutRef<typeof TabsPrimitive.List>>(
  function TabsList({ className, ...props }, ref) {
    return (
      <TabsPrimitive.List
        ref={ref}
        className={cn('scrollbar-none relative flex w-full items-center gap-1 overflow-x-auto border-b', className)}
        {...props}
      />
    );
  },
);

export const TabsTrigger = forwardRef<ElementRef<typeof TabsPrimitive.Trigger>, ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>>(
  function TabsTrigger({ className, children, value, ...props }, ref) {
    const { value: current, indicatorId } = useContext(TabsContext);
    const reduce = useReducedMotion();
    const active = current === value;
    return (
      <TabsPrimitive.Trigger
        ref={ref}
        value={value}
        className={cn(
          'relative inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-medium text-ink-500 transition-colors',
          'hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset rounded-t-lg',
          'data-[state=active]:text-foreground',
          className,
        )}
        {...props}
      >
        {children}
        {active && (
          <motion.span
            layoutId={indicatorId}
            aria-hidden="true"
            className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary"
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 40 }}
          />
        )}
      </TabsPrimitive.Trigger>
    );
  },
);

export const TabsContent = forwardRef<ElementRef<typeof TabsPrimitive.Content>, ComponentPropsWithoutRef<typeof TabsPrimitive.Content>>(
  function TabsContent({ className, ...props }, ref) {
    return <TabsPrimitive.Content ref={ref} className={cn('mt-5 focus-visible:outline-none', className)} {...props} />;
  },
);
