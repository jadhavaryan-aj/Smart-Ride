import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

/** Fade/slide a block in once as it scrolls into view. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-70px' }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

interface SectionIntroProps {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  align?: 'left' | 'center';
  tone?: 'light' | 'dark';
}

export function SectionIntro({ eyebrow, title, description, align = 'center', tone = 'light' }: SectionIntroProps) {
  return (
    <div className={cn('max-w-2xl', align === 'center' && 'mx-auto text-center')}>
      <p className={cn('text-xs font-bold uppercase tracking-[0.2em]', tone === 'light' ? 'text-brand-700' : 'text-brand-300')}>{eyebrow}</p>
      <h2 className={cn('mt-3 font-display text-3xl font-extrabold tracking-tight md:text-4xl', tone === 'light' ? 'text-ink-900' : 'text-white')}>
        {title}
      </h2>
      {description && (
        <p className={cn('mt-4 text-base leading-relaxed md:text-[17px]', tone === 'light' ? 'text-muted-foreground' : 'text-white/70')}>{description}</p>
      )}
    </div>
  );
}

export function Section({ children, className, id, tone = 'default' }: { children: ReactNode; className?: string; id?: string; tone?: 'default' | 'card' | 'dark' }) {
  return (
    <section
      id={id}
      className={cn(
        'py-16 md:py-24',
        tone === 'card' && 'border-y bg-card',
        tone === 'dark' && 'bg-ink-900 text-white',
        className,
      )}
    >
      <div className="mx-auto max-w-7xl px-4 md:px-8">{children}</div>
    </section>
  );
}
