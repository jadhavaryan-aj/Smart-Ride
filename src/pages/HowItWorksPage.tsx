import { ArrowRight, Footprints, Radio, Sparkles, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { HowItWorksSection, SmartMatchingSection } from '@/features/landing/LandingSections';
import { Reveal, Section, SectionIntro } from '@/features/landing/shared';
import { useDocumentTitle } from '@/hooks/utility';

const FEATURES = [
  { icon: Sparkles, title: 'Smart matching', text: 'Every ride is scored 0–100 on route similarity (40%), pickup proximity (25%), time (20%) and preferences (15%) — with a plain-language reason.' },
  { icon: Footprints, title: 'Smart pickup points', text: 'If you’re slightly off the driver’s route, we suggest a nearby stop with the walking distance and the driver’s detour — or you can keep your own location.' },
  { icon: Radio, title: 'Live ride mode', text: 'Follow every stage: upcoming, driver arriving, boarding, ride started, in progress, arriving, completed. Location is shared only during the ride.' },
  { icon: Star, title: 'Ratings that matter', text: 'Rate the driver or passenger from 1–5 with optional categories and a short review. One rating per person per ride.' },
];

const FAQ = [
  { q: 'Is SmartRide free?', a: 'Completely. There are no fares, no fees and no commission, and nothing is paid in the app or to the driver. If anyone asks you for money for a ride, please report it.' },
  { q: 'Why would a driver offer a free ride?', a: 'They are already making the trip. Offering a seat shares the journey with a verified campus member, takes a vehicle off the road and builds the community.' },
  { q: 'Who can join?', a: 'Only verified campus members: students, faculty and staff who confirmed a campus email or were approved by an administrator.' },
  { q: 'What if my driver doesn’t show up?', a: 'Message them from the ride page, then report a no-show. Administrators review reports and repeat issues lead to suspension.' },
  { q: 'Is my location tracked all the time?', a: 'No. A driver’s position is shared with their passengers only while a ride is active. Nothing is shared before or after.' },
  { q: 'What is demo mode?', a: 'Until a real backend is connected, SmartRide runs on sample members stored in your browser, with simulated drivers and a simulated live location. It is labelled wherever it appears.' },
];

export default function HowItWorksPage() {
  useDocumentTitle('How it works');
  return (
    <>
      <section className="border-b bg-card">
        <div className="mx-auto max-w-7xl px-4 py-16 md:px-8 md:py-20">
          <SectionIntro align="left" eyebrow="How SmartRide works" title="Share a ride in four steps — whichever side you’re on" description="Whether you need a seat or have one to spare, the flow is short, transparent and built around people you can trust." />
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/find-ride">Find a Ride</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/offer-ride">Offer a Ride</Link>
            </Button>
          </div>
        </div>
      </section>

      <HowItWorksSection />

      <Section tone="card">
        <Reveal>
          <SectionIntro eyebrow="What makes it smarter" title="More than a list of rides" />
        </Reveal>
        <div className="mt-12 grid gap-5 sm:grid-cols-2">
          {FEATURES.map((feature, index) => (
            <Reveal key={feature.title} delay={index * 0.06}>
              <div className="flex h-full gap-4 rounded-2xl border bg-background p-6">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                  <feature.icon className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <h3 className="font-display text-lg font-bold">{feature.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{feature.text}</p>
                </span>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <SmartMatchingSection />

      <Section tone="card">
        <Reveal>
          <SectionIntro eyebrow="Frequently asked" title="Good questions" />
        </Reveal>
        <div className="mx-auto mt-10 max-w-3xl space-y-3">
          {FAQ.map((item) => (
            <Card key={item.q} className="overflow-hidden">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-display font-bold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ArrowRight className="size-4 shrink-0 text-ink-400 transition-transform group-open:rotate-90" aria-hidden="true" />
                </summary>
                <p className="px-5 pb-5 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </details>
            </Card>
          ))}
        </div>
      </Section>
    </>
  );
}
