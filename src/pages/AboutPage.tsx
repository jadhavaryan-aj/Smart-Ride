import { Gift, Handshake, Leaf, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PoweredBy } from '@/components/brand/brand';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { campusConfig } from '@/config/campus';
import { Reveal, Section, SectionIntro } from '@/features/landing/shared';
import { useDocumentTitle } from '@/hooks/utility';

const PRINCIPLES = [
  { icon: Handshake, title: 'Community first', text: 'A smaller, verified circle is a safer one. Every member is a student, faculty or staff member of the campus.' },
  { icon: Gift, title: 'Free, always', text: 'There are no fares, fees or commission, and SmartRide processes no payments. Rides are shared as a favour within the community.' },
  { icon: ShieldCheck, title: 'Privacy by default', text: 'Email, phone and gender are private. Location is shared only during an active ride, only with people on it.' },
  { icon: Leaf, title: 'Honest impact', text: 'CO₂ figures are shown as estimates, with the formula and factors one tap away — never as precise measurements.' },
];

const ROADMAP = [
  'Real-time presence and typing indicators on a production backend',
  'Push notifications and email reminders for upcoming rides',
  'Campus ID card verification and SSO with the college directory',
  'Live traffic-aware routing and walking directions for pickup points',
  'Ride groups for recurring commutes and event travel',
  'Opt-in public live-tracking links for guardians',
];

export default function AboutPage() {
  useDocumentTitle('About');
  return (
    <>
      <section className="border-b bg-card">
        <div className="mx-auto max-w-7xl px-4 py-16 md:px-8 md:py-24">
          <SectionIntro align="left" eyebrow="About SmartRide" title="A mobility platform for one community, done properly" description={`SmartRide is a campus pilot concept for ${campusConfig.collegeName} in ${campusConfig.area}, ${campusConfig.city}. It helps people travelling the same way share a ride, for free — fewer vehicles, less traffic and a stronger community.`} />
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button asChild size="lg">
              <Link to="/signup">Join the pilot</Link>
            </Button>
            <PoweredBy />
          </div>
        </div>
      </section>

      <Section>
        <Reveal>
          <SectionIntro eyebrow="Our principles" title="What we won’t compromise on" />
        </Reveal>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PRINCIPLES.map((principle, index) => (
            <Reveal key={principle.title} delay={index * 0.06}>
              <Card className="h-full p-6">
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                  <principle.icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-display text-lg font-bold">{principle.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{principle.text}</p>
              </Card>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section tone="card">
        <div className="grid gap-12 lg:grid-cols-2">
          <Reveal>
            <SectionIntro align="left" eyebrow="Status" title="A campus pilot, still growing" description="SmartRide is a live pilot: accounts, rides, messages and ratings are stored in a real database, and what you see comes from real members. Impact figures are always labelled as estimates." />
            <p className="mt-5 text-sm leading-relaxed text-muted-foreground">{campusConfig.affiliationNote}</p>
          </Reveal>
          <Reveal delay={0.1}>
            <h3 className="font-display text-lg font-bold">What’s next</h3>
            <ul className="mt-4 space-y-3">
              {ROADMAP.map((item) => (
                <li key={item} className="flex items-start gap-3 text-sm leading-relaxed text-ink-700">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </Section>
    </>
  );
}
