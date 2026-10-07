import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { useApi, useAuth } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { StarInput } from '@/components/common/rating';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-controls';
import { Card, UserAvatar } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { rideRules } from '@/config/rules';
import { qk } from '@/hooks/queryKeys';
import { toUserMessage } from '@/lib/errors';
import { formatDateLabel } from '@/lib/time';
import type { ID, PendingRating, PublicProfile } from '@/types/domain';

interface RatingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rideId: ID;
  ratee: PublicProfile;
  rateeRole: 'driver' | 'passenger';
  rideLabel: string;
}

type CategoryKey = 'punctuality' | 'communication' | 'driving' | 'respect';

const CATEGORIES: Array<{ key: CategoryKey; label: string; driverOnly?: boolean }> = [
  { key: 'punctuality', label: 'Punctuality' },
  { key: 'communication', label: 'Communication' },
  { key: 'driving', label: 'Driving', driverOnly: true },
  { key: 'respect', label: 'Respect' },
];

/** 1–5 stars plus optional categories and a short review. The backend rejects a second rating for the same ride. */
export function RatingDialog({ open, onOpenChange, rideId, ratee, rateeRole, rideLabel }: RatingDialogProps) {
  const api = useApi();
  const { refresh } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [stars, setStars] = useState(0);
  const [categories, setCategories] = useState<Partial<Record<CategoryKey, number>>>({});
  const [review, setReview] = useState('');
  const [detail, setDetail] = useState(false);

  const submit = useMutation({
    mutationFn: () =>
      api.ratings.submit({
        rideId,
        rateeId: ratee.id,
        stars,
        punctuality: categories.punctuality ?? null,
        communication: categories.communication ?? null,
        driving: rateeRole === 'driver' ? (categories.driving ?? null) : null,
        respect: categories.respect ?? null,
        review: review.trim() || null,
      }),
    onSuccess: async () => {
      toast.success('Thanks for rating', `Your feedback helps keep ${rateeRole === 'driver' ? 'drivers' : 'passengers'} accountable.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.pendingRatings }),
        queryClient.invalidateQueries({ queryKey: qk.myRides() }),
        queryClient.invalidateQueries({ queryKey: qk.ride(rideId) }),
        queryClient.invalidateQueries({ queryKey: qk.profile(ratee.id) }),
        queryClient.invalidateQueries({ queryKey: qk.reviews(ratee.id) }),
      ]);
      await refresh();
      onOpenChange(false);
      setStars(0);
      setCategories({});
      setReview('');
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rate your {rateeRole === 'driver' ? 'driver' : 'passenger'}</DialogTitle>
          <DialogDescription>{rideLabel}</DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 rounded-xl bg-muted/60 p-3">
          <UserAvatar name={ratee.fullName} src={ratee.avatarUrl} size="md" />
          <div>
            <p className="font-semibold leading-tight">{ratee.fullName}</p>
            <p className="text-xs text-muted-foreground">{rateeRole === 'driver' ? 'Your driver' : 'Your passenger'}</p>
          </div>
        </div>

        <form
          className="mt-5 space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (stars > 0) submit.mutate();
          }}
        >
          {submit.isError && <Callout tone="error">{toUserMessage(submit.error)}</Callout>}
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-800">Overall</p>
            <StarInput value={stars} onChange={setStars} label="Overall rating" size="lg" />
          </div>

          <div>
            <button type="button" onClick={() => setDetail((v) => !v)} aria-expanded={detail} className="text-sm font-semibold text-brand-700 hover:underline">
              {detail ? 'Hide details' : 'Add details (optional)'}
            </button>
            {detail && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {CATEGORIES.filter((c) => !c.driverOnly || rateeRole === 'driver').map((category) => (
                  <div key={category.key} className="rounded-lg border p-3">
                    <p className="mb-1.5 text-[13px] font-medium">{category.label}</p>
                    <StarInput
                      value={categories[category.key] ?? 0}
                      onChange={(value) => setCategories((current) => ({ ...current, [category.key]: value }))}
                      label={`${category.label} rating`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="rating-review" className="mb-1.5 flex items-baseline justify-between text-[13px] font-medium text-ink-800">
              Short review <span className="text-xs font-normal text-ink-400">{review.length}/{rideRules.reviewMaxLength}</span>
            </label>
            <Textarea id="rating-review" rows={3} maxLength={rideRules.reviewMaxLength} value={review} onChange={(event) => setReview(event.target.value)} placeholder="How did the ride go? Keep it kind and factual." />
          </div>

          <DialogFooter className="mt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Not now
            </Button>
            <Button type="submit" loading={submit.isPending} disabled={stars === 0}>
              Submit rating
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Banner list of rides still waiting for the member's rating. */
export function PendingRatings({ limit = 3 }: { limit?: number }) {
  const api = useApi();
  const [selected, setSelected] = useState<PendingRating | null>(null);
  const { data } = useQuery({ queryKey: qk.pendingRatings, queryFn: () => api.ratings.pending(), staleTime: 30_000 });
  const items = data?.slice(0, limit) ?? [];
  if (items.length === 0) return null;

  return (
    <>
      <Card className="border-saffron-200 bg-saffron-50/50 p-4">
        <h2 className="flex items-center gap-2 font-display text-sm font-bold text-saffron-700">
          <Star className="size-4 fill-saffron-400 text-saffron-400" aria-hidden="true" /> How were your recent rides?
        </h2>
        <ul className="mt-3 space-y-2">
          {items.map((item) => (
            <li key={`${item.ride.id}-${item.ratee.id}`} className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-xs">
              <UserAvatar name={item.ratee.fullName} src={item.ratee.avatarUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  Rate {item.ratee.fullName} <span className="font-normal text-muted-foreground">({item.rateeRole})</span>
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {item.ride.originName} → {item.ride.destinationName} · {formatDateLabel(item.ride.departAt)}
                </p>
              </div>
              <Button size="sm" onClick={() => setSelected(item)}>
                Rate
              </Button>
            </li>
          ))}
        </ul>
      </Card>
      {selected && (
        <RatingDialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          rideId={selected.ride.id}
          ratee={selected.ratee}
          rateeRole={selected.rateeRole}
          rideLabel={`${selected.ride.originName} → ${selected.ride.destinationName} · ${formatDateLabel(selected.ride.departAt)}`}
        />
      )}
    </>
  );
}

/** Rating prompts for one specific (completed) ride — shown on the ride page. */
export function RideRatingPrompt({ rideId }: { rideId: ID }) {
  const api = useApi();
  const [selected, setSelected] = useState<PendingRating | null>(null);
  const { data } = useQuery({ queryKey: qk.pendingRatings, queryFn: () => api.ratings.pending(), staleTime: 30_000 });
  const items = (data ?? []).filter((item) => item.ride.id === rideId);
  if (items.length === 0) return null;
  return (
    <div className="space-y-2 rounded-xl border border-saffron-200 bg-saffron-50/60 p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-saffron-700">
        <Star className="size-4 fill-saffron-400 text-saffron-400" aria-hidden="true" /> Rate this ride
      </p>
      {items.map((item) => (
        <div key={item.ratee.id} className="flex items-center gap-3 rounded-lg bg-card p-2.5 shadow-xs">
          <UserAvatar name={item.ratee.fullName} src={item.ratee.avatarUrl} size="sm" />
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">
            {item.ratee.fullName} <span className="font-normal text-muted-foreground">({item.rateeRole})</span>
          </p>
          <Button size="sm" onClick={() => setSelected(item)}>
            Rate
          </Button>
        </div>
      ))}
      {selected && (
        <RatingDialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          rideId={selected.ride.id}
          ratee={selected.ratee}
          rateeRole={selected.rateeRole}
          rideLabel={`${selected.ride.originName} → ${selected.ride.destinationName} · ${formatDateLabel(selected.ride.departAt)}`}
        />
      )}
    </div>
  );
}
