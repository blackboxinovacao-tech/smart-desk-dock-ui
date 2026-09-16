import { describe, expect, it } from "vitest"
import {
  financeLoginInputSchema,
  homeAssistantEntityCatalogApiResponseSchema,
  homeAssistantServiceInputSchema,
  jellyfinLoginInputSchema,
  jellyfinMovieSchema,
  jellyfinMoviesQuerySchema,
  spotifyControlInputSchema,
  userProfilePatchSchema,
} from "@/lib/operations/contracts"

describe("operation input contracts", () => {
  it("accepts a bounded profile patch and rejects unknown fields", () => {
    expect(userProfilePatchSchema.safeParse({ weatherLat: -15.8 }).success).toBe(true)
    expect(userProfilePatchSchema.safeParse({ themePreset: "blue-hour", accentPreset: "cyan" }).success).toBe(true)
    expect(userProfilePatchSchema.safeParse({ themePreset: "neon-city" }).success).toBe(false)
    expect(userProfilePatchSchema.safeParse({ weatherLat: 200 }).success).toBe(false)
    expect(userProfilePatchSchema.safeParse({ admin: true }).success).toBe(false)
  })

  it("requires action-specific Spotify fields", () => {
    expect(spotifyControlInputSchema.safeParse({ action: "volume", volumePercent: 40 }).success).toBe(true)
    expect(spotifyControlInputSchema.safeParse({ action: "volume" }).success).toBe(false)
    expect(spotifyControlInputSchema.safeParse({ action: "play-context", contextUri: "https://example.com" }).success).toBe(false)
  })

  it("validates Jellyfin login and movie queries", () => {
    expect(jellyfinLoginInputSchema.safeParse({
      url: "https://jellyfin.example.com",
      username: "dock",
      password: "secret",
    }).success).toBe(true)
    expect(jellyfinLoginInputSchema.safeParse({ url: "", username: "dock", password: "" }).success).toBe(false)
    expect(jellyfinMoviesQuerySchema.parse({ mode: "resume", startIndex: "5", limit: "5" })).toMatchObject({
      mode: "resume",
      startIndex: 5,
      limit: 5,
    })
  })

  it("accepts Jellyfin 12 hexadecimal item ids", () => {
    expect(jellyfinMovieSchema.safeParse({
      id: "8ac8a8c8a8c8a8c8a8c8a8c8a8c8a8c8",
      name: "Filme",
      overview: "Sinopse",
      year: null,
      runtimeMinutes: null,
      rating: null,
      genres: [],
      progressPercent: 0,
      playbackPositionTicks: 0,
      played: false,
      imageUrl: null,
      backdropUrl: null,
    }).success).toBe(true)
  })

  it("validates Home Assistant commands and finance credentials", () => {
    expect(homeAssistantServiceInputSchema.safeParse({ entityId: "light.desk", action: "turn_on", brightness: 50 }).success).toBe(true)
    expect(homeAssistantServiceInputSchema.safeParse({ entityId: "invalid", action: "turn_on" }).success).toBe(false)
    expect(financeLoginInputSchema.safeParse({ email: "invalid", password: "secret" }).success).toBe(false)
  })

  it("validates the Home Assistant entity catalog response", () => {
    expect(homeAssistantEntityCatalogApiResponseSchema.safeParse({
      configured: true,
      entities: [{
        entityId: "light.desk",
        domain: "light",
        name: "Desk light",
        state: "off",
        deviceClass: null,
        unit: null,
        brightness: null,
        supportsBrightness: true,
        supportsColor: false,
        controllable: true,
      }],
    }).success).toBe(true)
    expect(homeAssistantEntityCatalogApiResponseSchema.safeParse({
      entities: [{ entityId: "light.desk", domain: "light" }],
    }).success).toBe(false)
  })
})
