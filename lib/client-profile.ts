"use client";

export type ClientProfileSummary = {
  displayName: string;
  avatarUrl: string | null;
};

let cachedProfile: ClientProfileSummary | null = null;
let inFlightRequest: Promise<ClientProfileSummary | null> | null = null;
let cacheVersion = 0;

/**
 * Deduplicates `/api/auth/me` calls across BottomNav, FloatingNavbar, and DashboardView
 * during client-side route transitions.
 */
export async function fetchClientProfileSummary(forceRefresh = false): Promise<ClientProfileSummary | null> {
  if (!forceRefresh && cachedProfile) {
    return cachedProfile;
  }
  if (!forceRefresh && inFlightRequest) {
    return inFlightRequest;
  }
  if (forceRefresh) {
    cacheVersion += 1;
  }

  const requestVersion = cacheVersion;
  const request = fetch("/api/auth/me")
    .then(async (response) => {
      if (!response.ok) return null;
      const data = (await response.json()) as {
        user?: { displayName?: string; avatarUrl?: string | null };
      } | null;
      if (!data?.user) return null;
      if (requestVersion !== cacheVersion) return null;
      cachedProfile = {
        displayName: data.user.displayName?.trim() || "Pengguna",
        avatarUrl: data.user.avatarUrl ?? null,
      };
      return cachedProfile;
    })
    .catch(() => null)
    .finally(() => {
      if (inFlightRequest === request) {
        inFlightRequest = null;
      }
    });

  inFlightRequest = request;
  return request;
}

export function patchClientProfileAvatar(avatarUrl: string | null): void {
  if (cachedProfile) {
    cachedProfile = { ...cachedProfile, avatarUrl };
  }
}

export function patchClientProfileDisplayName(displayName: string): void {
  if (cachedProfile) {
    cachedProfile = {
      ...cachedProfile,
      displayName: displayName.trim() || "Pengguna",
    };
  }
}

export function invalidateClientProfile(): void {
  cacheVersion += 1;
  cachedProfile = null;
  inFlightRequest = null;
}
