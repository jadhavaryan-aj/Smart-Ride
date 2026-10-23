import { useEffect, useState } from 'react';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-controls';
import { normaliseTag } from '@/lib/applications';
import { SUGGESTED_TAGS } from './labels';

interface TagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  count: number;
  pending: boolean;
  error?: string;
  onConfirm: (input: { tag: string; remove: boolean }) => void;
}

/** Add (or remove) a short label on the selected applications, for example "hostel" or "priority". */
export function TagDialog({ open, onOpenChange, count, pending, error, onConfirm }: TagDialogProps) {
  const [tag, setTag] = useState('');
  const [remove, setRemove] = useState(false);

  useEffect(() => {
    if (open) {
      setTag('');
      setRemove(false);
    }
  }, [open]);

  const normalised = normaliseTag(tag);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{remove ? 'Remove a tag' : 'Assign a tag'}</DialogTitle>
          <DialogDescription>
            {count === 1 ? 'Applies to 1 application.' : `Applies to ${count} applications.`} Tags help you group and filter the queue. Each application can have up to five.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Callout tone="error" className="mb-3">
            {error}
          </Callout>
        )}
        <label htmlFor="tag-input" className="mb-1.5 block text-[13px] font-medium">
          Tag
        </label>
        <Input id="tag-input" value={tag} maxLength={24} placeholder="e.g. hostel" onChange={(event) => setTag(event.target.value)} aria-describedby="tag-help" autoComplete="off" />
        <p id="tag-help" className="mt-1.5 text-[13px] text-muted-foreground">
          2–24 characters: letters, numbers, spaces, - and _. Saved in lower case.
        </p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Suggested tags">
          {SUGGESTED_TAGS.map((suggestion) => (
            <Button key={suggestion} type="button" size="sm" variant="outline" onClick={() => setTag(suggestion)}>
              {suggestion}
            </Button>
          ))}
        </div>
        <label className="mt-4 flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={remove} onChange={(event) => setRemove(event.target.checked)} className="size-4 rounded border-input" />
          Remove this tag instead of adding it
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!normalised} onClick={() => normalised && onConfirm({ tag: normalised, remove })}>
            {remove ? 'Remove tag' : 'Assign tag'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
