import { afterEach, describe, expect, it, vi } from "vitest"
import {
  authenticateJellyfin,
  fetchJellyfinAudio,
  fetchJellyfinMovies,
  fetchJellyfinMovieFilters,
  fetchJellyfinMusic,
  fetchJellyfinMusicFilters,
  fetchJellyfinPlaybackInfo,
  fetchJellyfinSubtitle,
  fetchJellyfinVideo,
  type JellyfinConnection,
} from "@/lib/jellyfin"

const SERVER_URL = "https://jellyfin.blackboxinovacao.com.br"
const USER_ID = "11111111-1111-4111-8111-111111111111"
const MOVIE_ID = "22222222-2222-4222-8222-222222222222"
const TRACK_ID = "33333333-3333-4333-8333-333333333333"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("Jellyfin gateway", () => {
  it("authenticates once without retaining the password in the result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        AccessToken: "user-token",
        ServerId: "server-id",
        User: { Id: USER_ID, Name: "Dock" },
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ServerName: "Media", Version: "12.0.0" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")

    const result = await authenticateJellyfin("focus-user", SERVER_URL, "Dock", "temporary-password")

    expect(result).toMatchObject({
      url: SERVER_URL,
      accessToken: "user-token",
      jellyfinUserId: USER_ID,
      displayName: "Dock",
      serverVersion: "12.0.0",
    })
    expect(result).not.toHaveProperty("password")
    const loginInit = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(loginInit.body).toContain("temporary-password")
  })

  it("accepts Jellyfin responses that expose the user id through SessionInfo", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        AccessToken: "user-token",
        SessionInfo: { UserId: "jellyfin-user-id" },
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ServerName: "Media", Version: "12.0.0" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")

    const result = await authenticateJellyfin("focus-user", SERVER_URL, "Dock", "temporary-password")

    expect(result.jellyfinUserId).toBe("jellyfin-user-id")
    expect(result.displayName).toBe("Dock")
  })

  it("normalizes a movie-only catalog and keeps the token out of generated client URLs", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      Items: [{
        Id: MOVIE_ID,
        Name: "Example Movie",
        ProductionYear: 2026,
        RunTimeTicks: 72_000_000_000,
        ImageTags: { Primary: "tag" },
        UserData: { PlaybackPositionTicks: 18_000_000_000, PlayedPercentage: 25, Played: false },
      }],
      TotalRecordCount: 1,
      StartIndex: 0,
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const result = await fetchJellyfinMovies(connection, { mode: "recent", search: "", startIndex: 0, limit: 5 })

    expect(result.items[0]).toMatchObject({
      id: MOVIE_ID,
      name: "Example Movie",
      progressPercent: 25,
      imageUrl: `/api/jellyfin/image/${MOVIE_ID}?type=Primary`,
    })
    const upstreamUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(upstreamUrl).toContain("includeItemTypes=Movie")
    expect(upstreamUrl).not.toContain("private-token")

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      Items: [],
      TotalRecordCount: 0,
      StartIndex: 0,
    }), { status: 200, headers: { "Content-Type": "application/json" } }))

    await fetchJellyfinMovies(connection, { mode: "az", search: "", startIndex: 0, limit: 5, genre: "Action", year: 2024 })
    const upstreamUrlWithFilters = String(fetchMock.mock.calls[1]?.[0])
    expect(upstreamUrlWithFilters).toContain("genres=Action")
    expect(upstreamUrlWithFilters).toContain("years=2024")
  })

  it("fetches available movie genres and years from Jellyfin", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        Items: [{ Name: "Action" }, { Name: "Comedy" }, { Name: "Drama" }],
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        Items: [{ Name: "2024" }, { Name: "2023" }, { Name: "2020" }],
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const filters = await fetchJellyfinMovieFilters(connection)

    expect(filters.genres).toEqual(["Action", "Comedy", "Drama"])
    expect(filters.years).toEqual([2024, 2023, 2020])

    const firstUrl = String(fetchMock.mock.calls[0]?.[0])
    const secondUrl = String(fetchMock.mock.calls[1]?.[0])
    expect(firstUrl).toContain("/Genres")
    expect(firstUrl).toContain("includeItemTypes=Movie")
    expect(secondUrl).toContain("/Years")
    expect(secondUrl).toContain("includeItemTypes=Movie")
  })

  it("proxies byte ranges without adding the token to the stream URL", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
      status: 206,
      headers: { "Content-Type": "video/mp4", "Content-Range": "bytes 0-2/3" },
    }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }
    const request = new Request(`https://dock.example.com/api/jellyfin/stream/${MOVIE_ID}`, {
      headers: { Range: "bytes=0-2" },
    })

    await fetchJellyfinVideo(connection, MOVIE_ID, request)

    const [upstreamUrl, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(String(upstreamUrl)).not.toContain("private-token")
    expect(new Headers(init.headers).get("range")).toBe("bytes=0-2")
    expect(new Headers(init.headers).get("authorization")).toContain("private-token")
  })

  it("normalizes music tracks and albums without leaking tokens", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      Items: [{
        Id: TRACK_ID,
        Name: "Example Song",
        Artists: ["Example Artist"],
        Album: "Example Album",
        AlbumId: "album-id",
        RunTimeTicks: 2400000000,
        ImageTags: { Primary: "tag" },
        UserData: { IsFavorite: true },
      }],
      TotalRecordCount: 1,
      StartIndex: 0,
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const result = await fetchJellyfinMusic(connection, { mode: "recent", search: "", startIndex: 0, limit: 10 })

    expect(result.tracks[0]).toMatchObject({
      id: TRACK_ID,
      name: "Example Song",
      artistName: "Example Artist",
      album: "Example Album",
      durationMs: 240000,
      imageUrl: `/api/jellyfin/image/${TRACK_ID}?type=Primary`,
      isFavorite: true,
    })
    const upstreamUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(upstreamUrl).toContain("includeItemTypes=Audio")
    expect(upstreamUrl).not.toContain("private-token")
  })

  it("proxies audio stream byte ranges to Jellyfin universal endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([4, 5, 6]), {
      status: 206,
      headers: { "Content-Type": "audio/mp3", "Content-Range": "bytes 0-2/3" },
    }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }
    const request = new Request(`https://dock.example.com/api/jellyfin/audio/${TRACK_ID}`, {
      headers: { Range: "bytes=0-2" },
    })

    await fetchJellyfinAudio(connection, TRACK_ID, request)

    const [upstreamUrl, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(String(upstreamUrl)).toContain(`/Audio/${TRACK_ID}/universal`)
    expect(String(upstreamUrl)).not.toContain("private-token")
    expect(new Headers(init.headers).get("range")).toBe("bytes=0-2")
    expect(new Headers(init.headers).get("authorization")).toContain("private-token")
  })

  it("passes genre and year filters when querying Jellyfin music", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      Items: [],
      TotalRecordCount: 0,
      StartIndex: 0,
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    await fetchJellyfinMusic(connection, {
      mode: "tracks",
      search: "",
      genre: "Rock",
      year: 2024,
      startIndex: 0,
      limit: 10,
    })

    const upstreamUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(upstreamUrl).toContain("genres=Rock")
    expect(upstreamUrl).toContain("years=2024")
  })

  it("fetches available music genres and years from Jellyfin", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        Items: [{ Name: "Jazz" }, { Name: "Rock" }, { Name: "Blues" }],
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        Items: [{ Name: "2024" }, { Name: "2022" }, { Name: "1999" }],
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const filters = await fetchJellyfinMusicFilters(connection)

    expect(filters.genres).toEqual(["Jazz", "Rock", "Blues"])
    expect(filters.years).toEqual([2024, 2022, 1999])

    const firstUrl = String(fetchMock.mock.calls[0]?.[0])
    const secondUrl = String(fetchMock.mock.calls[1]?.[0])
    expect(firstUrl).toContain("/MusicGenres")
    expect(secondUrl).toContain("/Years")
  })

  it("queries album tracks by parentId with proper track ordering", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      Items: [{
        Id: TRACK_ID,
        Name: "Album Song 1",
        Artists: ["Artist"],
        Album: "My Album",
        AlbumId: "album-999",
        IndexNumber: 1,
        RunTimeTicks: 1800000000,
      }],
      TotalRecordCount: 1,
      StartIndex: 0,
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const result = await fetchJellyfinMusic(connection, {
      mode: "album-tracks",
      albumId: "album-999",
      search: "",
      startIndex: 0,
      limit: 50,
    })

    expect(result.tracks).toHaveLength(1)
    expect(result.tracks[0]).toMatchObject({
      id: TRACK_ID,
      name: "Album Song 1",
      trackNumber: 1,
      albumId: "album-999",
    })

    const upstreamUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(upstreamUrl).toContain("parentId=album-999")
    expect(upstreamUrl).toContain("sortBy=ParentIndexNumber%2CIndexNumber%2CSortName")
    expect(upstreamUrl).toContain("includeItemTypes=Audio")
  })

  it("fetches playback info and normalizes audio and subtitle streams", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      MediaStreams: [
        { Type: "Video", Index: 0, Codec: "h264" },
        { Type: "Audio", Index: 1, Codec: "aac", Language: "por", DisplayTitle: "Português (AAC 5.1)", IsDefault: true },
        { Type: "Audio", Index: 2, Codec: "ac3", Language: "eng", DisplayTitle: "English (AC3)", IsDefault: false },
        { Type: "Subtitle", Index: 3, Codec: "subrip", Language: "por", DisplayTitle: "Português (SRT)", IsDefault: false, SupportsExternalStream: true },
        { Type: "Subtitle", Index: 4, Codec: "ass", Language: "eng", DisplayTitle: "English (ASS)", IsDefault: false, SupportsExternalStream: false },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const playbackInfo = await fetchJellyfinPlaybackInfo(connection, MOVIE_ID)

    expect(playbackInfo.audioStreams).toHaveLength(2)
    expect(playbackInfo.audioStreams[0]).toEqual({
      index: 1,
      codec: "aac",
      language: "por",
      displayTitle: "Português (AAC 5.1)",
      isDefault: true,
      isForced: false,
      type: "Audio",
    })
    expect(playbackInfo.subtitleStreams).toHaveLength(2)
    expect(playbackInfo.subtitleStreams[0]).toEqual({
      index: 3,
      codec: "subrip",
      language: "por",
      displayTitle: "Português (SRT)",
      isDefault: false,
      isForced: false,
      type: "Subtitle",
      supportsExternalStream: true,
    })

    const upstreamUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(upstreamUrl).toContain(`/Users/${USER_ID}/Items/${MOVIE_ID}`)
    expect(upstreamUrl).toContain("fields=MediaStreams%2CMediaSources")
    expect(upstreamUrl).not.toContain("private-token")
  })

  it("proxies subtitle requests with text/vtt content-type", async () => {
    const vttContent = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello World!"
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(vttContent, {
      status: 200,
      headers: { "Content-Type": "text/vtt; charset=utf-8" },
    }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }

    const response = await fetchJellyfinSubtitle(connection, MOVIE_ID, 3)

    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toContain("text/vtt")
    const text = await response.text()
    expect(text).toContain("WEBVTT")

    const [upstreamUrl, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(String(upstreamUrl)).toContain(`/Videos/${MOVIE_ID}/Subtitles/3/0/Stream.vtt`)
    expect(new Headers(init.headers).get("authorization")).toContain("private-token")
  })

  it("includes audioStreamIndex in video stream request when specified", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
      status: 206,
      headers: { "Content-Type": "video/mp4", "Content-Range": "bytes 0-2/3" },
    }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("JELLYFIN_ALLOWED_HOSTS", "jellyfin.blackboxinovacao.com.br")
    const connection: JellyfinConnection = {
      url: SERVER_URL,
      accessToken: "private-token",
      jellyfinUserId: USER_ID,
      deviceId: "focus-dock-test",
    }
    const request = new Request(`https://dock.example.com/api/jellyfin/stream/${MOVIE_ID}?audioStreamIndex=2`, {
      headers: { Range: "bytes=0-2" },
    })

    await fetchJellyfinVideo(connection, MOVIE_ID, request)

    const [upstreamUrl] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(String(upstreamUrl)).toContain("audioStreamIndex=2")
  })
})

