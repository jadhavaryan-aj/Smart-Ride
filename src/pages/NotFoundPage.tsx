import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { useDocumentTitle } from '@/hooks/utility';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <div className="mx-auto max-w-xl px-4 py-24">
      <EmptyState
        icon={Compass}
        tone="neutral"
        title="We couldn’t find that page"
        description="The link may be out of date, or the page may have moved. Let’s get you back on route."
        action={
          <>
            <Button asChild>
              <Link to="/">Go home</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/find-ride">Find a ride</Link>
            </Button>
          </>
        }
      />
    </div>
  );
}
