import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { qk } from '@/hooks/queryKeys';
import { toUserMessage } from '@/lib/errors';
import type { CampusVerification } from '@/types/domain';
import { ApplicationWizard } from './ApplicationWizard';
import { DocumentPicker } from './DocumentPicker';
import { StageTimeline } from './StageTimeline';

/**
 * "Action required": the reviewer asked for a better document. The member replaces just the photo —
 * their details stay as submitted — or, if the details themselves were wrong, fills the form in again.
 */
export function ReuploadPanel({ verification }: { verification: CampusVerification }) {
  const { t } = useTranslation();
  const api = useApi();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [photo, setPhoto] = useState<File | null>(null);
  const [editDetails, setEditDetails] = useState(false);

  const reupload = useMutation({
    mutationFn: () => {
      if (!photo) throw new Error(t('verification.photoRequired'));
      return api.verification.reuploadDocument(photo);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.verification });
      toast.success(t('verification.reuploadedTitle'), t('verification.reuploadedBody'));
    },
  });

  if (editDetails) return <ApplicationWizard verification={verification} />;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-saffron-50 text-saffron-600">
          <ShieldAlert className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight">{t('verification.actionRequiredTitle')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('verification.actionRequiredBody')}</p>
        </div>
      </div>

      {verification.rejectionReason && (
        <Callout tone="warning" title={t('verification.reviewerReason')}>
          {verification.rejectionReason}
        </Callout>
      )}

      {verification.applicationRef && (
        <p className="text-[13px] text-muted-foreground">
          {t('verification.applicationId')}: <span className="font-mono font-semibold text-ink-800">{verification.applicationRef}</span>
        </p>
      )}

      <StageTimeline
        stage="action_required"
        submittedAt={verification.submittedAt}
        reviewStartedAt={verification.reviewStartedAt}
        reviewedAt={verification.reviewedAt}
        rejectionReason={null}
      />

      {reupload.isError && <Callout tone="error">{toUserMessage(reupload.error)}</Callout>}

      <section aria-labelledby="reupload-heading" className="space-y-3">
        <h3 id="reupload-heading" className="font-display text-base font-bold">
          {t('verification.newDocument')}
        </h3>
        <DocumentPicker file={photo} onReady={setPhoto} onClear={() => setPhoto(null)} disabled={reupload.isPending} />
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button type="button" loading={reupload.isPending} disabled={!photo} onClick={() => reupload.mutate()}>
          <Upload /> {t('verification.uploadNew')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditDetails(true)}>
          {t('verification.changeDetails')}
        </Button>
      </div>
    </div>
  );
}
