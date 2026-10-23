import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, LogOut, RotateCcw, Rocket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useApi, useAuth, useProfile } from '@/app/providers';
import { VerificationStatusBadge } from '@/components/common/badges';
import { PageContainer, PageHeader } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/form-controls';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { PreferencesForm, ProfileDetailsForm } from '@/features/profile/ProfileForms';
import { DisplaySettings } from '@/features/settings/DisplaySettings';
import { EmergencyContactsSection, SavedPlacesSection } from '@/features/settings/SafetySettings';
import { useDocumentTitle } from '@/hooks/utility';
import { toUserMessage } from '@/lib/errors';

function DemoTools() {
  const api = useApi();
  const demo = api.demo!;
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [bots, setBots] = useState(demo.isBotsEnabled());
  const [offline, setOffline] = useState(demo.isNetworkFailureEnabled());
  const [busy, setBusy] = useState<'live' | 'reset' | null>(null);

  return (
    <Card id="demo" className="scroll-mt-24 border-dashed border-saffron-300 bg-saffron-50/40">
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2 text-saffron-700">
          <FlaskConical className="size-4" aria-hidden="true" /> Demo tools
        </CardTitle>
        <CardDescription>Only visible in demo mode. Sample members are simulated so one person can explore both sides of SmartRide.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Simulated drivers respond</span>
            <span className="text-[13px] text-muted-foreground">Sample drivers accept requests after a few seconds, reply to chat and drive their rides.</span>
          </span>
          <Switch checked={bots} onCheckedChange={(value) => { setBots(value); demo.setBotsEnabled(value); }} aria-label="Simulated drivers respond" />
        </label>
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Simulate network failure</span>
            <span className="text-[13px] text-muted-foreground">Makes every request fail so you can see the error states. Switch it off to recover.</span>
          </span>
          <Switch checked={offline} onCheckedChange={(value) => { setOffline(value); demo.setNetworkFailure(value); void queryClient.invalidateQueries(); }} aria-label="Simulate network failure" />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            loading={busy === 'live'}
            onClick={async () => {
              setBusy('live');
              try {
                const rideId = await demo.startLiveDemoRide();
                await queryClient.invalidateQueries();
                navigate(`/rides/${rideId}/live`);
              } catch (error) {
                toast.error('Couldn’t start a demo ride', toUserMessage(error));
              } finally {
                setBusy(null);
              }
            }}
          >
            <Rocket /> Start a live demo ride
          </Button>
          <Button
            variant="destructive-outline"
            loading={busy === 'reset'}
            onClick={async () => {
              setBusy('reset');
              await demo.resetData();
              queryClient.clear();
              toast.success('Demo data reset');
              navigate('/dashboard');
              setBusy(null);
            }}
          >
            <RotateCcw /> Reset demo data
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function SettingsPage() {
  useDocumentTitle('Settings');
  const api = useApi();
  const profile = useProfile();
  const { profile: current } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hash } = useLocation();

  useEffect(() => {
    if (!hash) return;
    const timer = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    return () => clearTimeout(timer);
  }, [hash]);

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Settings" description="Your account, travel preferences, safety contacts and privacy." />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle as="h2">Account</CardTitle>
            <CardDescription>Your sign-in email can’t be changed here.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Email</dt>
                <dd className="mt-1 text-sm font-semibold">{profile.email}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Campus verification</dt>
                <dd className="mt-1 flex items-center gap-2 text-sm">
                  <VerificationStatusBadge status={profile.verificationStatus} />
                  {profile.verificationStatus !== 'verified' && (
                    <Link to="/verify" className="font-semibold text-brand-700 hover:underline">
                      Finish verification
                    </Link>
                  )}
                </dd>
              </div>
            </dl>
            <ProfileDetailsForm profile={current ?? profile} submitLabel="Save account details" />
          </CardContent>
        </Card>

        <DisplaySettings />

        <Card id="preferences" className="scroll-mt-24">
          <CardHeader>
            <CardTitle as="h2">Travel preferences</CardTitle>
            <CardDescription>Your starting filters in Find a ride and the defaults on rides you offer.</CardDescription>
          </CardHeader>
          <CardContent>
            <PreferencesForm profile={current ?? profile} />
          </CardContent>
        </Card>

        <EmergencyContactsSection />
        <SavedPlacesSection />

        <Card>
          <CardHeader>
            <CardTitle as="h2">Privacy</CardTitle>
            <CardDescription>What SmartRide shares, and with whom.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5 text-sm leading-relaxed text-ink-700">
              <li><strong>Visible to verified members:</strong> name, role, rating, ride counts, bio and travel preferences (department and year only if you allow it).</li>
              <li><strong>Visible to people on your ride:</strong> your pickup point and, during a live ride, your driver’s location.</li>
              <li><strong>Never shown to other members:</strong> your email, phone number, gender and emergency contacts.</li>
              <li><strong>Administrators</strong> of the {campusConfig.collegeShortName} pilot can see account details to verify members and review reports — they cannot read your ride chats.</li>
            </ul>
          </CardContent>
        </Card>

        {api.demo && <DemoTools />}

        <div className="flex justify-end">
          <Button
            variant="outline"
            onClick={async () => {
              await api.auth.signOut();
              queryClient.clear();
              navigate('/login');
            }}
          >
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    </PageContainer>
  );
}
