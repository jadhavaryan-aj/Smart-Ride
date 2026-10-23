import { useEffect, useState } from 'react';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@/components/ui/form-controls';
import { REJECTION_CODES, REJECTION_REASONS, rejectionMessage } from '@/lib/applications';
import type { RejectionCode } from '@/types/domain';

interface RejectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** How many applications this decision applies to (1 for a single review). */
  count?: number;
  pending: boolean;
  error?: string;
  onConfirm: (input: { reasonCode: RejectionCode; note: string }) => void;
}

/**
 * The standard way to send an application back: pick a preset reason, optionally add a note. The member is
 * notified (in the app, by e-mail and by SMS) with a secure link to upload a new document — no form to refill.
 */
export function RejectionDialog({ open, onOpenChange, count = 1, pending, error, onConfirm }: RejectionDialogProps) {
  const [code, setCode] = useState<RejectionCode>('document_unreadable');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open) {
      setCode('document_unreadable');
      setNote('');
    }
  }, [open]);

  const needsNote = code === 'other';
  const preview = rejectionMessage(code, note);
  const plural = count === 1 ? 'application' : `${count} applications`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send {count === 1 ? 'this' : 'these'} {plural} back</DialogTitle>
          <DialogDescription>
            The member is told what to fix and gets a secure link to upload a new document. They don’t need to fill in the form again.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Callout tone="error" className="mb-3">
            {error}
          </Callout>
        )}

        <div className="space-y-4">
          <div>
            <label htmlFor="rejection-reason" className="mb-1.5 block text-[13px] font-medium">
              Reason
            </label>
            <Select value={code} onValueChange={(value) => setCode(value as RejectionCode)}>
              <SelectTrigger id="rejection-reason" aria-label="Reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REJECTION_CODES.map((reason) => (
                  <SelectItem key={reason} value={reason}>
                    {REJECTION_REASONS[reason].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label htmlFor="rejection-note" className="mb-1.5 block text-[13px] font-medium">
              Note for the member {!needsNote && <span className="font-normal text-ink-400">(optional)</span>}
            </label>
            <Textarea id="rejection-note" rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} aria-describedby="rejection-preview" />
          </div>

          <div id="rejection-preview" aria-live="polite" className="rounded-lg bg-muted/70 p-3 text-[13px]">
            <p className="font-semibold text-ink-700">The member will read:</p>
            <p className="mt-1 text-ink-600">{preview || '—'}</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" loading={pending} disabled={needsNote && note.trim().length < 3} onClick={() => onConfirm({ reasonCode: code, note: note.trim() })}>
            Send back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
