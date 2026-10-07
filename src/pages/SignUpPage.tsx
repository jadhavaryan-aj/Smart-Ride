import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MailCheck, TriangleAlert } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useApi, useAuth } from '@/app/providers';
import { Callout, PasswordInput, PasswordStrength } from '@/components/common/form-bits';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/form-controls';
import { campusConfig, isCampusEmail } from '@/config/campus';
import { useDocumentTitle } from '@/hooks/utility';
import { ApiError, toUserMessage } from '@/lib/errors';
import { signUpSchema, type SignUpValues } from '@/lib/validation';
import { useRef, useState } from 'react';

const ROLE_LABELS = { student: 'Student', faculty: 'Faculty', staff: 'Staff' } as const;

export default function SignUpPage() {
  useDocumentTitle('Create your account');
  const api = useApi();
  const { status } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  // Auth state can flip to "authenticated" before the mutation callback runs, so remember why we are here.
  const justSignedUp = useRef(false);

  const {
    register,
    handleSubmit,
    control,
    watch,
    setError,
    formState: { errors },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: '', email: '', password: '', role: 'student', phone: '' },
    mode: 'onTouched',
  });

  const email = watch('email');
  const password = watch('password');
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const campus = emailLooksValid && isCampusEmail(email.trim());

  const signUp = useMutation({
    mutationFn: (values: SignUpValues) => api.auth.signUp(values),
    onMutate: () => {
      justSignedUp.current = true;
    },
    onSuccess: (result) => {
      if (result.needsEmailConfirmation) {
        justSignedUp.current = false;
        setConfirmEmail(email.trim());
        return;
      }
      queryClient.clear();
      navigate('/verify', { replace: true });
    },
    onError: (error) => {
      justSignedUp.current = false;
      if (error instanceof ApiError && error.fieldErrors) {
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (field in signUpSchema.shape) setError(field as keyof SignUpValues, { message });
        }
      }
    },
  });

  if (status === 'authenticated') return <Navigate to={justSignedUp.current ? '/verify' : '/dashboard'} replace />;

  if (confirmEmail) {
    return (
      <div className="text-center">
        <span className="mx-auto inline-flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-8 ring-brand-50/60">
          <MailCheck className="size-6" aria-hidden="true" />
        </span>
        <h1 className="mt-6 font-display text-3xl font-extrabold tracking-tight">Check your inbox</h1>
        <p className="mt-3 text-muted-foreground">
          We sent a confirmation link to <strong className="text-foreground">{confirmEmail}</strong>. Open it to confirm your email, then log in to finish campus verification.
        </p>
        <Button asChild size="lg" className="mt-8 w-full">
          <Link to="/login">Go to log in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-3xl font-extrabold tracking-tight">Create your account</h1>
      <p className="mt-2 text-muted-foreground">Join verified {campusConfig.collegeShortName} students, faculty and staff sharing rides.</p>

      <form onSubmit={handleSubmit((values) => signUp.mutate(values))} noValidate className="mt-8 space-y-5">
        {signUp.isError && !(signUp.error instanceof ApiError && signUp.error.fieldErrors) && <Callout tone="error">{toUserMessage(signUp.error)}</Callout>}

        <FormField label="Full name" htmlFor="fullName" error={errors.fullName?.message}>
          <Input id="fullName" autoComplete="name" placeholder="Ananya Reddy" aria-invalid={!!errors.fullName} {...register('fullName')} />
        </FormField>

        <FormField label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@vnrvjiet.in" aria-invalid={!!errors.email} aria-describedby="email-status" {...register('email')} />
          <div id="email-status" aria-live="polite" className="min-h-5">
            {campus && (
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-brand-700">
                <BadgeCheck className="size-4" aria-hidden="true" /> Campus email detected ✓
              </p>
            )}
            {emailLooksValid && !campus && (
              <p className="flex items-start gap-1.5 text-[13px] text-saffron-700">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  This isn’t a campus email address for {campusConfig.collegeShortName}. You can still sign up, but you will not be verified until an administrator reviews your ID.
                </span>
              </p>
            )}
          </div>
        </FormField>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Phone number" htmlFor="phone" error={errors.phone?.message} hint="Kept private — never shown to other members.">
            <Input id="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="98765 43210" aria-invalid={!!errors.phone} {...register('phone')} />
          </FormField>
          <FormField label="I am a" htmlFor="role" error={errors.role?.message}>
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="role" aria-label="Your role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ROLE_LABELS) as Array<keyof typeof ROLE_LABELS>).map((role) => (
                      <SelectItem key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        </div>

        <FormField label="Password" htmlFor="password" error={errors.password?.message} hint="At least 8 characters with a letter and a number.">
          <PasswordInput id="password" autoComplete="new-password" aria-invalid={!!errors.password} {...register('password')} />
          <PasswordStrength value={password} />
        </FormField>

        <Button type="submit" size="lg" className="w-full" loading={signUp.isPending}>
          Create account
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          By creating an account you agree to share rides respectfully and follow the{' '}
          <Link to="/safety" className="font-medium text-brand-700 hover:underline">
            community safety guidelines
          </Link>
          .
        </p>
      </form>

      <p className="mt-8 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-brand-700 hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
