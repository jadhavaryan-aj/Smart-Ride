import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BadgeCheck, CheckCircle2, Clock, Flag, Lock, MapPinned, Phone, Share2, ShieldAlert, ShieldCheck, Siren, UserPlus, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApi, useAuth } from '@/app/providers';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/primitives';
import { NATIONAL_EMERGENCY_NUMBER, WOMEN_HELPLINE_NUMBER, campusConfig } from '@/config/campus';
import { Reveal, Section, SectionIntro } from '@/features/landing/shared';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';

const CHECKLISTS = [
  {
    title: 'Before you ride',
    items: ['Check the driver’s verified badge, rating and vehicle description.', 'Confirm the pickup point in the ride chat — pick somewhere visible and public.', 'Set an emergency contact in Settings.', 'Let a friend know when and where you are travelling.'],
  },
  {
    title: 'During the ride',
    items: ['Check the vehicle and the driver’s name match before you get in.', 'Share ride status so someone can follow your trip.', 'Wear a seatbelt (or a helmet on a bike) — drivers must ask riders to as well.', 'Speak up if the route or driving feels wrong. You can end the ride at a safe public place.'],
  },
  {
    title: 'After the ride',
    items: ['Rate the ride honestly — ratings keep everyone accountable.', 'Report anything that made you uncomfortable, however small.', 'Rides are free. If anyone asks you for money, report it.', 'Lost something? Message the driver or passenger from the ride page.'],
  },
];

const VERIFICATION_STATES = [
  { icon: Clock, label: 'Pending', tone: 'warning' as const, text: 'You’ve signed up but not yet confirmed your campus identity. You can set up your profile, but you can’t find or offer rides.' },
  { icon: CheckCircle2, label: 'Verified', tone: 'success' as const, text: 'A campus email was confirmed, or an administrator approved your ID. The verified badge shows on your profile and rides.' },
  { icon: XCircle, label: 'Rejected', tone: 'danger' as const, text: 'The details could not be matched to a current member. You’ll see the reason and can resubmit.' },
];

export default function SafetyPage() {
  useDocumentTitle('Safety center');
  const api = useApi();
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  const contacts = useQuery({ queryKey: qk.emergencyContacts, queryFn: () => api.safety.listEmergencyContacts(), enabled: signedIn });

  return (
    <>
      <section className="relative overflow-hidden border-b bg-brand-950 text-white">
        <svg aria-hidden="true" className="pointer-events-none absolute -right-20 top-0 h-full w-[40rem] text-brand-800/60" viewBox="0 0 600 400" fill="none">
          <path d="M-20 340C120 340 150 200 300 200S470 90 640 70" stroke="currentColor" strokeWidth="26" strokeLinecap="round" />
        </svg>
        <div className="relative mx-auto max-w-7xl px-4 py-16 md:px-8 md:py-24">
          <Badge variant="dark" className="bg-white/10 text-white ring-1 ring-white/20">
            <ShieldCheck /> Safety center
          </Badge>
          <h1 className="mt-5 max-w-2xl font-display text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">Safe rides start with a verified community.</h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-white/75">How SmartRide verifies members, what protections are built into every ride, and what to do if something goes wrong.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="accent">
              <a href="#emergency">Emergency numbers</a>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-white/30 bg-transparent text-white hover:border-white/50 hover:bg-white/10">
              <a href="#guidelines">Safety guidelines</a>
            </Button>
          </div>
        </div>
      </section>

      <Section>
        <Reveal>
          <SectionIntro align="left" eyebrow="Verified campus members" title="Everyone on SmartRide has been checked" description={`Members confirm a ${campusConfig.collegeShortName} email address, or an administrator reviews their ID. Unverified accounts can’t offer, find or join rides.`} />
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {VERIFICATION_STATES.map((state, index) => (
            <Reveal key={state.label} delay={index * 0.06}>
              <Card className="h-full p-6">
                <Badge variant={state.tone}>
                  <state.icon /> {state.label}
                </Badge>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{state.text}</p>
              </Card>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section tone="card" id="guidelines">
        <Reveal>
          <SectionIntro align="left" eyebrow="Ride sharing guidelines" title="Simple habits that keep every ride safe" />
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {CHECKLISTS.map((list, index) => (
            <Reveal key={list.title} delay={index * 0.06}>
              <div className="h-full rounded-2xl border bg-background p-6">
                <h3 className="font-display text-lg font-bold">{list.title}</h3>
                <ul className="mt-4 space-y-3">
                  {list.items.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-700">
                      <BadgeCheck className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section>
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <Reveal>
            <SectionIntro align="left" eyebrow="During an active ride" title="Three tools, always one tap away" description="They appear on the live ride screen as soon as a ride starts." />
            <ul className="mt-8 space-y-5">
              <li className="flex gap-4">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <Share2 className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <strong className="block font-display">Share ride status</strong>
                  <span className="text-sm text-muted-foreground">Sends your route, vehicle and ETA (and last location) to someone you trust, using your phone’s own share sheet or SMS.</span>
                </span>
              </li>
              <li className="flex gap-4">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                  <Siren className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <strong className="block font-display">Emergency</strong>
                  <span className="text-sm text-muted-foreground">
                    One tap to call {NATIONAL_EMERGENCY_NUMBER} or your emergency contact, or text them your live status. <strong>SmartRide does not contact emergency services for you</strong> — it opens your phone so you can.
                  </span>
                </span>
              </li>
              <li className="flex gap-4">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-saffron-50 text-saffron-600">
                  <Flag className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <strong className="block font-display">Report an issue</strong>
                  <span className="text-sm text-muted-foreground">Flag the ride or the person in seconds. Administrators review every report and tell you the outcome.</span>
                </span>
              </li>
            </ul>
          </Reveal>

          <Reveal delay={0.1}>
            <Card className="p-6 shadow-raised" id="emergency">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <Phone className="size-5 text-red-600" aria-hidden="true" /> Emergency numbers (India)
              </h2>
              <ul className="mt-5 divide-y rounded-xl border">
                <li className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <span>
                    <span className="block text-sm font-semibold">National emergency number</span>
                    <span className="text-xs text-muted-foreground">Police, fire and ambulance</span>
                  </span>
                  <Button asChild variant="destructive" size="sm">
                    <a href={`tel:${NATIONAL_EMERGENCY_NUMBER}`}>Call {NATIONAL_EMERGENCY_NUMBER}</a>
                  </Button>
                </li>
                <li className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <span>
                    <span className="block text-sm font-semibold">Women’s helpline</span>
                    <span className="text-xs text-muted-foreground">Support for women in distress</span>
                  </span>
                  <Button asChild variant="destructive-outline" size="sm">
                    <a href={`tel:${WOMEN_HELPLINE_NUMBER}`}>Call {WOMEN_HELPLINE_NUMBER}</a>
                  </Button>
                </li>
                {campusConfig.campusSafetyContacts.map((contact) => (
                  <li key={contact.phone} className="flex items-center justify-between gap-3 px-4 py-3.5">
                    <span className="text-sm font-semibold">{contact.label}</span>
                    <Button asChild variant="outline" size="sm">
                      <a href={`tel:${contact.phone}`}>Call</a>
                    </Button>
                  </li>
                ))}
              </ul>

              <div className="mt-6 rounded-xl bg-muted/60 p-4">
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <UserPlus className="size-4 text-brand-700" aria-hidden="true" /> Your emergency contact
                </h3>
                {signedIn ? (
                  contacts.data && contacts.data.length > 0 ? (
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      {contacts.data[0]!.name} ({contacts.data[0]!.relationship}) is set. <Link to="/settings#emergency" className="font-semibold text-brand-700 hover:underline">Manage</Link>
                    </p>
                  ) : (
                    <>
                      <p className="mt-1.5 text-sm text-muted-foreground">You haven’t added one yet. It takes ten seconds.</p>
                      <Button asChild size="sm" className="mt-3">
                        <Link to="/settings#emergency">Add emergency contact</Link>
                      </Button>
                    </>
                  )
                ) : (
                  <>
                    <p className="mt-1.5 text-sm text-muted-foreground">Sign in to add someone who can be called or texted from the Emergency button.</p>
                    <Button asChild size="sm" variant="outline" className="mt-3">
                      <Link to="/login">Sign in</Link>
                    </Button>
                  </>
                )}
              </div>
            </Card>
          </Reveal>
        </div>
      </Section>

      <Section tone="card">
        <div className="grid gap-10 lg:grid-cols-2">
          <Reveal>
            <SectionIntro align="left" eyebrow="Report a user or a ride" title="How reports are handled" />
            <ol className="mt-8 space-y-5">
              {[
                ['File a report', 'From any ride page, profile, or the live ride screen. Pick a category and describe what happened.'],
                ['An administrator reviews it', 'A campus administrator reads the report, checks the ride and member history, and may speak to both sides.'],
                ['You hear the outcome', 'You’ll be notified when it’s under review and when it’s resolved. Serious cases can lead to suspension.'],
              ].map(([title, text], index) => (
                <li key={title} className="flex gap-4">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-ink-900 font-display text-sm font-bold text-white">{index + 1}</span>
                  <span>
                    <strong className="block font-display">{title}</strong>
                    <span className="text-sm text-muted-foreground">{text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Reveal>
          <Reveal delay={0.1}>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: Lock, title: 'Your privacy', text: 'Your email, phone number and gender are never shown to other members. Chats are private to the two people in them.' },
                { icon: MapPinned, title: 'Location sharing', text: 'Live location is shared only while a ride is active, and only with the driver and passengers on it.' },
                { icon: ShieldAlert, title: 'Zero tolerance', text: 'Harassment, discrimination or unsafe driving leads to suspension. Rides are free — no one should ask for money.' },
                { icon: AlertTriangle, title: 'If it feels wrong', text: 'Trust your instincts. Leave the ride at a safe public place and report it afterwards.' },
              ].map((card) => (
                <Card key={card.title} className="p-5">
                  <card.icon className="size-5 text-brand-700" aria-hidden="true" />
                  <h3 className="mt-3 font-display font-bold">{card.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{card.text}</p>
                </Card>
              ))}
            </div>
          </Reveal>
        </div>
      </Section>
    </>
  );
}
