import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { RequireAdmin, RequireAuth, RequireVerified } from '@/app/guards';
import { OfflineBanner } from '@/components/layout/OfflineBanner';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { PageSkeleton } from '@/components/ui/states';
import { AuthLayout } from '@/features/auth/AuthLayout';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/pages/LoginPage';
import SignUpPage from '@/pages/SignUpPage';

// Public
const HowItWorksPage = lazy(() => import('@/pages/HowItWorksPage'));
const SafetyPage = lazy(() => import('@/pages/SafetyPage'));
const AboutPage = lazy(() => import('@/pages/AboutPage'));
const RoutesPage = lazy(() => import('@/pages/RoutesPage'));
const TrackPage = lazy(() => import('@/pages/TrackPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

// Signed in
const VerifyPage = lazy(() => import('@/pages/VerifyPage'));
const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const FindRidePage = lazy(() => import('@/pages/FindRidePage'));
const OfferRidePage = lazy(() => import('@/pages/OfferRidePage'));
const MyRidesPage = lazy(() => import('@/pages/MyRidesPage'));
const RideDetailPage = lazy(() => import('@/pages/RideDetailPage'));
const LiveRidePage = lazy(() => import('@/pages/LiveRidePage'));
const MessagesPage = lazy(() => import('@/pages/MessagesPage'));
const NotificationsPage = lazy(() => import('@/pages/NotificationsPage'));
const ProfilePage = lazy(() => import('@/pages/ProfilePage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));

// Admin (charts are heavy — only loaded for administrators)
const AdminLayout = lazy(() => import('@/features/admin/shared').then((module) => ({ default: module.AdminLayout })));
const AdminOverviewPage = lazy(() => import('@/pages/admin/AdminOverviewPage'));
const AdminUsersPage = lazy(() => import('@/pages/admin/AdminUsersPage'));
const AdminApplicationsPage = lazy(() => import('@/pages/admin/AdminApplicationsPage'));
const AdminRidesPage = lazy(() => import('@/pages/admin/AdminRidesPage'));
const AdminReportsPage = lazy(() => import('@/pages/admin/AdminReportsPage'));
const AdminAnalyticsPage = lazy(() => import('@/pages/admin/AdminAnalyticsPage'));

/** New pages start at the top, like a normal website (anchors and same-page query changes are left alone). */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo({ top: 0, left: 0 });
  }, [pathname, hash]);
  return null;
}

/** All routes, without a router — so tests can mount them in a MemoryRouter. */
export function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<LandingPage />} />
            <Route path="how-it-works" element={<HowItWorksPage />} />
            <Route path="safety" element={<SafetyPage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="routes" element={<RoutesPage />} />
        <Route path="track" element={<TrackPage />} />
          </Route>

          <Route element={<AuthLayout />}>
            <Route path="login" element={<LoginPage />} />
            <Route path="signup" element={<SignUpPage />} />
          </Route>

          <Route element={<RequireAuth />}>
            <Route path="verify" element={<VerifyPage />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="settings" element={<SettingsPage />} />

            <Route element={<RequireVerified />}>
              <Route path="find-ride" element={<FindRidePage />} />
              <Route path="offer-ride" element={<OfferRidePage />} />
              <Route path="my-rides" element={<MyRidesPage />} />
              <Route path="rides/:rideId" element={<RideDetailPage />} />
              <Route path="rides/:rideId/live" element={<LiveRidePage />} />
              <Route path="messages" element={<MessagesPage />} />
              <Route path="messages/:rideId/:threadUserId" element={<MessagesPage />} />
              <Route path="u/:userId" element={<ProfilePage />} />
            </Route>

            <Route element={<RequireAdmin />}>
              <Route path="admin" element={<AdminLayout />}>
                <Route index element={<AdminOverviewPage />} />
                <Route path="users" element={<AdminUsersPage />} />
              <Route path="applications" element={<AdminApplicationsPage />} />
                <Route path="rides" element={<AdminRidesPage />} />
                <Route path="reports" element={<AdminReportsPage />} />
                <Route path="analytics" element={<AdminAnalyticsPage />} />
              </Route>
            </Route>
          </Route>

          <Route element={<PublicLayout />}>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
      <OfflineBanner />
    </BrowserRouter>
  );
}
