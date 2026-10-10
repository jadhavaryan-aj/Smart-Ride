import { useDocumentTitle } from '@/hooks/utility';
import { HeroSection } from '@/features/landing/HeroSection';
import {
  FinalCtaSection,
  HowItWorksSection,
  ImpactSection,
  PopularRoutesSection,
  SafetySection,
  SmartMatchingSection,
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
      <FinalCtaSection />
    </>
  );
}
