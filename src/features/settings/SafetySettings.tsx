import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Phone, Plus, Siren, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useApi } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { PlaceInput } from '@/components/common/PlaceInput';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives';
import { Skeleton } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { qk } from '@/hooks/queryKeys';
import { ApiError, toUserMessage } from '@/lib/errors';
import { maskPhone } from '@/lib/sanitize';
import { emergencyContactSchema, type EmergencyContactValues } from '@/lib/validation';
import type { PlaceRef } from '@/types/domain';

const MAX_CONTACTS = 3;
const MAX_PLACES = 10;

export function EmergencyContactsSection() {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const contacts = useQuery({ queryKey: qk.emergencyContacts, queryFn: () => api.safety.listEmergencyContacts() });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<EmergencyContactValues>({ resolver: zodResolver(emergencyContactSchema), defaultValues: { name: '', phone: '', relationship: '' } });

  const refresh = () => queryClient.invalidateQueries({ queryKey: qk.emergencyContacts });
  const save = useMutation({
    mutationFn: (values: EmergencyContactValues) => api.safety.saveEmergencyContact(values),
    onSuccess: async () => {
      await refresh();
      reset();
      setAdding(false);
      toast.success('Emergency contact saved');
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fieldErrors) {
        for (const [field, message] of Object.entries(error.fieldErrors)) if (field in emergencyContactSchema.shape) setError(field as keyof EmergencyContactValues, { message });
      }
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.safety.deleteEmergencyContact(id),
    onSuccess: refresh,
    onError: (error) => toast.error('Couldn’t remove contact', toUserMessage(error)),
  });

  const list = contacts.data ?? [];
  return (
    <Card id="emergency" className="scroll-mt-24">
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2">
          <Siren className="size-4 text-destructive" aria-hidden="true" /> Emergency contact
        </CardTitle>
        <CardDescription>Used by the Emergency and Share Ride Status buttons during a ride. Only you can see your contacts.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {contacts.isPending && <Skeleton className="h-16" />}
        {contacts.isError && <Callout tone="error">Something went wrong. Try again.</Callout>}
        {contacts.data && list.length === 0 && !adding && (
          <Callout tone="warning" title="No emergency contact yet">
            Add someone you trust so the Emergency button can call or text them in one tap.
          </Callout>
        )}
        <ul className="space-y-2">
          {list.map((contact) => (
            <li key={contact.id} className="flex items-center gap-3 rounded-xl border p-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                <Phone className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  {contact.name} {contact.isPrimary && <Badge variant="brand">Primary</Badge>}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {contact.relationship} · {maskPhone(contact.phone)}
                </p>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Remove ${contact.name}`} loading={remove.isPending && remove.variables === contact.id} onClick={() => remove.mutate(contact.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>

        {adding ? (
          <form onSubmit={handleSubmit((values) => save.mutate(values))} noValidate className="space-y-4 rounded-xl border bg-muted/40 p-4">
            {save.isError && !(save.error instanceof ApiError && save.error.fieldErrors) && <Callout tone="error">{toUserMessage(save.error)}</Callout>}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Name" htmlFor="ec-name" error={errors.name?.message}>
                <Input id="ec-name" autoComplete="off" aria-invalid={!!errors.name} {...register('name')} />
              </FormField>
              <FormField label="Relationship" htmlFor="ec-rel" error={errors.relationship?.message}>
                <Input id="ec-rel" placeholder="Parent, sibling, friend…" aria-invalid={!!errors.relationship} {...register('relationship')} />
              </FormField>
            </div>
            <FormField label="Mobile number" htmlFor="ec-phone" error={errors.phone?.message}>
              <Input id="ec-phone" type="tel" inputMode="tel" placeholder="98765 43210" aria-invalid={!!errors.phone} {...register('phone')} />
            </FormField>
            <div className="flex gap-2">
              <Button type="submit" loading={save.isPending}>
                Save contact
              </Button>
              <Button type="button" variant="ghost" onClick={() => { reset(); setAdding(false); }}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          list.length < MAX_CONTACTS && (
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Add emergency contact
            </Button>
          )
        )}
        <p className="text-xs text-muted-foreground">SmartRide never contacts emergency services on your behalf. In an emergency call 112.</p>
      </CardContent>
    </Card>
  );
}

export function SavedPlacesSection() {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('Home');
  const [place, setPlace] = useState<PlaceRef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const places = useQuery({ queryKey: qk.savedPlaces, queryFn: () => api.safety.listSavedPlaces() });

  const refresh = () => queryClient.invalidateQueries({ queryKey: qk.savedPlaces });
  const save = useMutation({
    mutationFn: () => api.safety.saveSavedPlace({ label: label.trim(), place: place! }),
    onSuccess: async () => {
      await refresh();
      setPlace(null);
      setLabel('');
      setError(null);
      toast.success('Place saved', 'It will appear when you search for rides.');
    },
    onError: (e) => setError(toUserMessage(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api.safety.deleteSavedPlace(id), onSuccess: refresh, onError: (e) => toast.error('Couldn’t remove place', toUserMessage(e)) });

  const list = places.data ?? [];
  return (
    <Card id="places" className="scroll-mt-24">
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2">
          <Bookmark className="size-4 text-brand-700" aria-hidden="true" /> Saved places
        </CardTitle>
        <CardDescription>Shortcuts for the pickup box. Label one “Home” and your commute suggestions appear on the dashboard.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {places.isPending && <Skeleton className="h-16" />}
        <ul className="space-y-2">
          {list.map((item) => (
            <li key={item.id} className="flex items-center gap-3 rounded-xl border p-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-brand-800">
                <Bookmark className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{item.label}</p>
                <p className="truncate text-[13px] text-muted-foreground">{item.place.name}</p>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Remove ${item.label}`} loading={remove.isPending && remove.variables === item.id} onClick={() => remove.mutate(item.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        {list.length < MAX_PLACES && (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!label.trim()) return setError('Give this place a name, like Home or Hostel.');
              if (!place) return setError('Choose a place first.');
              save.mutate();
            }}
            className="space-y-3 rounded-xl border bg-muted/40 p-4"
          >
            {error && <Callout tone="error">{error}</Callout>}
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <FormField label="Label" htmlFor="sp-label">
                <Input id="sp-label" value={label} maxLength={30} onChange={(event) => setLabel(event.target.value)} placeholder="Home" />
              </FormField>
              <FormField label="Place" htmlFor="sp-place">
                <PlaceInput id="sp-place" rich={false} value={place} onChange={setPlace} placeholder="Search a place" />
              </FormField>
            </div>
            <Button type="submit" variant="outline" loading={save.isPending}>
              <Plus /> Save place
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
