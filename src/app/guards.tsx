import { Ban, LogOut, ShieldCheck } from 'lucide-react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApi, useAuth } from '@/app/providers';
import { AppShell } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states';
import { PageContainer } from '@/components/common/layout-bits';
import { useQueryClient } from '@tanstack/react-query';

/** Signed-in area: redirects visitors to /login and handles suspended accounts. */
export function RequireAuth() {
  const { status, profile, retry } = useAuth();
  const location = useLocation();
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  if (status === 'loading') return <PageSkeleton />;
  if (status === 'error') {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <ErrorState onRetry={retry} />
      </div>
    );
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  if (profile?.accountStatus === 'suspended') {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6">
        <Card className="max-w-md p-8 text-center">
          <EmptyState
            icon={Ban}
            tone="saffron"
            title="Your account is suspended"
            description="A campus administrator has paused your SmartRide access while a safety review is completed. If you think this is a mistake, contact campus support."
            action={
              <Button
                variant="outline"
                onClick={async () => {
                  await api.auth.signOut();
                  queryClient.clear();
                  navigate('/login');
                }}
              >
                <LogOut /> Sign out
              </Button>
            }
          />
        </Card>
      </div>
    );
  }
  return <AppShell />;
}

/** Offering, finding and joining rides is for verified campus members only. */
export function RequireVerified() {
  const { isVerified, isAdmin, profile } = useAuth();
  if (isVerified || isAdmin) return <Outlet />;
  const rejected = profile?.verificationStatus === 'rejected';
  return (
    <PageContainer>
      <Card className="mx-auto max-w-xl">
        <EmptyState
          icon={ShieldCheck}
          tone="saffron"
          title={rejected ? 'Your verification needs attention' : 'Verify your campus account first'}
          description="SmartRide is a community of verified VNRVJIET students, faculty and staff. It only takes a minute to confirm yours."
          action={
            <Button asChild>
              <Link to="/verify">{rejected ? 'Review verification' : 'Verify now'}</Link>
            </Button>
          }
        />
      </Card>
    </PageContainer>
  );
}

export function RequireAdmin() {
  const { isAdmin } = useAuth();
  if (isAdmin) return <Outlet />;
  return (
    <PageContainer>
      <Card className="mx-auto max-w-xl">
        <EmptyState
          icon={Ban}
          tone="neutral"
          title="Administrators only"
          description="You don’t have access to this area. If you think you should, ask a campus administrator."
          action={
            <Button asChild variant="outline">
              <Link to="/dashboard">Back to dashboard</Link>
            </Button>
          }
        />
      </Card>
    </PageContainer>
  );
}
