import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Clock, FlaskConical, IdCard, Mail, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useApi, useAuth } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/primitives';
import { Skeleton } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { env } from '@/config/env';
import { qk } from '@/hooks/queryKeys';
import { toUserMessage } from '@/lib/errors';
import { manualVerificationSchema, type ManualVerificationValues } from '@/lib/validation';
import type { CampusVerification } from '@/types/domain';

function Header({ icon: Icon, title, text, tone = 'brand' }: { icon: typeof Mail; title: string; text: string; tone?: 'brand' | 'saffron' | 'red' }) {
  const tones = { brand: 'bg-brand-50 text-brand-700', saffron: 'bg-saffron-50 text-saffron-600', red: 'bg-red-50 text-red-600' } as const;
  return (
    <div className="flex items-start gap-4">
      <span className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div>
        <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function CampusEmailStep() {
  const api = useApi();
  const { profile, refresh } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const demoMode = api.mode === 'demo';

  const send = useMutation({
    mutationFn: () => api.verification.sendCode(),
    onSuccess: (result) => {
      setSent(true);
      setDemoCode(result.demoCode ?? null);
      toast.success(demoMode ? 'Demo code generated' : 'Email sent', demoMode ? 'No real email is sent in demo mode.' : `Check ${profile?.email} for your confirmation link.`);
    },
  });

  const confirm = useMutation({
    mutationFn: () => api.verification.confirmCode(code),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.verification });
      await refresh();
      toast.success('Campus email verified', 'Welcome to the verified community.');
    },
  });

  return (
    <div className="space-y-5">
      <Header
        icon={Mail}
        title="Confirm your campus email"
        text={demoMode ? `We’ll send a 6-digit code to ${profile?.email}.` : `We’ll email a confirmation link to ${profile?.email}. Open it on this device to finish.`}
      />
      {send.isError && <Callout tone="error">{toUserMessage(send.error)}</Callout>}

      {!sent ? (
        <Button onClick={() => send.mutate()} loading={send.isPending}>
          {demoMode ? 'Email me a code' : 'Send confirmation email'}
        </Button>
      ) : demoMode ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            confirm.mutate();
          }}
        >
          {demoCode && (
            <Callout tone="demo" title="Demo mode — no email is actually sent">
              In production this code arrives by email. Your demo code is{' '}
              <strong className="font-mono text-base tracking-[0.2em] text-ink-900">{demoCode}</strong>.
            </Callout>
          )}
          {confirm.isError && <Callout tone="error">{toUserMessage(confirm.error)}</Callout>}
          <FormField label="6-digit code" htmlFor="verify-code">
            <Input
              id="verify-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="max-w-48 text-center font-mono text-lg tracking-[0.35em]"
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={confirm.isPending} disabled={code.length !== 6}>
              Verify email
            </Button>
            <Button type="button" variant="ghost" onClick={() => send.mutate()} loading={send.isPending}>
              Send a new code
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <Callout tone="success">Confirmation email sent. Once you click the link, come back here and refresh your status.</Callout>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={async () => {
                await queryClient.invalidateQueries({ queryKey: qk.verification });
                await refresh();
              }}
            >
              I’ve confirmed my email
            </Button>
            <Button variant="ghost" onClick={() => send.mutate()} loading={send.isPending}>
              Resend email
            </Button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Recognised campus domains: {campusConfig.allowedEmailDomains.join(', ')}.</p>
    </div>
  );
}

function ManualReviewStep({ verification }: { verification: CampusVerification }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const toast = useToast();
  const rejected = verification.status === 'rejected';
  const waiting = verification.status === 'pending' && verification.reviewRequested;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ManualVerificationValues>({
    resolver: zodResolver(manualVerificationSchema),
    defaultValues: { studentIdRef: verification.studentIdRef ?? '', note: verification.note ?? '' },
  });

  const submit = useMutation({
    mutationFn: (values: ManualVerificationValues) => api.verification.submitManualReview(values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.verification });
      toast.success('Submitted for review', 'An administrator will confirm your details.');
    },
  });

  if (waiting) {
    return (
      <div className="space-y-4">
        <Header icon={Clock} tone="saffron" title="Your details are with an administrator" text="Manual reviews usually take a day. You’ll get a notification as soon as it’s done — nothing else to do." />
        <dl className="grid gap-3 rounded-xl bg-muted/60 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">ID reference</dt>
            <dd className="mt-0.5 font-mono font-semibold">{verification.studentIdRef}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Status</dt>
            <dd className="mt-0.5 font-semibold text-saffron-700">Pending review</dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit((values) => submit.mutate(values))} noValidate className="space-y-5">
      <Header
        icon={rejected ? ShieldAlert : IdCard}
        tone={rejected ? 'red' : 'saffron'}
        title={rejected ? 'Verification wasn’t approved' : 'Your email isn’t a campus address'}
        text={
          rejected
            ? 'You can fix the details below and submit again.'
            : `That’s fine — submit your ${campusConfig.collegeShortName} roll number or employee ID and an administrator will review it. Until then you can browse your profile but not ride or offer rides.`
        }
      />
      {rejected && verification.rejectionReason && <Callout tone="error" title="Reason from the reviewer">{verification.rejectionReason}</Callout>}
      {submit.isError && <Callout tone="error">{toUserMessage(submit.error)}</Callout>}
      <FormField label="Roll number / employee ID" htmlFor="mr-id" error={errors.studentIdRef?.message} hint="Only administrators can see this.">
        <Input id="mr-id" autoComplete="off" placeholder="e.g. 22071A0501" aria-invalid={!!errors.studentIdRef} {...register('studentIdRef')} />
      </FormField>
      <FormField label="Note for the reviewer" htmlFor="mr-note" optional error={errors.note?.message}>
        <Textarea id="mr-note" rows={3} maxLength={300} placeholder="e.g. I can show my ID card at the main gate." {...register('note')} />
      </FormField>
      <Button type="submit" loading={submit.isPending}>
        {rejected ? 'Submit again' : 'Submit for review'}
      </Button>
    </form>
  );
}

export function VerificationCard() {
  const api = useApi();
  const { refresh } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: qk.verification, queryFn: () => api.verification.getMine() });
  const demoAvailable = Boolean(api.demo) || env.enableDemoVerification;

  const demoVerify = useMutation({
    mutationFn: () => api.verification.demoVerify(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.verification });
      await refresh();
      toast.success('Verified (demo)', 'Demo verification skips the email step.');
    },
  });

  if (isPending) {
    return (
      <Card className="space-y-4 p-6" aria-busy="true">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-10 w-40" />
      </Card>
    );
  }
  if (isError) {
    return (
      <Card className="p-6">
        <Callout tone="error">Something went wrong. Try again.</Callout>
        <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
          Try again
        </Button>
      </Card>
    );
  }

  if (data.status === 'verified') {
    return (
      <Card className="p-6">
        <Header icon={BadgeCheck} title="You’re a verified campus member" text="Your profile shows the verified badge, and you can now find rides, offer rides and message drivers." />
      </Card>
    );
  }

  return (
    <Card className="p-6">
      {data.isCampusEmail && data.status !== 'rejected' ? <CampusEmailStep /> : <ManualReviewStep verification={data} />}
      {demoAvailable && (
        <div className="mt-6 flex flex-col gap-3 rounded-xl border border-dashed border-saffron-300 bg-saffron-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-saffron-600" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-saffron-700">Demo verification</p>
              <p className="text-[13px] text-saffron-700/80">Development shortcut that skips the check. It is disabled on production backends.</p>
            </div>
          </div>
          <Button variant="outline" size="sm" className="shrink-0 border-saffron-300 bg-card" loading={demoVerify.isPending} onClick={() => demoVerify.mutate()}>
            Verify instantly
          </Button>
        </div>
      )}
      {demoVerify.isError && <Callout tone="error" className="mt-3">{toUserMessage(demoVerify.error)}</Callout>}
    </Card>
  );
}
