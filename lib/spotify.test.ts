import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  process.env.SPOTIFY_CLIENT_ID = "test-client-id"
  process.env.SPOTIFY_CLIENT_SECRET = "test-client-secret"
})

import { clearSpotifyAccessTokenCache, refreshSpotifyAccessToken } from "@/lib/spotify"
import * as integrationSecrets from "@/lib/integration-secrets"

describe("Spotify token caching", () => {
  beforeEach(() => {
    clearSpotifyAccessTokenCache()
  })

  afterEach(() => {
    clearSpotifyAccessTokenCache()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("caches access token and reuses it on subsequent calls without re-fetching", async () => {
    vi.spyOn(integrationSecrets, "getIntegrationSecret").mockResolvedValue("test-refresh-token")
    vi.spyOn(integrationSecrets, "setIntegrationSecret").mockResolvedValue(undefined)

    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      access_token: "test-access-token-123",
      expires_in: 3600,
      token_type: "Bearer",
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)

    const token1 = await refreshSpotifyAccessToken("user-1")
    expect(token1).toBe("test-access-token-123")
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Second call for same user should hit memory cache
    const token2 = await refreshSpotifyAccessToken("user-1")
    expect(token2).toBe("test-access-token-123")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("clears cached token and deletes integration on 401 response", async () => {
    vi.spyOn(integrationSecrets, "getIntegrationSecret").mockResolvedValue("revoked-refresh-token")
    const deleteSpy = vi.spyOn(integrationSecrets, "deleteIntegrationProvider").mockResolvedValue(undefined)

    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "invalid_grant",
      error_description: "Refresh token revoked",
    }), { status: 400, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)

    const token = await refreshSpotifyAccessToken("user-revoked")
    expect(token).toBeNull()
    expect(deleteSpy).toHaveBeenCalledWith("user-revoked", "spotify")
  })
})
