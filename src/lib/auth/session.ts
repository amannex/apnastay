// ============================================================================
// APNASTAY SESSION MANAGEMENT MODULE
// Synchronizes client-side session with authoritative /me endpoint
// ============================================================================

import { getCurrentUser, logoutUser } from '../../features/auth/api';
import type { UserProfile } from '../../features/auth/types';
import { siteConfig } from '../../config/site';

let cachedSessionUser: UserProfile | null = null;
let sessionFetchPromise: Promise<UserProfile | null> | null = null;

/**
 * Fetch authoritative user profile from /me endpoint with request deduplication.
 * Can be called anywhere in Next.js client layout or context.
 */
export async function fetchSession(forceRefresh: boolean = false): Promise<UserProfile | null> {
  if (!forceRefresh && cachedSessionUser) {
    return cachedSessionUser;
  }

  if (sessionFetchPromise && !forceRefresh) {
    return sessionFetchPromise;
  }

  sessionFetchPromise = getCurrentUser().then((user) => {
    cachedSessionUser = user;
    sessionFetchPromise = null;
    return user;
  });

  return sessionFetchPromise;
}

/**
 * Synchronize session state on application mount.
 */
export async function syncSessionUser(onUserUpdate: (user: UserProfile | null) => void): Promise<void> {
  try {
    const user = await fetchSession(true);
    onUserUpdate(user);
  } catch (err) {
    console.error('[ApnaStay Session] Error syncing session:', err);
    onUserUpdate(null);
  }
}

/**
 * Update client cached session manually after login or role switch.
 */
export function setCachedSession(user: UserProfile | null): void {
  cachedSessionUser = user;
  syncSessionMarkerCookie(Boolean(user));
}

/**
 * The CMS issues the real HttpOnly `apnastay_session` cookie on its own host
 * (cms.apnastay.in), so server-side checks running on the frontend host
 * (middleware, /list-apnastay, owner/tenant layouts) cannot see it and treated
 * logged-in users as signed out. Mirror a non-secret marker cookie on the
 * frontend host whenever the authoritative /auth/me session is confirmed.
 * It only drives routing; every API call is still authorized by the CMS.
 */
function syncSessionMarkerCookie(isSignedIn: boolean): void {
  if (typeof document === 'undefined') return;
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  if (isSignedIn) {
    document.cookie = `apnastay_session=1; Path=/; Max-Age=${60 * 60 * 24 * 14}; SameSite=Lax${secure}`;
  } else {
    document.cookie = 'apnastay_session=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:01 GMT;';
  }
}

/**
 * Get current cached session without triggering a network fetch.
 */
export function getCachedSession(): UserProfile | null {
  return cachedSessionUser;
}

/**
 * Terminate client session and clear HttpOnly secure cookies.
 */
export async function clearClientSession(): Promise<void> {
  cachedSessionUser = null;
  sessionFetchPromise = null;
  try {
    await logoutUser();
  } finally {
    if (typeof document !== 'undefined') {
      document.cookie = 'apnastay_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT;';
      document.cookie = 'apnastay_session=deleted; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:01 GMT;';
    }
  }
}

/**
 * Normalize role string from UserProfile (returns 'tenant', 'owner', 'administrator', or 'guest').
 */
export function getSessionRole(user: UserProfile | null | undefined): string {
  if (!user || !user.role) return 'guest';
  const clean = user.role.toLowerCase().replace(/^apnastay_/, '');
  if (clean === 'owner' || clean === 'property_owner') return 'owner';
  if (clean === 'admin' || clean === 'administrator') return 'administrator';
  if (clean === 'tenant') return 'tenant';
  return clean;
}

/**
 * Check if the user's KYC / account verification status is VERIFIED.
 */
export function isSessionVerified(user: UserProfile | null | undefined): boolean {
  if (!user) return false;
  return user.verification_status === 'VERIFIED' || user.profile?.verification_status === 'VERIFIED';
}

/**
 * Calculates the role-aware destination URL after login or registration.
 *
 * TENANT  → /properties
 * OWNER   → /owner/dashboard
 * ADMIN   → WordPress /wp-admin/
 * Guest   → /login?redirect=/properties
 */
export function getRoleRedirectUrl(user: UserProfile | null | undefined, customRedirect?: string | null): string {
  const role = getSessionRole(user);

  if (!user || role === 'guest') {
    const target = customRedirect && customRedirect.startsWith('/') ? customRedirect : '/properties';
    return `/login?redirect=${encodeURIComponent(target)}`;
  }

  // If a custom redirect parameter was passed from a login attempt, validate it against role permissions
  if (customRedirect && customRedirect.startsWith('/')) {
    if (role === 'administrator' || role === 'admin') {
      return customRedirect;
    }
    if (role === 'owner') {
      if (customRedirect.startsWith('/owner') || customRedirect.startsWith('/dashboard')) {
        return customRedirect;
      }
      return '/owner/dashboard';
    }
    if (role === 'tenant') {
      // Allow tenants to access property creation wizard (listing their stay)
      if (customRedirect === '/owner/dashboard/properties/new' || customRedirect.startsWith('/owner/dashboard/properties/new')) {
        return customRedirect;
      }
      // Disallow generic owners paths for tenants
      if (customRedirect.startsWith('/owner')) {
        return '/properties';
      }
      // If the redirect was generic '/' or default '/dashboard', direct tenant to /properties
      if (customRedirect === '/' || customRedirect === '/dashboard') {
        return '/properties';
      }
      // Specific tenant deep links (e.g. /favorites, /dashboard/wishlist, /dashboard/profile) are preserved
      return customRedirect;
    }
  }

  // Default authoritative redirects by role
  if (role === 'administrator' || role === 'admin') {
    return siteConfig.api.wpAdmin;
  }
  if (role === 'owner') {
    return '/owner/dashboard';
  }

  // Tenant / general user default
  return '/properties';
}

/**
 * Execute role-aware navigation after login.
 * Automatically handles external URLs (e.g. WordPress /wp-admin/) vs App Router paths.
 */
export function handleRoleRedirect(
  user: UserProfile | null | undefined,
  customRedirect?: string | null,
  router?: { push: (url: string) => void }
): void {
  const destination = getRoleRedirectUrl(user, customRedirect);

  if (destination.startsWith('http://') || destination.startsWith('https://')) {
    if (typeof window !== 'undefined') {
      window.location.href = destination;
    }
  } else if (router && typeof router.push === 'function') {
    router.push(destination);
  } else if (typeof window !== 'undefined') {
    window.location.href = destination;
  }
}

