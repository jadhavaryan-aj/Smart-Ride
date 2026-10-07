import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FlaskConical } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useApi, useAuth } from '@/app/providers';
import { Callout, PasswordInput } from '@/components/common/form-bits';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { UserAvatar } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { useDocumentTitle } from '@/hooks/utility';
import { toUserMessage } from '@/lib/errors';
import { loginSchema, type LoginValues } from '@/lib/validation';

export default function LoginPage() {
  useDocumentTitle('Log in');
  const api = useApi();
  const { status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard';

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const signIn = useMutation({
    mutationFn: (values: LoginValues) => api.auth.signIn(values.email, values.password),
    onSuccess: () => {
      queryClient.clear();
      navigate(from, { replace: true });
    },
  });

  const demoSignIn = useMutation({
    mutationFn: (personaId: string) => api.demo!.signInAs(personaId),
    onSuccess: () => {
      queryClient.clear();
      navigate(from, { replace: true });
    },
  });

  if (status === 'authenticated') return <Navigate to={from} replace />;

  const resetPassword = async () => {
    const email = getValues('email').trim();
    if (!email) {
      toast.error('Enter your email first', 'We will send the reset link to that address.');
      return;
    }
    try {
      await api.auth.requestPasswordReset(email);
      toast.success('Check your inbox', 'If that account exists, a reset link is on its way.');
    } catch (error) {
      toast.error('Could not send reset link', toUserMessage(error));
    }
  };

  return (
    <div>
      <h1 className="font-display text-3xl font-extrabold tracking-tight">Welcome back</h1>
      <p className="mt-2 text-muted-foreground">Log in to find and share rides with your campus community.</p>

      <form onSubmit={handleSubmit((values) => signIn.mutate(values))} noValidate className="mt-8 space-y-5">
        {signIn.isError && <Callout tone="error">{toUserMessage(signIn.error)}</Callout>}
        <FormField label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@vnrvjiet.in" aria-invalid={!!errors.email} aria-describedby={errors.email ? 'email-error' : undefined} {...register('email')} />
        </FormField>
        <FormField label="Password" htmlFor="password" error={errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" placeholder="Your password" aria-invalid={!!errors.password} aria-describedby={errors.password ? 'password-error' : undefined} {...register('password')} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={signIn.isPending}>
          Log in
        </Button>
        {!api.demo && (
          <button type="button" onClick={() => void resetPassword()} className="block w-full text-center text-sm font-medium text-brand-700 hover:underline">
            Forgot your password?
          </button>
        )}
      </form>

      {api.demo && (
        <section aria-labelledby="demo-accounts" className="mt-8 rounded-2xl border border-dashed border-saffron-300 bg-saffron-50/60 p-4">
          <h2 id="demo-accounts" className="flex items-center gap-2 font-display text-sm font-bold text-saffron-700">
            <FlaskConical className="size-4" aria-hidden="true" /> Try a demo account
          </h2>
          <p className="mt-1 text-xs text-saffron-700/80">Demo mode: sample members live in this browser. No password needed — pick someone to explore as.</p>
          {demoSignIn.isError && <Callout tone="error" className="mt-3">{toUserMessage(demoSignIn.error)}</Callout>}
          <ul className="mt-3 space-y-1.5">
            {api.demo.personas.map((persona) => (
              <li key={persona.id}>
                <button
                  type="button"
                  disabled={demoSignIn.isPending}
                  onClick={() => demoSignIn.mutate(persona.id)}
                  className="group flex w-full items-center gap-3 rounded-xl border bg-card p-2.5 text-left transition-[border-color,box-shadow] hover:border-brand-300 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <UserAvatar name={persona.label} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{persona.label}</span>
                    <span className="block text-xs leading-snug text-muted-foreground">{persona.description}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-8 text-center text-sm text-muted-foreground">
        New to SmartRide?{' '}
        <Link to="/signup" className="font-semibold text-brand-700 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
