import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchClientProfileSummary,
  invalidateClientProfile,
  patchClientProfileAvatar,
  patchClientProfileDisplayName,
} from "./client-profile";

function jsonResponse(user: { displayName?: string; avatarUrl?: string | null } | null) {
  return new Response(JSON.stringify(user ? { user } : {}), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("client-profile", () => {
  beforeEach(() => {
    invalidateClientProfile();
  });

  afterEach(() => {
    invalidateClientProfile();
    vi.unstubAllGlobals();
  });

  it("caches the profile summary after the first fetch", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ displayName: "  Ayu  ", avatarUrl: "/avatar.png" }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await fetchClientProfileSummary();
    const second = await fetchClientProfileSummary();

    expect(first).toEqual({ displayName: "Ayu", avatarUrl: "/avatar.png" });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent in-flight requests", async () => {
    let resolveRequest: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveRequest = resolve;
    });
    const fetchMock = vi.fn().mockReturnValue(pending);
    vi.stubGlobal("fetch", fetchMock);

    const first = fetchClientProfileSummary();
    const second = fetchClientProfileSummary();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveRequest(jsonResponse({ displayName: "Budi", avatarUrl: null }));
    await expect(Promise.all([first, second])).resolves.toEqual([
      { displayName: "Budi", avatarUrl: null },
      { displayName: "Budi", avatarUrl: null },
    ]);
  });

  it("clears the cache on invalidate so the next account is fetched fresh", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ displayName: "Akun Lama", avatarUrl: "/old.png" }))
      .mockResolvedValueOnce(jsonResponse({ displayName: "Akun Baru", avatarUrl: "/new.png" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchClientProfileSummary()).resolves.toEqual({
      displayName: "Akun Lama",
      avatarUrl: "/old.png",
    });
    invalidateClientProfile();
    await expect(fetchClientProfileSummary()).resolves.toEqual({
      displayName: "Akun Baru",
      avatarUrl: "/new.png",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignores an in-flight response that resolves after invalidation", async () => {
    let resolveStale: (response: Response) => void = () => {};
    const staleRequest = new Promise<Response>((resolve) => {
      resolveStale = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(staleRequest)
      .mockResolvedValueOnce(jsonResponse({ displayName: "Akun Baru", avatarUrl: null }));
    vi.stubGlobal("fetch", fetchMock);

    const stale = fetchClientProfileSummary();
    invalidateClientProfile();
    const fresh = await fetchClientProfileSummary();
    expect(fresh).toEqual({ displayName: "Akun Baru", avatarUrl: null });

    resolveStale(jsonResponse({ displayName: "Akun Lama", avatarUrl: "/old.png" }));
    await expect(stale).resolves.toBeNull();
    await expect(fetchClientProfileSummary()).resolves.toEqual({
      displayName: "Akun Baru",
      avatarUrl: null,
    });
  });

  it("patches cached avatar and display name without refetching", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ displayName: "Ayu", avatarUrl: "/old.png" }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchClientProfileSummary();
    patchClientProfileAvatar("/new.png");
    patchClientProfileDisplayName("  Sari  ");

    await expect(fetchClientProfileSummary()).resolves.toEqual({
      displayName: "Sari",
      avatarUrl: "/new.png",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to Pengguna when a patched display name is blank", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ displayName: "Ayu", avatarUrl: null }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchClientProfileSummary();
    patchClientProfileDisplayName("   ");

    await expect(fetchClientProfileSummary()).resolves.toEqual({
      displayName: "Pengguna",
      avatarUrl: null,
    });
  });

  it("ignores an older in-flight response when forceRefresh is called", async () => {
    let resolveFirst: (response: Response) => void = () => {};
    const firstPending = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(firstPending)
      .mockResolvedValueOnce(jsonResponse({ displayName: "Terbaru", avatarUrl: "/fresh.png" }));
    vi.stubGlobal("fetch", fetchMock);

    const initial = fetchClientProfileSummary();
    const forced = await fetchClientProfileSummary(true);
    expect(forced).toEqual({ displayName: "Terbaru", avatarUrl: "/fresh.png" });

    resolveFirst(jsonResponse({ displayName: "Lama", avatarUrl: "/stale.png" }));
    await expect(initial).resolves.toBeNull();
    await expect(fetchClientProfileSummary()).resolves.toEqual({
      displayName: "Terbaru",
      avatarUrl: "/fresh.png",
    });
  });
});
