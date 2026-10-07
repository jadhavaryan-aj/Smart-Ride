import { PageContainer, PageHeader } from '@/components/common/layout-bits';
import { OfferRideWizard } from '@/features/offer-ride/OfferRideWizard';
import { useDocumentTitle } from '@/hooks/utility';

export default function OfferRidePage() {
  useDocumentTitle('Offer a ride');
  return (
    <PageContainer className="max-w-5xl">
      <PageHeader title="Offer a ride" description="Share a seat on your regular commute. Seven quick steps, with a preview before anything goes live." />
      <OfferRideWizard />
    </PageContainer>
  );
}
