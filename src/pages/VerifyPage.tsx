import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useProfile } from '@/app/providers';
import { PageContainer, PageHeader } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives';
import { VerificationCard } from '@/features/auth/VerificationCard';
import { PreferencesForm, ProfileDetailsForm } from '@/features/profile/ProfileForms';
import { useDocumentTitle } from '@/hooks/utility';
import { cn } from '@/utils/cn';

function StepMarker({ index, done }: { index: number; done: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold',
        done ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600',
      )}
      aria-hidden="true"
    >
      {done ? <Check className="size-4" strokeWidth={3} /> : index}
    </span>
  );
}

export default function VerifyPage() {
  useDocumentTitle('Verify & set up your profile');
  const profile = useProfile();
  const verified = profile.verificationStatus === 'verified';
  const profileComplete = Boolean(profile.department && profile.phone);

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        eyebrow="Getting started"
        title="Verify your campus account"
        description="SmartRide only works because everyone on it is a real member of the campus community. Three quick steps and you’re set."
      />

      <div className="space-y-6">
        <section aria-labelledby="step-verify">
          <h2 id="step-verify" className="mb-3 flex items-center gap-3 font-display text-base font-bold">
            <StepMarker index={1} done={verified} /> Verify your account
          </h2>
          <VerificationCard />
        </section>

        <section aria-labelledby="step-profile">
          <h2 id="step-profile" className="mb-3 flex items-center gap-3 font-display text-base font-bold">
            <StepMarker index={2} done={profileComplete} /> Create your profile
          </h2>
          <Card>
            <CardHeader>
              <CardTitle>About you</CardTitle>
              <CardDescription>Shown on your public profile: name, role, department, year and bio. Phone, email and gender stay private.</CardDescription>
            </CardHeader>
            <CardContent>
              <ProfileDetailsForm profile={profile} submitLabel="Save profile" />
            </CardContent>
          </Card>
        </section>

        <section aria-labelledby="step-prefs">
          <h2 id="step-prefs" className="mb-3 flex items-center gap-3 font-display text-base font-bold">
            <StepMarker index={3} done={false} /> Travel preferences
          </h2>
          <Card>
            <CardHeader>
              <CardTitle>How you like to travel</CardTitle>
              <CardDescription>Used as your starting filters when you search for rides. You can change them any time in Settings.</CardDescription>
            </CardHeader>
            <CardContent>
              <PreferencesForm profile={profile} />
            </CardContent>
          </Card>
        </section>

        <div className="flex flex-col-reverse items-stretch gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">{verified ? 'You’re all set.' : 'You can finish your profile now and verify later.'}</p>
          <Button asChild size="lg">
            <Link to={verified ? '/find-ride' : '/dashboard'}>{verified ? 'Find my first ride' : 'Go to dashboard'}</Link>
          </Button>
        </div>
      </div>
    </PageContainer>
  );
}
