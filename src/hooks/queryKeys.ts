import type { ID, MyRideTab } from '@/types/domain';

/** Central query-key registry so realtime handlers and mutations invalidate the right caches. */
export const qk = {
  nextRide: ['next-ride'] as const,
  myRides: (tab?: MyRideTab) => (tab ? (['my-rides', tab] as const) : (['my-rides'] as const)),
  ride: (rideId: ID) => ['ride', rideId] as const,
  incomingRequests: ['incoming-requests'] as const,
  threads: ['threads'] as const,
  thread: (rideId: ID, threadUserId: ID) => ['thread', rideId, threadUserId] as const,
  unreadMessages: ['unread-messages'] as const,
  notifications: ['notifications'] as const,
  unreadNotifications: ['unread-notifications'] as const,
  impact: ['impact'] as const,
  pendingRatings: ['pending-ratings'] as const,
  popularRoutes: ['popular-routes'] as const,
  savedPlaces: ['saved-places'] as const,
  emergencyContacts: ['emergency-contacts'] as const,
  verification: ['verification'] as const,
  profile: (userId: ID) => ['profile', userId] as const,
  reviews: (userId: ID) => ['reviews', userId] as const,
  live: (rideId: ID) => ['live', rideId] as const,
  admin: {
    analytics: ['admin', 'analytics'] as const,
    users: ['admin', 'users'] as const,
    rides: ['admin', 'rides'] as const,
    reports: ['admin', 'reports'] as const,
    user: (userId: ID) => ['admin', 'user', userId] as const,
    applications: ['admin', 'applications'] as const,
    applicationStats: ['admin', 'application-stats'] as const,
    applicationDocument: (userId: ID) => ['admin', 'application-document', userId] as const,
    applicationAudit: (userId: ID) => ['admin', 'application-audit', userId] as const,
  },
};
