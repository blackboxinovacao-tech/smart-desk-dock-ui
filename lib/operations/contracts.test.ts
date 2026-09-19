import { describe, expect, it } from "vitest"
import {
  financeLoginInputSchema,
  homeAssistantEntityCatalogApiResponseSchema,
  homeAssistantServiceInputSchema,
  jellyfinLoginInputSchema,
  jellyfinMovieSchema,
  jellyfinMoviesQuerySchema,
  jellyfinMovieFiltersApiResponseSchema,
  jellyfinTrackSchema,
  jellyfinAlbumSchema,
  jellyfinMusicQuerySchema,
  jellyfinMusicFiltersApiResponseSchema,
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
    expect(jellyfinMoviesQuerySchema.parse({ mode: "resume", startIndex: "5", limit: "5", genre: "Action", year: "2023" })).toMatchObject({
      mode: "resume",
      startIndex: 5,
      limit: 5,
      genre: "Action",
      year: 2023,
    })
    expect(jellyfinMovieFiltersApiResponseSchema.safeParse({ genres: ["Action"], years: [2023] }).success).toBe(true)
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

  it("validates Jellyfin music tracks, albums, and queries", () => {
    expect(jellyfinTrackSchema.safeParse({
      id: "track-1",
      name: "Song Title",
      artistName: "Artist",
      artists: ["Artist"],
      album: "Album Name",
      albumId: "album-1",
      durationMs: 240000,
      trackNumber: 1,
      discNumber: 1,
      genres: ["Rock"],
      imageUrl: "/api/jellyfin/image/album-1?type=Primary",
      isFavorite: false,
    }).success).toBe(true)

    expect(jellyfinAlbumSchema.safeParse({
      id: "album-1",
      name: "Album Name",
      artistName: "Artist",
      year: 2026,
      songCount: 12,
      imageUrl: null,
    }).success).toBe(true)

    expect(jellyfinMusicQuerySchema.parse({ mode: "albums", startIndex: "10", limit: "20", genre: "Rock", year: "2024" })).toMatchObject({
      mode: "albums",
      startIndex: 10,
      limit: 20,
      genre: "Rock",
      year: 2024,
    })

    expect(jellyfinMusicFiltersApiResponseSchema.safeParse({
      genres: ["Rock", "Pop", "Jazz"],
      years: [2024, 2023, 2020],
    }).success).toBe(true)

    expect(jellyfinMusicFiltersApiResponseSchema.safeParse({
      genres: "Rock",
      years: [2024],
    }).success).toBe(false)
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
