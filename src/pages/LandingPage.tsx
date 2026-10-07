import { useDocumentTitle } from '@/hooks/utility';
import { HeroSection } from '@/features/landing/HeroSection';
import {
  FinalCtaSection,
  HowItWorksSection,
  ImpactSection,
  PopularRoutesSection,
  SafetySection,
  SmartMatchingSection,
  TestimonialsSection,
  WhySection,
} from '@/features/landing/LandingSections';

export default function LandingPage() {
  useDocumentTitle('');
  return (
    <>
      <HeroSection />
      <HowItWorksSection />
      <WhySection />
      <SmartMatchingSection />
      <SafetySection />
      <ImpactSection />
      <PopularRoutesSection />
      <TestimonialsSection />
      <FinalCtaSection />
    </>
  );
}
