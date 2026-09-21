import { createHash } from "node:crypto"
import { z } from "zod"
import { getIntegrationSecret } from "@/lib/integration-secrets"
import {
  jellyfinMoviesApiResponseSchema,
  jellyfinMusicApiResponseSchema,
  jellyfinPlaybackInfoSchema,
  type JellyfinMovie,
  type JellyfinMoviesQuery,
  type JellyfinMusicQuery,
  type JellyfinTrack,
  type JellyfinAlbum,
  type JellyfinPlaybackInfo,
  type JellyfinMediaStream,
} from "@/lib/operations/contracts"
import { OperationFailure, upstreamError } from "@/lib/operations/errors"
import { parseAllowedJellyfinHosts, validateJellyfinUrl } from "@/lib/operations/jellyfin-policy"

const PROVIDER = "jellyfin"
const CLIENT_NAME = "Focus Dock"
const CLIENT_VERSION = "0.1.0"

const authenticationResultSchema = z.object({
  AccessToken: z.string().min(1).nullable().optional(),
  ServerId: z.string().nullable().optional(),
  SessionInfo: z.object({
    UserId: z.string().min(1).nullable().optional(),
  }).passthrough().optional(),
  User: z.object({
    Id: z.string().min(1).nullable().optional(),
    Name: z.string().min(1).nullable().optional(),
  }).passthrough().optional(),
}).passthrough()

const publicSystemInfoSchema = z.object({
  ServerName: z.string().nullable().optional(),
  Version: z.string().nullable().optional(),
}).passthrough()

const upstreamMovieSchema = z.object({
  Id: z.string().min(1),
  Name: z.string().nullable().optional(),
  Overview: z.string().nullable().optional(),
  ProductionYear: z.number().int().nullable().optional(),
  RunTimeTicks: z.number().int().nonnegative().nullable().optional(),
  CommunityRating: z.number().finite().nullable().optional(),
  Genres: z.array(z.string()).nullable().optional(),
  ImageTags: z.record(z.string(), z.string().nullable()).nullable().optional(),
  BackdropImageTags: z.array(z.string()).nullable().optional(),
  UserData: z.object({
    PlayedPercentage: z.number().finite().nullable().optional(),
    PlaybackPositionTicks: z.number().int().nonnegative().optional(),
    Played: z.boolean().optional(),
  }).passthrough().nullable().optional(),
}).passthrough()

const upstreamMovieListSchema = z.object({
  Items: z.array(upstreamMovieSchema).default([]),
  TotalRecordCount: z.number().int().nonnegative().default(0),
  StartIndex: z.number().int().nonnegative().default(0),
}).passthrough()

const upstreamTrackSchema = z.object({
  Id: z.string().min(1),
  Name: z.string().nullable().optional(),
  Artists: z.array(z.string()).nullable().optional(),
  ArtistItems: z.array(z.object({ Id: z.string().optional(), Name: z.string().optional() }).passthrough()).nullable().optional(),
  Album: z.string().nullable().optional(),
  AlbumId: z.string().nullable().optional(),
  ParentId: z.string().nullable().optional(),
  AlbumPrimaryImageTag: z.string().nullable().optional(),
  RunTimeTicks: z.number().int().nonnegative().nullable().optional(),
  IndexNumber: z.number().int().nullable().optional(),
  ParentIndexNumber: z.number().int().nullable().optional(),
  Genres: z.array(z.string()).nullable().optional(),
  ImageTags: z.record(z.string(), z.string().nullable()).nullable().optional(),
  UserData: z.object({
    IsFavorite: z.boolean().optional(),
  }).passthrough().nullable().optional(),
}).passthrough()

const upstreamAlbumSchema = z.object({
  Id: z.string().min(1),
  Name: z.string().nullable().optional(),
  AlbumArtist: z.string().nullable().optional(),
  Artists: z.array(z.string()).nullable().optional(),
  ProductionYear: z.number().int().nullable().optional(),
  ChildCount: z.number().int().nonnegative().nullable().optional(),
  ImageTags: z.record(z.string(), z.string().nullable()).nullable().optional(),
}).passthrough()

const upstreamMusicListSchema = z.object({
  Items: z.array(z.record(z.string(), z.unknown())).default([]),
  TotalRecordCount: z.number().int().nonnegative().default(0),
  StartIndex: z.number().int().nonnegative().default(0),
}).passthrough()

const upstreamMediaStreamSchema = z.object({
  Type: z.string().optional(),
  Index: z.number().int().optional(),
  DisplayTitle: z.string().nullable().optional(),
  Language: z.string().nullable().optional(),
  Codec: z.string().nullable().optional(),
  IsDefault: z.boolean().optional(),
  IsForced: z.boolean().optional(),
  SupportsExternalStream: z.boolean().optional(),
}).passthrough()

const upstreamMediaSourceSchema = z.object({
  Id: z.string().optional(),
  MediaStreams: z.array(upstreamMediaStreamSchema).optional(),
}).passthrough()

const upstreamPlaybackInfoResponseSchema = z.object({
  MediaStreams: z.array(upstreamMediaStreamSchema).optional(),
  MediaSources: z.array(upstreamMediaSourceSchema).optional(),
}).passthrough()


export type JellyfinConnection = {
  url: string
  accessToken: string
  jellyfinUserId: string
  deviceId: string
}

export function createJellyfinDeviceId(focusDockUserId: string) {
  return `focus-dock-${createHash("sha256").update(focusDockUserId).digest("hex").slice(0, 24)}`
}

function authorizationHeader(deviceId: string, token?: string) {
  const fields = [
    `Client="${CLIENT_NAME}"`,
    `Device="Focus Dock Web"`,
    `DeviceId="${deviceId}"`,
    `Version="${CLIENT_VERSION}"`,
  ]
  if (token) fields.push(`Token="${token}"`)
  return `MediaBrowser ${fields.join(", ")}`
}

function jellyfinFailure(status: number, operation: string) {
  if ((status === 401 || status === 403) && operation === "Autenticação no Jellyfin") {
    return new OperationFailure({
      code: "JELLYFIN_INVALID_CREDENTIALS",
      category: "authorization",
      message: "Usuário ou senha inválidos no Jellyfin",
      hint: "Use uma conta do Jellyfin com acesso à biblioteca de filmes.",
      retryable: false,
    })
  }
  if (status === 401 || status === 403) {
    return new OperationFailure({
      code: "JELLYFIN_AUTH_REQUIRED",
      category: "authorization",
      message: "Conecte novamente sua conta do Jellyfin",
      retryable: false,
    })
  }
  return new OperationFailure(upstreamError(
    status === 429 ? "JELLYFIN_RATE_LIMITED" : "JELLYFIN_UPSTREAM_FAILED",
    `${operation} falhou`,
    { retryable: status === 429 || status >= 500 },
  ))
}

function validatedBaseUrl(value: string) {
  const result = validateJellyfinUrl(value, parseAllowedJellyfinHosts(process.env.JELLYFIN_ALLOWED_HOSTS))
  if (!result.ok) throw new OperationFailure(result.error)
  return result.value
}

function buildUrl(baseUrl: string, path: string) {
  return new URL(path.replace(/^\//, ""), `${baseUrl}/`)
}

async function jellyfinFetch(
  baseUrl: string,
  path: string,
  deviceId: string,
  accessToken?: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers)
  if (!headers.has("Accept")) headers.set("Accept", "application/json")
  headers.set("Authorization", authorizationHeader(deviceId, accessToken))
  const response = await fetch(buildUrl(validatedBaseUrl(baseUrl), path), {
    ...init,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(15_000),
  })
  return response
}

export async function authenticateJellyfin(
  focusDockUserId: string,
  url: string,
  username: string,
  password: string,
) {
  const baseUrl = validatedBaseUrl(url)
  const deviceId = createJellyfinDeviceId(focusDockUserId)
  const response = await jellyfinFetch(baseUrl, "/Users/AuthenticateByName", deviceId, undefined, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ Username: username, Pw: password }),
  })
  if (!response.ok) throw jellyfinFailure(response.status, "Autenticação no Jellyfin")

  const parsed = authenticationResultSchema.safeParse(await response.json())
  const accessToken = parsed.success ? parsed.data.AccessToken : null
  const jellyfinUserId = parsed.success
    ? parsed.data.User?.Id ?? parsed.data.SessionInfo?.UserId ?? null
    : null
  if (!parsed.success || !accessToken || !jellyfinUserId) {
    throw new OperationFailure(upstreamError("JELLYFIN_RESPONSE_INVALID", "O Jellyfin retornou uma autenticação inválida", { retryable: false }))
  }

  const infoResponse = await jellyfinFetch(baseUrl, "/System/Info/Public", deviceId)
  const info = infoResponse.ok ? publicSystemInfoSchema.safeParse(await infoResponse.json()) : null

  return {
    url: baseUrl,
    accessToken,
    jellyfinUserId,
    displayName: parsed.data.User?.Name?.trim() || username.trim(),
    serverId: parsed.data.ServerId ?? null,
    serverName: info?.success ? info.data.ServerName ?? null : null,
    serverVersion: info?.success ? info.data.Version ?? null : null,
    deviceId,
  }
}

export async function getJellyfinConnection(focusDockUserId: string): Promise<JellyfinConnection | null> {
  const [url, accessToken, jellyfinUserId] = await Promise.all([
    getIntegrationSecret(focusDockUserId, PROVIDER, "url"),
    getIntegrationSecret(focusDockUserId, PROVIDER, "access_token"),
    getIntegrationSecret(focusDockUserId, PROVIDER, "user_id"),
  ])
  if (!url || !accessToken || !jellyfinUserId) return null
  return { url: validatedBaseUrl(url), accessToken, jellyfinUserId, deviceId: createJellyfinDeviceId(focusDockUserId) }
}

export async function fetchJellyfinMovies(
  connection: JellyfinConnection,
  options: JellyfinMoviesQuery,
) {
  const query = new URLSearchParams({
    userId: connection.jellyfinUserId,
    recursive: "true",
    includeItemTypes: "Movie",
    fields: "Overview,Genres",
    enableUserData: "true",
    enableImages: "true",
    imageTypeLimit: "1",
    startIndex: String(options.startIndex),
    limit: String(options.limit),
    sortBy: options.mode === "az" ? "SortName" : options.mode === "resume" ? "DatePlayed" : "DateCreated",
    sortOrder: options.mode === "az" ? "Ascending" : "Descending",
  })
  if (options.mode === "resume") query.set("filters", "IsResumable")
  if (options.search) query.set("searchTerm", options.search)
  if (options.genre) query.set("genres", options.genre)
  if (options.year) query.set("years", String(options.year))

  const response = await jellyfinFetch(connection.url, `/Items?${query}`, connection.deviceId, connection.accessToken)
  if (!response.ok) throw jellyfinFailure(response.status, "Consulta de filmes do Jellyfin")
  const parsed = upstreamMovieListSchema.safeParse(await response.json())
  if (!parsed.success) {
    throw new OperationFailure(upstreamError("JELLYFIN_RESPONSE_INVALID", "O Jellyfin retornou um catálogo inválido", { retryable: false }))
  }

  const items: JellyfinMovie[] = parsed.data.Items.map((movie) => {
    const positionTicks = movie.UserData?.PlaybackPositionTicks ?? 0
    const calculatedProgress = movie.RunTimeTicks && movie.RunTimeTicks > 0
      ? (positionTicks / movie.RunTimeTicks) * 100
      : 0
    const progressPercent = Math.max(0, Math.min(100, movie.UserData?.PlayedPercentage ?? calculatedProgress))
    return {
      id: movie.Id,
      name: movie.Name?.trim() || "Filme sem título",
      overview: movie.Overview?.trim() || "Sinopse não disponível.",
      year: movie.ProductionYear ?? null,
      runtimeMinutes: movie.RunTimeTicks ? Math.round(movie.RunTimeTicks / 600_000_000) : null,
      rating: movie.CommunityRating ?? null,
      genres: movie.Genres ?? [],
      progressPercent,
      playbackPositionTicks: positionTicks,
      played: movie.UserData?.Played ?? false,
      imageUrl: movie.ImageTags?.Primary ? `/api/jellyfin/image/${movie.Id}?type=Primary` : null,
      backdropUrl: movie.BackdropImageTags?.[0] ? `/api/jellyfin/image/${movie.Id}?type=Backdrop` : null,
    }
  })

  return jellyfinMoviesApiResponseSchema.parse({
    connected: true,
    mode: options.mode,
    startIndex: parsed.data.StartIndex,
    totalCount: parsed.data.TotalRecordCount,
    items,
  })
}

export async function fetchJellyfinMusic(
  connection: JellyfinConnection,
  options: JellyfinMusicQuery,
) {
  const query = new URLSearchParams({
    userId: connection.jellyfinUserId,
    enableUserData: "true",
    enableImages: "true",
    imageTypeLimit: "1",
    startIndex: String(options.startIndex),
    limit: String(options.limit),
  })

  if (options.search) {
    query.set("searchTerm", options.search)
  }

  if (options.genre) {
    query.set("genres", options.genre)
  }

  if (options.year) {
    query.set("years", String(options.year))
  }

  if (options.mode === "albums") {
    query.set("recursive", "true")
    query.set("includeItemTypes", "MusicAlbum")
    query.set("sortBy", "SortName")
    query.set("sortOrder", "Ascending")
  } else if (options.mode === "album-tracks") {
    if (options.albumId) {
      query.set("parentId", options.albumId)
    }
    query.set("recursive", "true")
    query.set("includeItemTypes", "Audio")
    query.set("sortBy", "ParentIndexNumber,IndexNumber,SortName")
    query.set("sortOrder", "Ascending")
    query.set("fields", "Genres,Artists,ArtistItems,AlbumArtist,Album,AlbumId,ParentId,ParentIndexNumber,IndexNumber,RunTimeTicks")
  } else if (options.mode === "tracks") {
    query.set("recursive", "true")
    query.set("includeItemTypes", "Audio")
    query.set("sortBy", "SortName")
    query.set("sortOrder", "Ascending")
    query.set("fields", "Genres,Artists,ArtistItems,AlbumArtist,Album,AlbumId,ParentId,ParentIndexNumber,IndexNumber,RunTimeTicks")
  } else {
    // "recent" mode (default)
    query.set("recursive", "true")
    query.set("includeItemTypes", "Audio")
    query.set("sortBy", "DateCreated")
    query.set("sortOrder", "Descending")
    query.set("fields", "Genres,Artists,ArtistItems,AlbumArtist,Album,AlbumId,ParentId,ParentIndexNumber,IndexNumber,RunTimeTicks")
  }

  const response = await jellyfinFetch(connection.url, `/Items?${query}`, connection.deviceId, connection.accessToken)
  if (!response.ok) throw jellyfinFailure(response.status, "Consulta de músicas do Jellyfin")

  const json = await response.json()
  const parsed = upstreamMusicListSchema.safeParse(json)
  if (!parsed.success) {
    throw new OperationFailure(upstreamError("JELLYFIN_RESPONSE_INVALID", "O Jellyfin retornou uma biblioteca de música inválida", { retryable: false }))
  }

  const tracks: JellyfinTrack[] = []
  const albums: JellyfinAlbum[] = []

  if (options.mode === "albums") {
    for (const item of parsed.data.Items) {
      const album = upstreamAlbumSchema.safeParse(item)
      if (album.success) {
        const d = album.data
        const artist = d.AlbumArtist?.trim() || d.Artists?.[0]?.trim() || null
        albums.push({
          id: d.Id,
          name: d.Name?.trim() || "Álbum sem título",
          artistName: artist,
          year: d.ProductionYear ?? null,
          songCount: d.ChildCount ?? null,
          imageUrl: d.ImageTags?.Primary ? `/api/jellyfin/image/${d.Id}?type=Primary` : null,
        })
      }
    }
  } else {
    for (const item of parsed.data.Items) {
      const track = upstreamTrackSchema.safeParse(item)
      if (track.success) {
        const d = track.data
        const artists = (d.Artists && d.Artists.length > 0)
          ? d.Artists.map((a) => a.trim()).filter(Boolean)
          : (d.ArtistItems && d.ArtistItems.length > 0)
            ? d.ArtistItems.map((a) => a.Name?.trim() || "").filter(Boolean)
            : []
        const artistName = artists.join(", ") || "Artista Desconhecido"
        const durationMs = d.RunTimeTicks ? Math.round(d.RunTimeTicks / 10_000) : 0
        const resolvedAlbumId = d.AlbumId || d.ParentId || null
        const imageId = d.ImageTags?.Primary ? d.Id : resolvedAlbumId
        const imageUrl = imageId ? `/api/jellyfin/image/${imageId}?type=Primary` : null

        tracks.push({
          id: d.Id,
          name: d.Name?.trim() || "Faixa sem título",
          artistName,
          artists,
          album: d.Album?.trim() || null,
          albumId: resolvedAlbumId,
          durationMs,
          trackNumber: d.IndexNumber ?? null,
          discNumber: d.ParentIndexNumber ?? null,
          genres: d.Genres ?? [],
          imageUrl,
          isFavorite: Boolean(d.UserData?.IsFavorite),
        })
      }
    }
  }

  return jellyfinMusicApiResponseSchema.parse({
    connected: true,
    mode: options.mode,
    startIndex: parsed.data.StartIndex,
    totalCount: parsed.data.TotalRecordCount,
    tracks,
    albums,
  })
}

export async function fetchJellyfinMusicFilters(connection: JellyfinConnection) {
  const [genresRes, yearsRes] = await Promise.all([
    jellyfinFetch(
      connection.url,
      `/MusicGenres?userId=${encodeURIComponent(connection.jellyfinUserId)}&sortBy=SortName&sortOrder=Ascending`,
      connection.deviceId,
      connection.accessToken,
    ).catch(() => null),
    jellyfinFetch(
      connection.url,
      `/Years?userId=${encodeURIComponent(connection.jellyfinUserId)}&includeItemTypes=Audio,MusicAlbum&sortBy=SortName&sortOrder=Descending`,
      connection.deviceId,
      connection.accessToken,
    ).catch(() => null),
  ])

  let genres: string[] = []
  if (genresRes?.ok) {
    const data = (await genresRes.json().catch(() => null)) as { Items?: Array<{ Name?: string }> } | null
    if (Array.isArray(data?.Items)) {
      genres = data.Items.map((g) => g.Name?.trim() || "").filter(Boolean)
    }
  }

  let years: number[] = []
  if (yearsRes?.ok) {
    const data = (await yearsRes.json().catch(() => null)) as { Items?: Array<{ Name?: string }> } | null
    if (Array.isArray(data?.Items)) {
      years = data.Items
        .map((y) => parseInt(y.Name?.trim() || "", 10))
        .filter((y) => !isNaN(y) && y >= 1800 && y <= 2100)
        .sort((a, b) => b - a)
    }
  }

  return { genres, years }
}

export async function fetchJellyfinMovieFilters(connection: JellyfinConnection) {
  const [genresRes, yearsRes] = await Promise.all([
    jellyfinFetch(
      connection.url,
      `/Genres?userId=${encodeURIComponent(connection.jellyfinUserId)}&includeItemTypes=Movie&sortBy=SortName&sortOrder=Ascending`,
      connection.deviceId,
      connection.accessToken,
    ).catch(() => null),
    jellyfinFetch(
      connection.url,
      `/Years?userId=${encodeURIComponent(connection.jellyfinUserId)}&includeItemTypes=Movie&sortBy=SortName&sortOrder=Descending`,
      connection.deviceId,
      connection.accessToken,
    ).catch(() => null),
  ])

  let genres: string[] = []
  if (genresRes?.ok) {
    const data = (await genresRes.json().catch(() => null)) as { Items?: Array<{ Name?: string }> } | null
    if (Array.isArray(data?.Items)) {
      genres = data.Items.map((g) => g.Name?.trim() || "").filter(Boolean)
    }
  }

  let years: number[] = []
  if (yearsRes?.ok) {
    const data = (await yearsRes.json().catch(() => null)) as { Items?: Array<{ Name?: string }> } | null
    if (Array.isArray(data?.Items)) {
      years = data.Items
        .map((y) => parseInt(y.Name?.trim() || "", 10))
        .filter((y) => !isNaN(y) && y >= 1800 && y <= 2100)
        .sort((a, b) => b - a)
    }
  }

  return { genres, years }
}

export async function fetchJellyfinImage(connection: JellyfinConnection, itemId: string, type: "Primary" | "Backdrop") {
  const query = new URLSearchParams({
    maxWidth: type === "Primary" ? "400" : "1280",
    quality: "85",
  })
  const response = await jellyfinFetch(
    connection.url,
    `/Items/${encodeURIComponent(itemId)}/Images/${type}?${query}`,
    connection.deviceId,
    connection.accessToken,
    { headers: { Accept: "image/avif,image/webp,image/*" } },
  )
  if (!response.ok) throw jellyfinFailure(response.status, "Imagem do Jellyfin")
  return response
}

export async function fetchJellyfinVideo(connection: JellyfinConnection, itemId: string, request: Request) {
  const url = new URL(request.url)
  const audioStreamIndex = url.searchParams.get("audioStreamIndex")

  const query = new URLSearchParams({
    static: "false",
    container: "mp4",
    videoCodec: "h264",
    audioCodec: "aac",
    maxWidth: "1280",
    maxHeight: "720",
    videoBitRate: "4000000",
    audioBitRate: "192000",
    maxAudioChannels: "2",
    enableAutoStreamCopy: "true",
    allowVideoStreamCopy: "true",
    allowAudioStreamCopy: "true",
    requireAvc: "true",
  })
  if (audioStreamIndex) {
    query.set("audioStreamIndex", audioStreamIndex)
  }

  const headers = new Headers({ Accept: "video/mp4,video/*" })
  const range = request.headers.get("range")
  if (range) headers.set("Range", range)

  const response = await jellyfinFetch(
    connection.url,
    `/Videos/${encodeURIComponent(itemId)}/stream.mp4?${query}`,
    connection.deviceId,
    connection.accessToken,
    { method: request.method, headers, signal: request.signal },
  )
  if (!response.ok && response.status !== 206) throw jellyfinFailure(response.status, "Reprodução do Jellyfin")
  return response
}

export async function fetchJellyfinPlaybackInfo(connection: JellyfinConnection, itemId: string): Promise<JellyfinPlaybackInfo> {
  const query = new URLSearchParams({
    fields: "MediaStreams,MediaSources",
  })
  const response = await jellyfinFetch(
    connection.url,
    `/Users/${encodeURIComponent(connection.jellyfinUserId)}/Items/${encodeURIComponent(itemId)}?${query}`,
    connection.deviceId,
    connection.accessToken,
  )
  if (!response.ok) throw jellyfinFailure(response.status, "Informações de reprodução do Jellyfin")

  const json = await response.json()
  const parsed = upstreamPlaybackInfoResponseSchema.safeParse(json)
  const source = parsed.success ? parsed.data.MediaSources?.[0] : undefined
  const rawStreams = (parsed.success && parsed.data.MediaStreams && parsed.data.MediaStreams.length > 0)
    ? parsed.data.MediaStreams
    : source?.MediaStreams

  const audioStreams: JellyfinMediaStream[] = []
  const subtitleStreams: JellyfinMediaStream[] = []

  if (rawStreams) {
    for (const stream of rawStreams) {
      if (typeof stream.Index !== "number") continue
      if (stream.Type === "Audio") {
        audioStreams.push({
          index: stream.Index,
          type: "Audio",
          displayTitle: stream.DisplayTitle ?? stream.Language ?? `Áudio #${stream.Index}`,
          language: stream.Language ?? null,
          codec: stream.Codec ?? null,
          isDefault: Boolean(stream.IsDefault),
          isForced: Boolean(stream.IsForced),
        })
      } else if (stream.Type === "Subtitle") {
        subtitleStreams.push({
          index: stream.Index,
          type: "Subtitle",
          displayTitle: stream.DisplayTitle ?? stream.Language ?? `Legenda #${stream.Index}`,
          language: stream.Language ?? null,
          codec: stream.Codec ?? null,
          isDefault: Boolean(stream.IsDefault),
          isForced: Boolean(stream.IsForced),
          supportsExternalStream: stream.SupportsExternalStream ?? undefined,
        })
      }
    }
  }

  return jellyfinPlaybackInfoSchema.parse({
    mediaSourceId: source?.Id ?? null,
    audioStreams,
    subtitleStreams,
  })
}

export async function fetchJellyfinSubtitle(
  connection: JellyfinConnection,
  itemId: string,
  index: number,
  mediaSourceId?: string,
) {
  const path = mediaSourceId
    ? `/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${encodeURIComponent(index)}/Stream.vtt`
    : `/Videos/${encodeURIComponent(itemId)}/Subtitles/${encodeURIComponent(index)}/0/Stream.vtt`

  const response = await jellyfinFetch(
    connection.url,
    path,
    connection.deviceId,
    connection.accessToken,
    { headers: { Accept: "text/vtt,text/plain,*/*" } },
  )
  if (!response.ok) throw jellyfinFailure(response.status, "Legendas do Jellyfin")
  return response
}

export async function fetchJellyfinAudio(connection: JellyfinConnection, itemId: string, request: Request) {
  const query = new URLSearchParams({
    UserId: connection.jellyfinUserId,
    DeviceId: connection.deviceId,
    Container: "opus,mp3,aac,m4a,flac,webma,webm,wav,ogg",
    TranscodingContainer: "mp3",
    TranscodingProtocol: "http",
    AudioCodec: "mp3",
    MaxStreamingBitrate: "32000000",
    EnableRemoteMedia: "true",
  })
  const headers = new Headers({ Accept: "audio/*" })
  const range = request.headers.get("range")
  if (range) headers.set("Range", range)

  const response = await jellyfinFetch(
    connection.url,
    `/Audio/${encodeURIComponent(itemId)}/universal?${query}`,
    connection.deviceId,
    connection.accessToken,
    { method: request.method, headers, signal: request.signal },
  )
  if (!response.ok && response.status !== 206) throw jellyfinFailure(response.status, "Reprodução de áudio do Jellyfin")
  return response
}

export async function reportJellyfinPlayback(
  connection: JellyfinConnection,
  event: "start" | "progress" | "stop",
  itemId: string,
  positionTicks: number,
  paused: boolean,
  muted: boolean,
) {
  const path = event === "start"
    ? "/Sessions/Playing"
    : event === "progress"
      ? "/Sessions/Playing/Progress"
      : "/Sessions/Playing/Stopped"
  const body = event === "stop"
    ? { ItemId: itemId, PositionTicks: positionTicks, Failed: false }
    : { ItemId: itemId, PositionTicks: positionTicks, CanSeek: true, IsPaused: paused, IsMuted: muted, PlayMethod: "Transcode" }
  const response = await jellyfinFetch(connection.url, path, connection.deviceId, connection.accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw jellyfinFailure(response.status, "Atualização do progresso no Jellyfin")
}

export async function logoutJellyfin(connection: JellyfinConnection) {
  const response = await jellyfinFetch(connection.url, "/Sessions/Logout", connection.deviceId, connection.accessToken, {
    method: "POST",
  })
  if (!response.ok) throw jellyfinFailure(response.status, "Desconexão do Jellyfin")
}

export function requireJellyfinConnection(connection: JellyfinConnection | null): JellyfinConnection {
  if (!connection) throw new OperationFailure({
    code: "JELLYFIN_AUTH_REQUIRED",
    category: "authorization",
    message: "Conecte sua conta do Jellyfin nas configurações",
    retryable: false,
  })
  return connection
}
