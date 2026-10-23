import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MailCheck, TriangleAlert } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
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

const ROLES = ['student', 'faculty', 'staff'] as const;

export default function SignUpPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('auth.signup.docTitle'));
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
        <h1 className="mt-6 font-display text-3xl font-extrabold tracking-tight">{t('auth.signup.checkInbox')}</h1>
        <p className="mt-3 text-muted-foreground">
          {t('auth.signup.checkInboxBefore')} <strong className="text-foreground">{confirmEmail}</strong>. {t('auth.signup.checkInboxAfter')}
        </p>
        <Button asChild size="lg" className="mt-8 w-full">
          <Link to="/login">{t('auth.signup.goToLogin')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('auth.signup.title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('auth.signup.intro', { college: campusConfig.collegeShortName })}</p>

      <form onSubmit={handleSubmit((values) => signUp.mutate(values))} noValidate className="mt-8 space-y-5">
        {signUp.isError && !(signUp.error instanceof ApiError && signUp.error.fieldErrors) && <Callout tone="error">{toUserMessage(signUp.error)}</Callout>}

        <FormField label={t('auth.signup.fullName')} htmlFor="fullName" error={errors.fullName?.message}>
          <Input id="fullName" autoComplete="name" placeholder="Ananya Reddy" aria-invalid={!!errors.fullName} {...register('fullName')} />
        </FormField>

        <FormField label={t('auth.signup.email')} htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@vnrvjiet.in" aria-invalid={!!errors.email} aria-describedby="email-status" {...register('email')} />
          <div id="email-status" aria-live="polite" className="min-h-5">
            {campus && (
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-brand-700">
                <BadgeCheck className="size-4" aria-hidden="true" /> {t('auth.signup.campusDetected')}
              </p>
            )}
            {emailLooksValid && !campus && (
              <p className="flex items-start gap-1.5 text-[13px] text-saffron-700">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('auth.signup.notCampus', { college: campusConfig.collegeShortName })}
                </span>
              </p>
            )}
          </div>
        </FormField>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t('auth.signup.phone')} htmlFor="phone" error={errors.phone?.message} hint={t('auth.signup.phoneHint')}>
            <Input id="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="98765 43210" aria-invalid={!!errors.phone} {...register('phone')} />
          </FormField>
          <FormField label={t('auth.signup.role')} htmlFor="role" error={errors.role?.message}>
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="role" aria-label={t('auth.signup.roleLabel')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {t(`auth.signup.${role}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        </div>

        <FormField label={t('auth.signup.password')} htmlFor="password" error={errors.password?.message} hint={t('auth.signup.passwordHint')}>
          <PasswordInput id="password" autoComplete="new-password" aria-invalid={!!errors.password} {...register('password')} />
          <PasswordStrength value={password} />
        </FormField>

        <Button type="submit" size="lg" className="w-full" loading={signUp.isPending}>
          {t('auth.signup.submit')}
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          {t('auth.signup.termsBefore')}{' '}
          <Link to="/safety" className="font-medium text-brand-700 hover:underline">
            {t('auth.signup.termsLink')}
          </Link>
          .
        </p>
      </form>

      <p className="mt-8 text-center text-sm text-muted-foreground">
        {t('auth.signup.alreadyHave')}{' '}
        <Link to="/login" className="font-semibold text-brand-700 hover:underline">
          {t('auth.signup.login')}
        </Link>
      </p>
    </div>
  );
}
