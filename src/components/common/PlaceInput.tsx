import { useQuery } from '@tanstack/react-query';
import { Bookmark, Crosshair, Loader2, MapPin, MapPinned, Search, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useApi } from '@/app/providers';
import { MapView } from '@/components/maps/MapCard';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-controls';
import { useToast } from '@/components/ui/toast';
import { KNOWN_PLACES, describeNearby } from '@/config/places';
import { qk } from '@/hooks/queryKeys';
import { useDebouncedValue } from '@/hooks/utility';
import { getMapServices } from '@/lib/maps';
import { sanitizeLine } from '@/lib/sanitize';
import type { LatLng, PlaceRef } from '@/types/domain';
import { cn } from '@/utils/cn';

interface Option {
  key: string;
  place: PlaceRef;
  group: 'saved' | 'suggestion' | 'action';
  label: string;
  hint?: string;
  action?: 'locate' | 'map';
}

interface PlaceInputProps {
  id: string;
  value: PlaceRef | null;
  onChange: (place: PlaceRef | null) => void;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  /** Show saved places and "use my location" / "pick on map". */
  rich?: boolean;
  tone?: 'origin' | 'destination';
  /** Points kept in view by the map picker. */
  mapFocus?: LatLng;
  disabled?: boolean;
}

/**
 * Accessible combobox for choosing a place. Suggestions come from the active map provider
 * (offline gazetteer by default), debounced; saved places and device location are one tap away.
 */
export function PlaceInput({ id, value, onChange, placeholder, invalid, describedBy, rich = true, tone = 'origin', disabled }: PlaceInputProps) {
  const api = useApi();
  const toast = useToast();
  const listId = useId();
  const [text, setText] = useState(value?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [locating, setLocating] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const debounced = useDebouncedValue(text.trim(), 250);

  // Keep the text in step when the parent changes the value (swap button, saved search, …).
  useEffect(() => {
    setText(value?.name ?? '');
  }, [value?.name, value?.lat, value?.lng]);

  const saved = useQuery({ queryKey: qk.savedPlaces, queryFn: () => api.safety.listSavedPlaces(), enabled: rich, staleTime: 60_000 });
  const suggestions = useQuery({
    queryKey: ['place-suggestions', debounced],
    queryFn: ({ signal }) => getMapServices().geocoder.search(debounced, { limit: 6, signal }),
    enabled: open && debounced.length >= 2,
    staleTime: 5 * 60_000,
  });

  const options = useMemo<Option[]>(() => {
    const query = text.trim().toLowerCase();
    const list: Option[] = [];
    if (rich) {
      for (const item of saved.data ?? []) {
        if (!query || item.label.toLowerCase().includes(query) || item.place.name.toLowerCase().includes(query)) {
          list.push({ key: `saved-${item.id}`, place: item.place, group: 'saved', label: item.label, hint: item.place.name });
        }
      }
    }
    if (query.length >= 2) {
      for (const place of suggestions.data ?? []) {
        if (!list.some((o) => o.place.name === place.name)) {
          list.push({ key: `s-${place.name}-${place.lat}`, place, group: 'suggestion', label: place.name });
        }
      }
    } else {
      // Nothing typed yet: offer the corridor's best-known places.
      for (const place of KNOWN_PLACES.filter((p) => p.kind !== 'area').slice(0, 5)) {
        if (!list.some((o) => o.place.name === place.name)) {
          list.push({ key: `k-${place.id}`, place: { id: place.id, name: place.name, lat: place.lat, lng: place.lng }, group: 'suggestion', label: place.name });
        }
      }
    }
    if (rich) {
      list.push({ key: 'locate', group: 'action', action: 'locate', place: { name: '', lat: 0, lng: 0 }, label: 'Use my current location' });
      list.push({ key: 'map', group: 'action', action: 'map', place: { name: '', lat: 0, lng: 0 }, label: 'Choose on the map' });
    }
    return list;
  }, [text, rich, saved.data, suggestions.data]);

  useEffect(() => setActive(0), [options.length, text]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const choose = (place: PlaceRef) => {
    onChange({ ...place, name: sanitizeLine(place.name) });
    setText(place.name);
    setOpen(false);
  };

  const locate = () => {
    if (!('geolocation' in navigator)) {
      toast.error('Location isn’t available', 'Choose a place from the list or the map instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        const place = await getMapServices().geocoder.reverse(point).catch(() => ({ name: describeNearby(point), ...point }));
        choose(place);
        setLocating(false);
      },
      () => {
        setLocating(false);
        toast.error('Couldn’t get your location', 'Allow location access, or pick a place from the list or the map.');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  };

  const run = (option: Option) => {
    if (option.action === 'locate') locate();
    else if (option.action === 'map') {
      setOpen(false);
      setMapOpen(true);
    } else choose(option.place);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter' && open && options[active]) {
      event.preventDefault();
      run(options[active]!);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  const groups: Array<{ id: Option['group']; title: string }> = [
    { id: 'saved', title: 'Saved places' },
    { id: 'suggestion', title: text.trim().length >= 2 ? 'Places' : 'Popular on the corridor' },
    { id: 'action', title: '' },
  ];

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute left-3 top-1/2 size-3 -translate-y-1/2 rounded-full border-[3px]',
            tone === 'origin' ? 'border-brand-700 bg-card' : 'border-saffron-400 bg-ink-900',
          )}
        />
        <Input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          autoComplete="off"
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            if (value) onChange(null);
          }}
          onKeyDown={onKeyDown}
          className="pl-9 pr-9"
        />
        {text && !disabled && (
          <button
            type="button"
            aria-label="Clear place"
            onClick={() => {
              setText('');
              onChange(null);
              setOpen(true);
              document.getElementById(id)?.focus();
            }}
            className="absolute right-1.5 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 hover:bg-muted hover:text-ink-700"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-80 overflow-y-auto rounded-xl border bg-popover p-1.5 shadow-raised">
          <ul id={listId} role="listbox" aria-label="Place suggestions">
            {groups.map((group) => {
              const items = options.map((option, index) => ({ option, index })).filter(({ option }) => option.group === group.id);
              if (items.length === 0) return null;
              return (
                <li key={group.id} role="presentation" className={cn(group.id === 'action' && 'mt-1 border-t pt-1')}>
                  {group.title && <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400">{group.title}</p>}
                  <ul role="presentation">
                    {items.map(({ option, index }) => (
                      <li
                        key={option.key}
                        id={`${listId}-${index}`}
                        role="option"
                        aria-selected={index === active}
                        onPointerEnter={() => setActive(index)}
                        onPointerDown={(event) => {
                          event.preventDefault();
                          run(option);
                        }}
                        className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm', index === active && 'bg-muted')}
                      >
                        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-brand-800">
                          {option.action === 'locate' ? (
                            locating ? <Loader2 className="size-4 animate-spin" /> : <Crosshair className="size-4" />
                          ) : option.action === 'map' ? (
                            <MapPinned className="size-4" />
                          ) : option.group === 'saved' ? (
                            <Bookmark className="size-4" />
                          ) : text.trim().length >= 2 ? (
                            <Search className="size-4" />
                          ) : (
                            <MapPin className="size-4" />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{option.label}</span>
                          {option.hint && <span className="block truncate text-xs text-muted-foreground">{option.hint}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
          {suggestions.isFetching && <p className="px-2.5 py-1.5 text-xs text-muted-foreground">Searching…</p>}
          {!suggestions.isFetching && text.trim().length >= 2 && (suggestions.data?.length ?? 0) === 0 && (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">No matches yet. Try a nearby landmark, or choose on the map.</p>
          )}
        </div>
      )}

      <MapPickerDialog open={mapOpen} onOpenChange={setMapOpen} onPick={choose} title={tone === 'origin' ? 'Choose your pickup point' : 'Choose your destination'} />
    </div>
  );
}

function MapPickerDialog({ open, onOpenChange, onPick, title }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (place: PlaceRef) => void; title: string }) {
  const [pin, setPin] = useState<PlaceRef | null>(null);
  const focus = useMemo(() => KNOWN_PLACES.map((p) => ({ lat: p.lat, lng: p.lng })), []);

  const drop = async (point: LatLng) => {
    const place = await getMapServices().geocoder.reverse(point).catch(() => ({ name: describeNearby(point), ...point }));
    setPin({ name: place.name, lat: point.lat, lng: point.lng });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setPin(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Tap the map to drop a pin. You can fine-tune the name afterwards.</DialogDescription>
        </DialogHeader>
        <div className="aspect-[16/10] overflow-hidden rounded-xl border">
          <MapView
            markers={pin ? [{ id: 'pin', position: pin, kind: 'pickup', label: pin.name }] : []}
            fitPoints={focus}
            onPick={(point) => void drop(point)}
            ariaLabel="Map. Tap to drop a pin."
            padding={40}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!pin}
            onClick={() => {
              if (pin) onPick(pin);
              setPin(null);
              onOpenChange(false);
            }}
          >
            Use this location
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
