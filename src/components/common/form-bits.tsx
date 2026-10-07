import { AlertCircle, CheckCircle2, Eye, EyeOff, Info } from 'lucide-react';
import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Input } from '@/components/ui/form-controls';
import { cn } from '@/utils/cn';

export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PasswordInput(
  { className, ...props },
  ref,
) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? 'text' : 'password'} className={cn('pr-11', className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-muted hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
});

const CALLOUT_TONES = {
  error: { box: 'border-red-200 bg-red-50 text-red-800', icon: AlertCircle },
  success: { box: 'border-brand-200 bg-brand-50 text-brand-900', icon: CheckCircle2 },
  info: { box: 'border-blue-200 bg-blue-50 text-blue-900', icon: Info },
  warning: { box: 'border-saffron-200 bg-saffron-50 text-saffron-700', icon: AlertCircle },
  demo: { box: 'border-dashed border-saffron-300 bg-saffron-50 text-saffron-700', icon: Info },
} as const;

export function Callout({ tone = 'info', title, children, className }: { tone?: keyof typeof CALLOUT_TONES; title?: string; children?: ReactNode; className?: string }) {
  const { box, icon: Icon } = CALLOUT_TONES[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-xl border p-3.5 text-[13px] leading-relaxed', box, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>}
      </div>
    </div>
  );
}

/** Rough strength hint — real enforcement is the zod schema and the backend. */
export function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;
  const level = score <= 2 ? 0 : score <= 3 ? 1 : 2;
  const labels = ['Weak', 'Okay', 'Strong'];
  const colors = ['bg-red-500', 'bg-saffron-400', 'bg-brand-500'];
  return (
    <div className="flex items-center gap-2" aria-live="polite">
      <div className="flex flex-1 gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full', i <= level ? colors[level] : 'bg-ink-100')} />
        ))}
      </div>
      <span className="text-xs font-medium text-ink-500">Password strength: {labels[level]}</span>
    </div>
  );
}
