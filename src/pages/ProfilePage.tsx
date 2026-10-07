import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Camera, Flag, GraduationCap, Pencil, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApi, useAuth, useProfile } from '@/app/providers';
import { VerificationStatusBadge, VerifiedBadge } from '@/components/common/badges';
import { PageContainer, StatsCard } from '@/components/common/layout-bits';
import { Stars } from '@/components/common/rating';
import { ImpactCard } from '@/components/rides/ImpactCard';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/dialog';
import { Badge, Card, Separator, UserAvatar } from '@/components/ui/primitives';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { PreferencesForm, ProfileDetailsForm, TRAVEL_TIME_LABELS } from '@/features/profile/ProfileForms';
import { ReportDialog } from '@/features/safety/ReportDialog';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import { toUserMessage } from '@/lib/errors';
import { formatShortDate, timeAgo } from '@/lib/time';
import type { PublicProfile } from '@/types/domain';
import { resizeImageToBlob } from '@/utils/image';
import { formatRating } from '@/utils/format';
import { CheckCircle2, Car, MessageSquareQuote, Users } from 'lucide-react';

const ROLE_LABEL = { student: 'Student', faculty: 'Faculty', staff: 'Staff', admin: 'Administrator' } as const;

function PreferenceChips({ profile }: { profile: Pick<PublicProfile, 'preferences'> }) {
  const { preferences } = profile;
  const chips = [
    `Travels ${TRAVEL_TIME_LABELS[preferences.preferredTravelTime].split(' (')[0]!.toLowerCase()}`,
    preferences.preferredRideType === 'any' ? 'Car or bike' : `Prefers ${preferences.preferredRideType}`,
    preferences.smoking === 'no_smoking' ? 'No smoking' : 'Fine with smoking',
    preferences.music === 'any' ? 'Any music' : preferences.music === 'quiet' ? 'Quiet rides' : 'Soft music',
  ];
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Travel preferences">
      {chips.map((chip) => (
        <li key={chip}>
          <Badge variant="outline">{chip}</Badge>
        </li>
      ))}
    </ul>
  );
}

function Reviews({ userId, canSee = true }: { userId: string; canSee?: boolean }) {
  const api = useApi();
  const query = useInfiniteQuery({
    queryKey: qk.reviews(userId),
    initialPageParam: 1,
    enabled: canSee,
    queryFn: ({ pageParam }) => api.profiles.listReviews(userId, pageParam, 5),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });
  const reviews = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Card className="p-5">
      <h2 className="mb-4 flex items-center gap-2 font-display text-base font-bold">
        <MessageSquareQuote className="size-4 text-brand-600" aria-hidden="true" /> Reviews
      </h2>
      {query.isPending && <div className="skeleton h-24" aria-hidden="true" />}
      {query.isError && <ErrorState compact onRetry={() => void query.refetch()} />}
      {query.data && reviews.length === 0 && <p className="text-sm text-muted-foreground">No written reviews yet. Reviews appear after completed rides.</p>}
      <ul className="divide-y">
        {reviews.map((review) => (
          <li key={review.id} className="flex gap-3 py-4 first:pt-0 last:pb-0">
            <UserAvatar name={review.raterName} src={review.raterAvatarUrl} size="sm" />
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className="font-semibold">{review.raterName}</span>
                <Stars value={review.stars} size="xs" />
                <span className="text-xs text-muted-foreground">{timeAgo(review.createdAt)}</span>
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-700">{review.review}</p>
            </div>
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <Button variant="outline" size="sm" className="mt-4" onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>
          Show more reviews
        </Button>
      )}
    </Card>
  );
}

function AvatarEditor({ name, src }: { name: string; src: string | null }) {
  const api = useApi();
  const { refresh } = useAuth();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const blob = await resizeImageToBlob(file);
      const url = await api.profiles.uploadAvatar(blob);
      await api.profiles.updateMe({ avatarUrl: url });
      await refresh();
      toast.success('Profile photo updated');
    } catch (error) {
      toast.error('Couldn’t update your photo', toUserMessage(error));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="relative">
      <UserAvatar name={name} src={src} size="xl" />
      <input ref={input} id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => void onFile(event.target.files?.[0])} />
      <Button type="button" variant="outline" size="icon-sm" className="absolute -bottom-1 -right-1 rounded-full bg-card shadow-sm" aria-label="Change profile photo" loading={busy} onClick={() => input.current?.click()}>
        <Camera />
      </Button>
    </div>
  );
}

function ProfileView({ profile, own }: { profile: PublicProfile & { email?: string; phone?: string | null }; own: boolean }) {
  const [editing, setEditing] = useState<'details' | 'preferences' | null>(null);
  const [reporting, setReporting] = useState(false);
  const me = useProfile();
  const api = useApi();
  const impact = useQuery({ queryKey: qk.impact, queryFn: () => api.profiles.getImpact(), enabled: own });

  return (
    <PageContainer>
      <Card className="overflow-hidden">
        <div className="h-24 bg-brand-900 bg-[radial-gradient(circle_at_20%_120%,var(--color-brand-700),transparent_60%)]" aria-hidden="true" />
        <div className="px-5 pb-6 sm:px-8">
          <div className="-mt-12 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              {own ? <AvatarEditor name={profile.fullName} src={profile.avatarUrl} /> : <UserAvatar name={profile.fullName} src={profile.avatarUrl} size="xl" />}
              <div className="pb-1">
                <h1 className="font-display text-2xl font-extrabold tracking-tight">{profile.fullName}</h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-ink-600">
                  <Badge variant="neutral">{ROLE_LABEL[profile.role]}</Badge>
                  <VerifiedBadge status={profile.verificationStatus} />
                  {profile.ratingCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Stars value={profile.ratingAvg} /> <strong className="text-ink-900">{formatRating(profile.ratingAvg)}</strong>
                      <span className="text-muted-foreground">({profile.ratingCount})</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">No ratings yet</span>
                  )}
                </div>
                {(profile.department || profile.year) && (
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <GraduationCap className="size-4" aria-hidden="true" />
                    {[profile.department, profile.year ? `Year ${profile.year}` : null].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {own ? (
                <>
                  <Button onClick={() => setEditing('details')}>
                    <Pencil /> Edit profile
                  </Button>
                  <Button variant="outline" onClick={() => setEditing('preferences')}>
                    <SlidersHorizontal /> Preferences
                  </Button>
                </>
              ) : (
                profile.id !== me.id && (
                  <Button variant="outline" onClick={() => setReporting(true)}>
                    <Flag /> Report user
                  </Button>
                )
              )}
            </div>
          </div>
          {profile.bio && <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-ink-700">{profile.bio}</p>}
          <Separator className="my-5" />
          <PreferenceChips profile={profile} />
          <p className="mt-4 text-xs text-muted-foreground">Member since {formatShortDate(profile.memberSince)} · {campusConfig.collegeShortName}{profile.isDemo && ' · Demo member'}</p>
        </div>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatsCard icon={CheckCircle2} label="Completed rides" value={profile.ridesCompleted} />
            <StatsCard icon={Car} tone="blue" label="Rides offered" value={profile.ridesOffered} />
            <StatsCard icon={Users} tone="rose" label="Rides joined" value={profile.ridesJoined} />
            <StatsCard icon={CheckCircle2} tone="saffron" label="Rating" value={profile.ratingAvg} decimals={1} hint={`${profile.ratingCount} ratings`} />
          </div>
          <Reviews userId={profile.id} />
        </div>
        <aside className="min-w-0 space-y-6">
          {own && <ImpactCard impact={impact.data} loading={impact.isPending} />}
          {own && (
            <Card className="p-5">
              <h2 className="font-display text-base font-bold">What others can see</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                Your name, role, rating, ride counts, bio and preferences are visible to verified members. Department and year are shown only if you allow it. Your email, phone number and gender are never shown to other members.
              </p>
              <div className="mt-3 flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Verification:</span> <VerificationStatusBadge status={profile.verificationStatus} />
              </div>
            </Card>
          )}
        </aside>
      </div>

      {own && (
        <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
          <SheetContent side="right" className="sm:max-w-lg">
            <SheetTitle>{editing === 'preferences' ? 'Travel preferences' : 'Edit profile'}</SheetTitle>
            <SheetDescription className="mb-5 mt-1 text-sm text-muted-foreground">
              {editing === 'preferences' ? 'Used as your starting filters when you search for rides.' : 'This is what other verified members see on your public profile.'}
            </SheetDescription>
            {editing === 'details' && <ProfileDetailsForm profile={me} onSaved={() => setEditing(null)} />}
            {editing === 'preferences' && <PreferencesForm profile={me} onSaved={() => setEditing(null)} />}
          </SheetContent>
        </Sheet>
      )}
      {!own && <ReportDialog open={reporting} onOpenChange={setReporting} target={{ id: profile.id, name: profile.fullName }} subject={profile.fullName} />}
    </PageContainer>
  );
}

export default function ProfilePage() {
  const { userId } = useParams();
  const api = useApi();
  const me = useProfile();
  const own = !userId || userId === me.id;
  useDocumentTitle(own ? 'Your profile' : 'Member profile');

  const other = useQuery({ queryKey: qk.profile(userId ?? ''), queryFn: () => api.profiles.getPublic(userId!), enabled: !own });

  if (own) return <ProfileView profile={me} own />;
  if (other.isPending) return <PageSkeleton />;
  if (other.isError) {
    return (
      <PageContainer>
        <Card>
          <EmptyState icon={Users} tone="neutral" title="We couldn’t find that profile" description="The member may not exist, or you may need to verify your account to view profiles." />
        </Card>
      </PageContainer>
    );
  }
  return <ProfileView profile={other.data} own={false} />;
}
