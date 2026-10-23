import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanText, ShieldX, Tag, UserCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Checkbox, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@/components/ui/form-controls';
import { Badge, Card } from '@/components/ui/primitives';
import { ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { ApplicationSheet } from '@/features/admin/applications/ApplicationSheet';
import { STAGE_BADGE } from '@/features/admin/applications/labels';
import { RejectionDialog } from '@/features/admin/applications/RejectionDialog';
import { TagDialog } from '@/features/admin/applications/TagDialog';
import { FilterBar, Pager } from '@/features/admin/shared';
import { qk } from '@/hooks/queryKeys';
import { useDebouncedValue, useDocumentTitle } from '@/hooks/utility';
import { MAX_BULK, STAGE_LABELS } from '@/lib/applications';
import { toUserMessage } from '@/lib/errors';
import { formatShortDate } from '@/lib/time';
import type { AdminApplicationRow, ApplicationStage, Role } from '@/types/domain';
import { titleCase } from '@/utils/format';

const PAGE_SIZE = 10;
const ALL = 'all';
const STAGES: readonly ApplicationStage[] = ['submitted', 'under_review', 'action_required', 'approved'];
const isStage = (value: string | null): value is ApplicationStage => STAGES.some((stage) => stage === value);

type BulkDialog = 'approve' | 'reject' | 'tag' | null;

export default function AdminApplicationsPage() {
  useDocumentTitle('Admin · Applications');
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [stage, setStage] = useState<string>(isStage(params.get('stage')) ? (params.get('stage') as string) : ALL);
  const [role, setRole] = useState<string>(ALL);
  const [domain, setDomain] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tag, setTag] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<BulkDialog>(null);
  const [approveNote, setApproveNote] = useState('');

  const debouncedSearch = useDebouncedValue(search, 300);
  const debouncedDomain = useDebouncedValue(domain, 300);
  const debouncedTag = useDebouncedValue(tag, 300);
  const filtersKey = { debouncedSearch, stage, role, debouncedDomain, from, to, debouncedTag };

  // A new filter is a new list: go back to page one and drop the selection (it may no longer be visible).
  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [debouncedSearch, stage, role, debouncedDomain, from, to, debouncedTag]);
  useEffect(() => {
    if (params.has('stage')) setParams({}, { replace: true });
  }, [params, setParams]);

  const query = useQuery({
    queryKey: [...qk.admin.applications, filtersKey, page],
    queryFn: () =>
      api.admin.listApplications({
        page,
        pageSize: PAGE_SIZE,
        query: debouncedSearch || undefined,
        stage: stage === ALL ? undefined : (stage as ApplicationStage),
        role: role === ALL ? undefined : (role as Role),
        domain: debouncedDomain.trim() || undefined,
        from: from || undefined,
        to: to || undefined,
        tag: debouncedTag.trim() || undefined,
      }),
    placeholderData: keepPreviousData,
  });

  const rows = query.data?.items ?? [];
  const onPage = rows.map((row) => row.userId);
  const selectedOnPage = onPage.filter((id) => selected.has(id));
  const filtersActive = stage !== ALL || role !== ALL || domain !== '' || from !== '' || to !== '' || tag !== '' || search !== '';

  const toggle = (id: string, on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const togglePage = (on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of onPage) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const afterChange = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.admin.applications }),
      queryClient.invalidateQueries({ queryKey: qk.admin.applicationStats }),
      queryClient.invalidateQueries({ queryKey: qk.admin.analytics }),
      queryClient.invalidateQueries({ queryKey: qk.admin.users }),
    ]);
  };

  const bulk = useMutation({
    mutationFn: (input: { decision: 'approve' | 'reject'; reasonCode?: Parameters<typeof api.admin.bulkReview>[1]['reasonCode']; note?: string }) =>
      api.admin.bulkReview([...selected], input),
    onSuccess: async (result, input) => {
      await afterChange();
      const verb = input.decision === 'approve' ? 'Approved' : 'Sent back';
      if (result.failed.length === 0) toast.success(`${verb} ${result.processed} application${result.processed === 1 ? '' : 's'}`, 'The members have been notified.');
      else toast.error(`${verb} ${result.processed}, ${result.failed.length} could not be processed`, result.failed[0]?.message);
      setSelected(new Set());
      setApproveNote('');
      setDialog(null);
    },
  });

  const bulkTag = useMutation({
    mutationFn: ({ tag: label, remove }: { tag: string; remove: boolean }) => api.admin.tagApplications([...selected], label, remove),
    onSuccess: async (changed, input) => {
      await afterChange();
      toast.success(input.remove ? `Removed the tag from ${changed} application${changed === 1 ? '' : 's'}` : `Tagged ${changed} application${changed === 1 ? '' : 's'}`);
      setDialog(null);
    },
  });

  const clearFilters = () => {
    setSearch('');
    setStage(ALL);
    setRole(ALL);
    setDomain('');
    setFrom('');
    setTo('');
    setTag('');
  };

  const select = (value: string, onChange: (next: string) => void, label: string, options: Array<[string, string]>) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-10 w-full sm:w-44" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}: all</SelectItem>
        {options.map(([optionValue, optionLabel]) => (
          <SelectItem key={optionValue} value={optionValue}>
            {optionLabel}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const headerChecked = onPage.length > 0 && selectedOnPage.length === onPage.length ? true : selectedOnPage.length > 0 ? ('indeterminate' as const) : false;

  return (
    <>
      <FilterBar search={search} onSearch={setSearch} placeholder="Search ID, name, e-mail or roll number">
        {select(stage, setStage, 'Status', STAGES.map((value) => [value, STAGE_LABELS[value]]))}
        {select(role, setRole, 'Applicant', [['student', 'Student'], ['faculty', 'Faculty'], ['staff', 'Staff']])}
      </FilterBar>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="filter-domain" className="mb-1 block text-xs font-medium text-ink-600">
            Institution (e-mail domain)
          </label>
          <Input id="filter-domain" list="domain-options" value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="e.g. vnrvjiet.in" autoComplete="off" />
          <datalist id="domain-options">
            {campusConfig.allowedEmailDomains.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="filter-from" className="mb-1 block text-xs font-medium text-ink-600">
            Submitted from
          </label>
          <Input id="filter-from" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div>
          <label htmlFor="filter-to" className="mb-1 block text-xs font-medium text-ink-600">
            Submitted until
          </label>
          <Input id="filter-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </div>
        <div>
          <label htmlFor="filter-tag" className="mb-1 block text-xs font-medium text-ink-600">
            Tag
          </label>
          <div className="flex gap-2">
            <Input id="filter-tag" value={tag} onChange={(event) => setTag(event.target.value)} placeholder="e.g. hostel" autoComplete="off" />
            {filtersActive && (
              <Button type="button" variant="ghost" onClick={clearFilters} aria-label="Clear all filters">
                <X /> Clear
              </Button>
            )}
          </div>
        </div>
      </div>

      <Card className="overflow-hidden">
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-brand-50/70 px-4 py-3" role="region" aria-label="Bulk actions">
            <p className="text-sm font-semibold text-brand-900" aria-live="polite">
              {selected.size} selected
              {selected.size > MAX_BULK && <span className="ml-2 font-normal text-red-700">— up to {MAX_BULK} at a time</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={selected.size > MAX_BULK} onClick={() => setDialog('approve')}>
                <UserCheck /> Bulk approve
              </Button>
              <Button size="sm" variant="destructive-outline" disabled={selected.size > MAX_BULK} onClick={() => setDialog('reject')}>
                <ShieldX /> Bulk reject…
              </Button>
              <Button size="sm" variant="outline" className="bg-card" disabled={selected.size > MAX_BULK} onClick={() => setDialog('tag')}>
                <Tag /> Assign tag
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear selection
              </Button>
            </div>
          </div>
        )}

        {query.isPending && <ListRowsSkeleton rows={6} />}
        {query.isError && <ErrorState onRetry={() => void query.refetch()} />}
        {query.data && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <caption className="sr-only">ID-review applications. Select rows to approve, send back or tag several at once.</caption>
                <thead className="border-b bg-muted/50 text-xs font-semibold uppercase tracking-wide text-ink-500">
                  <tr>
                    <th scope="col" className="w-10 px-4 py-3">
                      <Checkbox checked={headerChecked} onCheckedChange={(checked) => togglePage(checked === true)} aria-label="Select all applications on this page" disabled={rows.length === 0} />
                    </th>
                    <th scope="col" className="px-2 py-3">Applicant</th>
                    <th scope="col" className="px-4 py-3">Applicant type</th>
                    <th scope="col" className="px-4 py-3">Institution</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Submitted</th>
                    <th scope="col" className="px-4 py-3">Tags</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                        {filtersActive ? 'No applications match these filters.' : 'No applications yet. They appear here when members apply with their ID.'}
                      </td>
                    </tr>
                  )}
                  {rows.map((row: AdminApplicationRow) => {
                    const isSelected = selected.has(row.userId);
                    return (
                      <tr key={row.userId} data-state={isSelected ? 'selected' : undefined} className="transition-colors hover:bg-muted/40 data-[state=selected]:bg-brand-50/60">
                        <td className="w-10 px-4 py-3">
                          <Checkbox checked={isSelected} onCheckedChange={(checked) => toggle(row.userId, checked === true)} aria-label={`Select application ${row.applicationRef} from ${row.fullName}`} />
                        </td>
                        <td className="px-2 py-3">
                          <button type="button" onClick={() => setOpen(row.userId)} className="block text-left focus-visible:underline focus-visible:outline-none">
                            <span className="block font-semibold">{row.fullName}</span>
                            <span className="block text-xs text-muted-foreground">
                              <span className="font-mono">{row.applicationRef}</span> · {row.email}
                            </span>
                          </button>
                        </td>
                        <td className="px-4 py-3">{titleCase(row.role)}</td>
                        <td className="px-4 py-3 text-muted-foreground">{row.emailDomain || '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={STAGE_BADGE[row.stage]}>{STAGE_LABELS[row.stage]}</Badge>
                            {row.ocrUsed && (
                              <span title="Details were read from the photo" className="inline-flex text-ink-400">
                                <ScanText className="size-4" aria-hidden="true" />
                                <span className="sr-only">Details were read from the photo</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{row.submittedAt ? formatShortDate(row.submittedAt) : '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {row.tags.length === 0 ? <span className="text-muted-foreground">—</span> : row.tags.map((label) => <Badge key={label} variant="outline">{label}</Badge>)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={page} pageSize={PAGE_SIZE} total={query.data.total} onPage={setPage} />
          </>
        )}
      </Card>

      <ApplicationSheet userId={open} onClose={() => setOpen(null)} />

      <Dialog open={dialog === 'approve'} onOpenChange={(next) => !next && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Approve {selected.size} application{selected.size === 1 ? '' : 's'}?
            </DialogTitle>
            <DialogDescription>The members become verified campus members and are notified. You can’t undo this in bulk, so check the selection first.</DialogDescription>
          </DialogHeader>
          {bulk.isError && <Callout tone="error">{toUserMessage(bulk.error)}</Callout>}
          <label htmlFor="bulk-approve-note" className="mb-1.5 block text-[13px] font-medium">
            Note for the audit log <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <Textarea id="bulk-approve-note" rows={2} maxLength={300} value={approveNote} onChange={(event) => setApproveNote(event.target.value)} placeholder="e.g. Checked against the register" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button loading={bulk.isPending} onClick={() => bulk.mutate({ decision: 'approve', note: approveNote.trim() || undefined })}>
              Approve {selected.size}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RejectionDialog
        open={dialog === 'reject'}
        onOpenChange={(next) => !next && setDialog(null)}
        count={selected.size}
        pending={bulk.isPending}
        error={bulk.isError ? toUserMessage(bulk.error) : undefined}
        onConfirm={({ reasonCode, note }) => bulk.mutate({ decision: 'reject', reasonCode, note: note || undefined })}
      />
      <TagDialog
        open={dialog === 'tag'}
        onOpenChange={(next) => !next && setDialog(null)}
        count={selected.size}
        pending={bulkTag.isPending}
        error={bulkTag.isError ? toUserMessage(bulkTag.error) : undefined}
        onConfirm={(input) => bulkTag.mutate(input)}
      />
    </>
  );
}
