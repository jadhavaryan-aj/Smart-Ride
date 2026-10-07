import { useQuery } from '@tanstack/react-query';
import { Copy, Flag, MessageSquareShare, Phone, Share2, Siren, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { NATIONAL_EMERGENCY_NUMBER, WOMEN_HELPLINE_NUMBER, campusConfig } from '@/config/campus';
import { shareText } from '@/features/rides/shareRide';
import { ReportDialog } from '@/features/safety/ReportDialog';
import { qk } from '@/hooks/queryKeys';
import { formatTime } from '@/lib/time';
import type { LiveLocation, RideListing } from '@/types/domain';

interface SafetyBarProps {
  ride: RideListing;
  live: LiveLocation | null | undefined;
  isDriver: boolean;
}

function statusMessage(ride: RideListing, live: LiveLocation | null | undefined, isDriver: boolean): string {
  const eta = live ? `ETA ${formatTime(new Date(Date.now() + live.etaMin * 60_000))}` : `arrives ~${formatTime(ride.arriveAt)}`;
  const who = isDriver ? 'I’m driving' : `I’m riding with ${ride.driver.fullName}`;
  return `${who} on SmartRide: ${ride.origin.name} → ${ride.destination.name} in ${ride.vehicleLabel}. ${eta}.${
    live ? ` Last location: https://maps.google.com/?q=${live.lat.toFixed(5)},${live.lng.toFixed(5)}` : ''
  }`;
}

/**
 * Share Ride Status, Emergency, Report Issue. The emergency flow is honest: it offers one-tap calls and a
 * message to your contact, and says plainly that SmartRide cannot contact emergency services for you.
 */
export function SafetyBar({ ride, live, isDriver }: SafetyBarProps) {
  const api = useApi();
  const toast = useToast();
  const [shareOpen, setShareOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const contacts = useQuery({ queryKey: qk.emergencyContacts, queryFn: () => api.safety.listEmergencyContacts(), staleTime: 60_000 });
  const primary = contacts.data?.[0];
  const message = statusMessage(ride, live, isDriver);

  const doShare = async () => {
    const result = await shareText({ title: 'My SmartRide status', text: message });
    if (result === 'copied') toast.success('Ride status copied', 'Paste it into a message to someone you trust.');
    else if (result === 'failed') toast.error('Couldn’t share', 'Select the text in the dialog and copy it manually.');
  };

  return (
    <section aria-label="Safety tools" className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="outline" onClick={() => setShareOpen(true)}>
          <Share2 /> Share status
        </Button>
        <Button variant="outline" onClick={() => setReportOpen(true)}>
          <Flag /> Report issue
        </Button>
      </div>
      <Button variant="destructive" size="lg" className="w-full shadow-raised ring-4 ring-destructive/15" onClick={() => setEmergencyOpen(true)}>
        <Siren /> Emergency
      </Button>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share ride status</DialogTitle>
            <DialogDescription>Send your route, vehicle and ETA to someone you trust. Nothing is posted publicly.</DialogDescription>
          </DialogHeader>
          <p className="rounded-xl bg-muted/70 p-3.5 text-sm leading-relaxed" data-testid="share-text">{message}</p>
          <div className="mt-4 grid gap-2">
            <Button onClick={() => void doShare()}>
              <Share2 /> Share…
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message);
                  toast.success('Copied to clipboard');
                } catch {
                  toast.error('Couldn’t copy', 'Select the text above and copy it manually.');
                }
              }}
            >
              <Copy /> Copy message
            </Button>
            {primary ? (
              <Button asChild variant="outline">
                <a href={`sms:${primary.phone}?&body=${encodeURIComponent(message)}`}>
                  <MessageSquareShare /> Text {primary.name}
                </a>
              </Button>
            ) : (
              <Button asChild variant="ghost">
                <Link to="/settings#emergency">
                  <UserPlus /> Add an emergency contact to text them in one tap
                </Link>
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={emergencyOpen} onOpenChange={setEmergencyOpen}>
        <DialogContent className="border-destructive/30">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Siren className="size-5" aria-hidden="true" /> Emergency help
            </DialogTitle>
            <DialogDescription>
              <strong className="text-foreground">SmartRide cannot contact emergency services for you.</strong> If you are in danger, call now using the buttons below, then tell someone you trust.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2.5">
            <Button asChild variant="destructive" size="lg">
              <a href={`tel:${NATIONAL_EMERGENCY_NUMBER}`}>
                <Phone /> Call {NATIONAL_EMERGENCY_NUMBER} — national emergency number
              </a>
            </Button>
            <Button asChild variant="destructive-outline">
              <a href={`tel:${WOMEN_HELPLINE_NUMBER}`}>
                <Phone /> Women’s helpline {WOMEN_HELPLINE_NUMBER}
              </a>
            </Button>
            {campusConfig.campusSafetyContacts.map((contact) => (
              <Button key={contact.phone} asChild variant="outline">
                <a href={`tel:${contact.phone}`}>
                  <Phone /> {contact.label}
                </a>
              </Button>
            ))}
            {primary ? (
              <>
                <Button asChild variant="outline">
                  <a href={`tel:${primary.phone}`}>
                    <Phone /> Call {primary.name} ({primary.relationship})
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href={`sms:${primary.phone}?&body=${encodeURIComponent(`I need help. ${message}`)}`}>
                    <MessageSquareShare /> Text {primary.name} my live status
                  </a>
                </Button>
              </>
            ) : (
              <Button asChild variant="outline">
                <Link to="/settings#emergency">
                  <UserPlus /> Set up an emergency contact
                </Link>
              </Button>
            )}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Calls and texts open your phone’s own dialer or messaging app.</p>
        </DialogContent>
      </Dialog>

      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} rideId={ride.id} target={isDriver ? undefined : { id: ride.driverId, name: ride.driver.fullName }} subject="an issue on this ride" />
    </section>
  );
}
