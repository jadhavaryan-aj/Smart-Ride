import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileWarning, History, Lock, RefreshCw, ScanText, ShieldX, Tag, UserCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/dialog';
import { Badge, Skeleton, UserAvatar } from '@/components/ui/primitives';
import { ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { qk } from '@/hooks/queryKeys';
import { STAGE_LABELS, stageOf } from '@/lib/applications';
import { toUserMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/time';
import type { ID } from '@/types/domain';
import { titleCase } from '@/utils/format';
import { AUDIT_BADGE, AUDIT_LABELS, STAGE_BADGE, auditCategory } from './labels';
import { RejectionDialog } from './RejectionDialog';
import { TagDialog } from './TagDialog';

/** The ID photo, fetched through a signed link that stops working after 15 minutes. */
function DocumentViewer({ userId, name }: { userId: ID; name: string }) {
  const api = useApi();
  const doc = useQuery({
    queryKey: qk.admin.applicationDocument(userId),
    queryFn: () => api.admin.getApplicationDocument(userId),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!doc.data) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [doc.data]);

  if (doc.isPending) return <Skeleton className="h-56 w-full rounded-xl" />;
  if (doc.isError) {
    return (
      <Callout tone="error">
        {toUserMessage(doc.error)}{' '}
        <button type="button" className="font-semibold underline" onClick={() => void doc.refetch()}>
          Try again
        </button>
      </Callout>
    );
  }
  if (!doc.data) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
        <FileWarning className="size-5 shrink-0 text-saffron-600" aria-hidden="true" /> No document was uploaded with this application.
      </div>
    );
  }

  const remaining = Math.max(0, Math.round((new Date(doc.data.expiresAt).getTime() - now) / 1000));
  const expired = remaining === 0;
  const clock = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;

  return (
    <div className="overflow-hidden rounded-xl border bg-muted/40">
      <div className="relative">
        <img src={doc.data.url} alt={`ID document submitted by ${name}`} className={`mx-auto max-h-72 w-full object-contain ${expired ? 'opacity-20 blur-sm' : ''}`} />
        {expired && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/70 p-4 text-center">
            <Lock className="size-5 text-ink-500" aria-hidden="true" />
            <p className="text-sm font-semibold">This secure link has expired</p>
            <Button size="sm" loading={doc.isFetching} onClick={() => void doc.refetch()}>
              <RefreshCw /> Get a fresh link
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-card px-3 py-2 text-[13px]">
        <span className="flex items-center gap-1.5 text-muted-foreground" role="timer" aria-live="off">
          <Lock className="size-3.5" aria-hidden="true" />
          {expired ? 'Link expired' : `Private link — expires in ${clock}`}
        </span>
        {!expired && (
          <a href={doc.data.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline">
            <ExternalLink className="size-3.5" aria-hidden="true" /> Open full size
          </a>
        )}
      </div>
    </div>
  );
}

function Row({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? 'font-mono font-medium' : 'font-medium'}>{children}</dd>
    </>
  );
}

export function ApplicationSheet({ userId, onClose }: { userId: ID | null; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<'reject' | 'tag' | null>(null);
  const startedFor = useRef<string | null>(null);

  const detail = useQuery({ queryKey: qk.admin.user(userId ?? ''), queryFn: () => api.admin.getUserDetail(userId!), enabled: userId !== null });
  const audit = useQuery({ queryKey: qk.admin.applicationAudit(userId ?? ''), queryFn: () => api.admin.getApplicationAudit(userId!), enabled: userId !== null });
  const verification = detail.data?.verification ?? null;
  const user = detail.data?.user;
  const stage = verification ? stageOf(verification) : null;

  const refresh = async () => {
    if (!userId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.admin.applications }),
      queryClient.invalidateQueries({ queryKey: qk.admin.user(userId) }),
      queryClient.invalidateQueries({ queryKey: qk.admin.applicationAudit(userId) }),
      queryClient.invalidateQueries({ queryKey: qk.admin.applicationStats }),
      queryClient.invalidateQueries({ queryKey: qk.admin.analytics }),
      queryClient.invalidateQueries({ queryKey: qk.admin.users }),
    ]);
  };

  const start = useMutation({ mutationFn: () => api.admin.startReview(userId!), onSuccess: refresh });
  const review = useMutation({
    mutationFn: (input: Parameters<typeof api.admin.reviewApplication>[1]) => api.admin.reviewApplication(userId!, input),
    onSuccess: async (_result, input) => {
      await refresh();
      toast.success(input.decision === 'approve' ? 'Application approved' : 'Sent back to the member', 'They’ve been notified.');
    },
  });
  const tag = useMutation({
    mutationFn: ({ tag: label, remove }: { tag: string; remove: boolean }) => api.admin.tagApplications([userId!], label, remove),
    onSuccess: async (_changed, input) => {
      await refresh();
      toast.success(input.remove ? 'Tag removed' : 'Tag added');
      setDialog(null);
    },
  });

  // Opening a submitted application starts its review once (the member is told, and the audit trail records it).
  useEffect(() => {
    if (userId && stage === 'submitted' && startedFor.current !== userId) {
      startedFor.current = userId;
      start.mutate();
    }
    // `start` is stable for our purposes; re-running on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, stage]);

  return (
    <Sheet open={userId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="sm:max-w-xl">
        <SheetTitle>Application</SheetTitle>
        <SheetDescription className="sr-only">Details, ID document, review actions and history for this application.</SheetDescription>

        {detail.isPending && (
          <div className="mt-6">
            <ListRowsSkeleton rows={4} />
          </div>
        )}
        {detail.isError && <ErrorState compact onRetry={() => void detail.refetch()} />}

        {user && verification && (
          <div className="mt-5 space-y-6">
            <div className="flex items-start gap-4">
              <UserAvatar name={user.fullName} size="lg" />
              <div className="min-w-0">
                <p className="font-display text-xl font-bold leading-tight">{verification.applicantName ?? user.fullName}</p>
                <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {stage && <Badge variant={STAGE_BADGE[stage]}>{STAGE_LABELS[stage]}</Badge>}
                  <Badge variant="neutral">{titleCase(user.role)}</Badge>
                  {verification.applicationRef && <Badge variant="outline" className="font-mono">{verification.applicationRef}</Badge>}
                </div>
              </div>
            </div>

            {(review.isError || start.isError) && <Callout tone="error">{toUserMessage(review.error ?? start.error)}</Callout>}

            <section aria-labelledby="app-document">
              <h3 id="app-document" className="mb-2 font-display text-sm font-bold">
                ID document
              </h3>
              <DocumentViewer userId={userId!} name={verification.applicantName ?? user.fullName} />
            </section>

            {verification.ocrUsed && (
              <Callout tone="info" title="Some details were read from the photo">
                <span className="inline-flex items-center gap-1.5">
                  <ScanText className="size-3.5" aria-hidden="true" /> Compare the values below with the document — text recognition can make mistakes.
                </span>
              </Callout>
            )}

            <section aria-labelledby="app-details" className="rounded-xl border p-4">
              <h3 id="app-details" className="font-display text-sm font-bold">
                Details
              </h3>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
                <Row label="Name on ID">{verification.applicantName ?? '—'}</Row>
                <Row label="Account name">{user.fullName}</Row>
                <Row label="ID reference" mono>
                  {verification.studentIdRef ?? '—'}
                </Row>
                <Row label="Date of birth">{verification.applicantDob ?? '—'}</Row>
                <Row label="Email">{user.email}</Row>
                <Row label="Phone">{user.phone ?? '—'}</Row>
                <Row label="Institution">{verification.emailDomain || '—'}</Row>
                <Row label="Submitted">{verification.submittedAt ? formatDateTime(verification.submittedAt) : '—'}</Row>
                {verification.note && <Row label="Member’s note">{verification.note}</Row>}
                {verification.rejectionReason && <Row label="Last decision">{verification.rejectionReason}</Row>}
              </dl>
            </section>

            <section aria-labelledby="app-tags" className="flex flex-wrap items-center gap-2">
              <h3 id="app-tags" className="sr-only">
                Tags
              </h3>
              {verification.tags.length === 0 && <span className="text-[13px] text-muted-foreground">No tags yet.</span>}
              {verification.tags.map((label) => (
                <Badge key={label} variant="outline">
                  <Tag /> {label}
                </Badge>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setDialog('tag')}>
                Edit tags
              </Button>
            </section>

            <div className="flex flex-wrap gap-2 border-t pt-4">
              {stage !== 'approved' && (
                <Button loading={review.isPending && review.variables?.decision === 'approve'} onClick={() => review.mutate({ decision: 'approve' })}>
                  <UserCheck /> Approve
                </Button>
              )}
              {stage !== 'action_required' && stage !== 'approved' && (
                <Button variant="destructive-outline" onClick={() => setDialog('reject')}>
                  <ShieldX /> Send back…
                </Button>
              )}
              {stage === 'approved' && <p className="text-[13px] text-muted-foreground">This member is verified. Use the Users page for account actions.</p>}
            </div>

            <section aria-labelledby="app-history">
              <h3 id="app-history" className="mb-2 flex items-center gap-2 font-display text-sm font-bold">
                <History className="size-4 text-ink-400" aria-hidden="true" /> History
              </h3>
              {audit.isPending && <ListRowsSkeleton rows={2} />}
              {audit.isError && <ErrorState compact onRetry={() => void audit.refetch()} />}
              {audit.data && audit.data.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
              {audit.data && audit.data.length > 0 && (
                <ol className="space-y-2">
                  {audit.data.map((entry) => {
                    const category = auditCategory(entry.action);
                    return (
                      <li key={entry.id} className="rounded-xl border p-3 text-[13px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-2 font-semibold">
                            <Badge variant={AUDIT_BADGE[category]}>{category}</Badge>
                            {AUDIT_LABELS[entry.action] ?? entry.action}
                          </span>
                          <time dateTime={entry.createdAt} className="text-xs text-muted-foreground">
                            {formatDateTime(entry.createdAt)}
                          </time>
                        </div>
                        <p className="mt-1 text-ink-600">
                          by {entry.actorName}
                          {entry.ipAddress && <span className="text-muted-foreground"> · IP {entry.ipAddress}</span>}
                        </p>
                        {entry.detail && <p className="mt-1 text-ink-700">{entry.detail}</p>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <RejectionDialog
              open={dialog === 'reject'}
              onOpenChange={(open) => !open && setDialog(null)}
              pending={review.isPending}
              error={review.isError ? toUserMessage(review.error) : undefined}
              onConfirm={({ reasonCode, note }) => review.mutate({ decision: 'reject', reasonCode, note: note || undefined }, { onSuccess: () => setDialog(null) })}
            />
            <TagDialog
              open={dialog === 'tag'}
              onOpenChange={(open) => !open && setDialog(null)}
              count={1}
              pending={tag.isPending}
              error={tag.isError ? toUserMessage(tag.error) : undefined}
              onConfirm={(input) => tag.mutate(input)}
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
