import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { useApi } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@/components/ui/form-controls';
import { useToast } from '@/components/ui/toast';
import { toUserMessage } from '@/lib/errors';
import { reportSchema, type ReportValues } from '@/lib/validation';
import type { ID, ReportCategory } from '@/types/domain';

export const REPORT_CATEGORIES: Record<ReportCategory, string> = {
  safety: 'Safety concern',
  harassment: 'Harassment or inappropriate behaviour',
  reckless_driving: 'Reckless or unsafe driving',
  no_show: 'No-show or last-minute cancellation',
  fake_profile: 'Fake or misleading profile',
  other: 'Something else',
};

interface ReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rideId?: ID;
  target?: { id: ID; name: string };
  /** What is being reported, for the dialog title. */
  subject: string;
}

/** Report a user or a ride. Administrators review every report; the reporter is notified of the outcome. */
export function ReportDialog({ open, onOpenChange, rideId, target, subject }: ReportDialogProps) {
  const api = useApi();
  const toast = useToast();
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ReportValues>({ resolver: zodResolver(reportSchema), defaultValues: { category: 'safety', details: '' } });

  const submit = useMutation({
    mutationFn: (values: ReportValues) => api.reports.create({ ...values, rideId, targetUserId: target?.id }),
    onSuccess: () => {
      toast.success('Report sent', 'A campus administrator will review it. You’ll be notified of the outcome.');
      reset();
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report {subject}</DialogTitle>
          <DialogDescription>
            Reports are confidential and reviewed by campus administrators. If someone is in immediate danger, call 112 first.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((values) => submit.mutate(values))} noValidate className="space-y-4">
          {submit.isError && <Callout tone="error">{toUserMessage(submit.error)}</Callout>}
          <FormField label="What happened?" htmlFor="report-category" error={errors.category?.message}>
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="report-category" aria-label="Report category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(REPORT_CATEGORIES) as ReportCategory[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {REPORT_CATEGORIES[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          <FormField label="Details" htmlFor="report-details" error={errors.details?.message} hint="Stick to what you saw or experienced. Avoid sharing phone numbers or personal data.">
            <Textarea id="report-details" rows={5} maxLength={1000} aria-invalid={!!errors.details} placeholder="e.g. The driver was using their phone while driving near Miyapur Metro." {...register('details')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={submit.isPending}>
              Submit report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
