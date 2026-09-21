import { z } from "zod"
import { DOCK_ACCENT_IDS, DOCK_LAYOUT_IDS, DOCK_THEME_IDS } from "@/lib/dock-theme"
import { DOCK_PANEL_IDS } from "@/lib/dock-panels"
import { operationErrorSchema } from "@/lib/operations/errors"

const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:mm")
const entityIdSchema = z.string().trim().regex(/^[a-z0-9_]+\.[a-z0-9_]+$/, "Invalid Home Assistant entity id")

export const userProfileSchema = z.object({
  weatherLat: z.number().finite().min(-90).max(90),
  weatherLon: z.number().finite().min(-180).max(180),
  weatherTimezone: z.string().trim().min(1).max(100),
  weatherLocation: z.string().trim().min(1).max(120),
  googleCalendarIds: z.array(z.string().trim().min(1).max(512)).max(50),
  googleCalendarTimezone: z.string().trim().min(1).max(100),
  homeAssistantEntityIds: z.array(entityIdSchema).max(100),
  nightModeEnabled: z.boolean(),
  nightModeStart: clockTimeSchema,
  nightModeEnd: clockTimeSchema,
  productivityAlertPreference: z.enum(["visual", "visual-vibration", "visual-sound"]),
  productivityNotificationEnabled: z.boolean(),
  pomodoroFocusSeconds: z.number().int().min(60).max(24 * 60 * 60),
  pomodoroShortBreakSeconds: z.number().int().min(60).max(24 * 60 * 60),
  pomodoroLongBreakSeconds: z.number().int().min(60).max(24 * 60 * 60),
  themePreset: z.enum(DOCK_THEME_IDS),
  accentPreset: z.enum(DOCK_ACCENT_IDS),
  layoutPreset: z.enum(DOCK_LAYOUT_IDS),
  dockPanelOrder: z.array(z.enum(DOCK_PANEL_IDS)).length(DOCK_PANEL_IDS.length),
  dockHiddenPanelIds: z.array(z.enum(DOCK_PANEL_IDS)).max(DOCK_PANEL_IDS.length),
  dockInitialPanelId: z.enum(DOCK_PANEL_IDS),
  dockAutoRotate: z.boolean(),
  primaryClockLabel: z.string().trim().min(1).max(80),
  primaryClockTimezone: z.string().trim().min(1).max(100),
  secondaryClocks: z.array(z.object({
    label: z.string().trim().min(1).max(80),
    timezone: z.string().trim().min(1).max(100),
  }).strict()).max(2),
}).strict()

export const userProfilePatchSchema = userProfileSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one profile field is required" },
)

export type UserProfile = z.infer<typeof userProfileSchema>
export type UserProfilePatch = z.infer<typeof userProfilePatchSchema>

export const homeAssistantSettingsSchema = z.object({
  url: z.string().trim().min(1).max(2048).optional(),
  token: z.string().trim().min(1).max(8192).optional(),
  entityIds: z.array(entityIdSchema).max(100).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "At least one Home Assistant setting is required",
})

export const homeAssistantColorCommandSchema = z.object({
  colorTempKelvin: z.number().finite().min(2000).max(6500).optional(),
  hsColor: z.tuple([
    z.number().finite().min(0).max(360),
    z.number().finite().min(0).max(100),
  ]).optional(),
}).strict()

export const homeAssistantServiceInputSchema = z.object({
  entityId: entityIdSchema,
  action: z.enum(["toggle", "turn_on", "turn_off", "open_cover", "close_cover", "stop_cover"]),
  brightness: z.number().finite().min(0).max(100).optional(),
  color: homeAssistantColorCommandSchema.optional(),
}).strict()

export type HomeAssistantServiceInput = z.infer<typeof homeAssistantServiceInputSchema>

const homeAssistantEntitySchema = z.object({
  entityId: z.string(),
  domain: z.string(),
  name: z.string(),
  state: z.string(),
  deviceClass: z.string().nullable(),
  unit: z.string().nullable(),
  brightness: z.number().nullable(),
  supportsBrightness: z.boolean(),
  supportsColor: z.boolean(),
  controllable: z.boolean(),
}).strict()

export const homeAssistantEntityCatalogApiResponseSchema = z.object({
  entities: z.array(homeAssistantEntitySchema),
  configured: z.boolean().optional(),
}).passthrough()

export type HomeAssistantEntityCatalogEntry = z.infer<typeof homeAssistantEntitySchema>

export const homeAssistantIntegrationStatusSchema = z.object({
  configured: z.boolean(),
  hasUrl: z.boolean(),
  hasToken: z.boolean(),
  entityIds: z.array(entityIdSchema),
}).strict()

export const openAiSettingsSchema = z.object({
  apiKey: z.string().trim().min(1).max(512),
}).strict()

export const financeLoginInputSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(1024),
}).strict()

export const jellyfinLoginInputSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  username: z.string().trim().min(1).max(256),
  password: z.string().max(1024),
}).strict()

export const jellyfinIntegrationStatusSchema = z.object({
  connected: z.boolean(),
  url: z.string().nullable(),
  displayName: z.string().nullable(),
  serverName: z.string().nullable(),
  serverVersion: z.string().nullable(),
}).strict()

export type JellyfinIntegrationStatus = z.infer<typeof jellyfinIntegrationStatusSchema>

export const jellyfinMoviesQuerySchema = z.object({
  mode: z.enum(["recent", "resume", "az"]).default("recent"),
  genre: z.string().trim().max(128).optional(),
  year: z.coerce.number().int().min(1800).max(2100).optional(),
  search: z.string().trim().max(120).default(""),
  startIndex: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(20).default(5),
}).strict()

export type JellyfinMoviesQuery = z.infer<typeof jellyfinMoviesQuerySchema>

export const jellyfinMovieFiltersApiResponseSchema = z.object({
  genres: z.array(z.string()).default([]),
  years: z.array(z.number().int()).default([]),
}).strict()

export type JellyfinMovieFiltersApiResponse = z.infer<typeof jellyfinMovieFiltersApiResponseSchema>

export const jellyfinMovieSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  overview: z.string(),
  year: z.number().int().nullable(),
  runtimeMinutes: z.number().int().nonnegative().nullable(),
  rating: z.number().finite().nullable(),
  genres: z.array(z.string()),
  progressPercent: z.number().finite().min(0).max(100),
  playbackPositionTicks: z.number().int().nonnegative(),
  played: z.boolean(),
  imageUrl: z.string().nullable(),
  backdropUrl: z.string().nullable(),
}).strict()

export const jellyfinMoviesApiResponseSchema = z.object({
  connected: z.boolean(),
  mode: z.enum(["recent", "resume", "az"]),
  startIndex: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  items: z.array(jellyfinMovieSchema),
}).strict()

export const jellyfinPlaybackEventSchema = z.object({
  event: z.enum(["start", "progress", "stop"]),
  itemId: z.string().min(1),
  positionTicks: z.number().int().nonnegative(),
  paused: z.boolean().default(false),
  muted: z.boolean().default(false),
}).strict()

export const jellyfinMediaStreamSchema = z.object({
  index: z.number().int(),
  type: z.enum(["Audio", "Subtitle", "Video"]),
  displayTitle: z.string(),
  language: z.string().nullable().optional(),
  codec: z.string().nullable().optional(),
  isDefault: z.boolean().default(false),
  isForced: z.boolean().default(false),
  supportsExternalStream: z.boolean().optional(),
}).strict()

export type JellyfinMediaStream = z.infer<typeof jellyfinMediaStreamSchema>

export const jellyfinPlaybackInfoSchema = z.object({
  mediaSourceId: z.string().nullable().optional(),
  audioStreams: z.array(jellyfinMediaStreamSchema).default([]),
  subtitleStreams: z.array(jellyfinMediaStreamSchema).default([]),
}).strict()

export type JellyfinPlaybackInfo = z.infer<typeof jellyfinPlaybackInfoSchema>

export type JellyfinMovie = z.infer<typeof jellyfinMovieSchema>

export const jellyfinTrackSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  artistName: z.string(),
  artists: z.array(z.string()),
  album: z.string().nullable(),
  albumId: z.string().nullable(),
  durationMs: z.number().int().nonnegative(),
  trackNumber: z.number().int().nullable(),
  discNumber: z.number().int().nullable(),
  genres: z.array(z.string()),
  imageUrl: z.string().nullable(),
  isFavorite: z.boolean().default(false),
}).strict()

export type JellyfinTrack = z.infer<typeof jellyfinTrackSchema>

export const jellyfinAlbumSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  artistName: z.string().nullable(),
  year: z.number().int().nullable(),
  songCount: z.number().int().nonnegative().nullable(),
  imageUrl: z.string().nullable(),
}).strict()

export type JellyfinAlbum = z.infer<typeof jellyfinAlbumSchema>

export const jellyfinMusicQuerySchema = z.object({
  mode: z.enum(["recent", "tracks", "albums", "album-tracks"]).default("recent"),
  albumId: z.string().trim().max(128).optional(),
  genre: z.string().trim().max(128).optional(),
  year: z.coerce.number().int().min(1800).max(2100).optional(),
  search: z.string().trim().max(120).default(""),
  startIndex: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

export type JellyfinMusicQuery = z.infer<typeof jellyfinMusicQuerySchema>

export const jellyfinMusicApiResponseSchema = z.object({
  connected: z.boolean(),
  mode: z.enum(["recent", "tracks", "albums", "album-tracks"]),
  startIndex: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  tracks: z.array(jellyfinTrackSchema).default([]),
  albums: z.array(jellyfinAlbumSchema).default([]),
}).strict()

export type JellyfinMusicApiResponse = z.infer<typeof jellyfinMusicApiResponseSchema>

export const jellyfinMusicFiltersApiResponseSchema = z.object({
  genres: z.array(z.string()).default([]),
  years: z.array(z.number().int()).default([]),
}).strict()

export type JellyfinMusicFiltersApiResponse = z.infer<typeof jellyfinMusicFiltersApiResponseSchema>

export const financeAuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string().optional(),
  role: z.string(),
}).passthrough()

export const financeAuthUserResponseSchema = z.object({
  user: financeAuthUserSchema,
}).passthrough()

export type FinanceAuthUser = z.infer<typeof financeAuthUserSchema>

const isoDateTimeSchema = z.string().refine((value) => Number.isFinite(Date.parse(value)), "Invalid date-time")
export const calendarEventsQuerySchema = z.object({
  timeMin: isoDateTimeSchema,
  timeMax: isoDateTimeSchema,
  calendarIds: z.array(z.string().trim().min(1).max(512)).max(50),
}).strict().refine((value) => Date.parse(value.timeMin) < Date.parse(value.timeMax), {
  path: ["timeMax"],
  message: "timeMax must be after timeMin",
})

export const spotifyControlInputSchema = z.object({
  action: z.enum(["play", "pause", "next", "previous", "shuffle", "repeat", "volume", "transfer", "play-context"]),
  state: z.boolean().optional(),
  repeatState: z.enum(["track", "context", "off"]).optional(),
  volumePercent: z.number().finite().min(0).max(100).optional(),
  deviceId: z.string().trim().min(1).max(512).optional(),
  play: z.boolean().optional(),
  contextUri: z.string().trim().regex(/^spotify:playlist:[A-Za-z0-9]+$/).optional(),
}).strict().superRefine((value, context) => {
  if (value.action === "repeat" && value.repeatState === undefined) {
    context.addIssue({ code: "custom", path: ["repeatState"], message: "repeatState is required" })
  }
  if (value.action === "volume" && value.volumePercent === undefined) {
    context.addIssue({ code: "custom", path: ["volumePercent"], message: "volumePercent is required" })
  }
  if (value.action === "transfer" && value.deviceId === undefined) {
    context.addIssue({ code: "custom", path: ["deviceId"], message: "deviceId is required" })
  }
  if (value.action === "play-context" && value.contextUri === undefined) {
    context.addIssue({ code: "custom", path: ["contextUri"], message: "contextUri is required" })
  }
})

export type SpotifyControlInput = z.infer<typeof spotifyControlInputSchema>

export const realtimeToolArgumentsSchema = z.record(z.string(), z.unknown())

export const realtimeSpotifyControlInputSchema = z.object({
  action: z.enum(["play", "pause", "next", "previous"]),
}).strict()

export const realtimeProductivityControlInputSchema = z.object({
  target: z.enum(["pomodoro", "timer", "stopwatch"]),
  action: z.enum(["start", "pause", "reset"]),
  minutes: z.number().finite().int().min(1).max(180).optional(),
}).strict()

export const realtimeSpotifyPlayContentInputSchema = z.object({
  query: z.string().trim().min(1).max(256),
  type: z.enum(["track", "album", "artist", "playlist"]).default("playlist"),
}).strict()

export const realtimeHomeAssistantControlInputSchema = z.object({
  entityId: z.string().trim().min(1).max(256),
  action: z.enum(["turn_on", "turn_off", "toggle", "set_brightness", "open_cover", "close_cover", "stop_cover"]),
  brightness: z.number().finite().min(0).max(100).optional(),
}).strict()

export const realtimeWindyOverlayInputSchema = z.object({
  overlay: z.enum(["rain", "wind", "temp", "radar", "clouds"]),
}).strict()

export const realtimeNavigateDockInputSchema = z.object({
  panel: z.enum(["today", "weather", "productivity", "calendar", "home", "finance", "media", "windy", "night", "tasks"]),
}).strict()

export const realtimeToggleNightDockInputSchema = z.object({
  enabled: z.boolean().optional(),
}).strict()

export const liveSessionRequestSchema = z.object({
  sdp: z.string().min(1),
}).strict()

export const liveSessionResponseSchema = z.object({
  configured: z.boolean(),
  model: z.string(),
  backendModel: z.string(),
  voice: z.string(),
  sessionId: z.string().optional(),
  sdp: z.string().optional(),
  mock: z.boolean().optional(),
  error: z.string().optional(),
  operationError: operationErrorSchema.optional(),
}).strict()

export type LiveSessionResponse = z.infer<typeof liveSessionResponseSchema>

export const realtimeToolResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), data: z.unknown() }).strict(),
  z.object({ ok: z.literal(false), error: z.string(), operationError: operationErrorSchema }).strict(),
])

export type RealtimeToolResult = z.infer<typeof realtimeToolResultSchema>

export const weatherApiResponseSchema = z.object({
  location: z.string(), temp: z.number(), high: z.number(), low: z.number(), description: z.string(), condition: z.string(),
  forecast: z.array(z.object({ day: z.string(), date: z.string(), low: z.number(), high: z.number(), condition: z.string() }).passthrough()),
  mock: z.boolean().optional(),
}).passthrough()

export const calendarEventsApiResponseSchema = z.object({
  events: z.array(z.object({
    id: z.string(), title: z.string(), date: z.string(), time: z.string(), startDateTime: z.string().nullable(),
    endDateTime: z.string().nullable(), isAllDay: z.boolean(),
  }).passthrough()).optional(),
  mock: z.boolean().optional(),
}).passthrough()

export const googleTasksPatchSchema = z.object({
  taskListId: z.string().trim().min(1).max(512),
  taskId: z.string().trim().min(1).max(512),
  completed: z.boolean(),
}).strict()

export const googleTasksPostSchema = z.object({
  taskListId: z.string().trim().min(1).max(512).optional(),
  title: z.string().trim().min(1).max(1024),
  notes: z.string().trim().max(4096).optional(),
  due: z.string().datetime({ offset: true }).optional(),
}).strict()

export const realtimeGetTasksInputSchema = z.object({
  filter: z.enum(["today", "upcoming", "nodate", "all"]).optional(),
}).strict()

export const realtimeCreateTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(1024),
  due: z.string().datetime({ offset: true }).optional(),
  taskListId: z.string().trim().min(1).max(512).optional(),
}).strict()

export const googleTasksApiResponseSchema = z.object({
  taskLists: z.array(z.object({
    id: z.string(),
    title: z.string(),
  }).passthrough()).optional(),
  tasks: z.array(z.object({
    id: z.string(),
    taskListId: z.string(),
    taskListTitle: z.string(),
    title: z.string(),
    notes: z.string().nullable(),
    due: z.string().nullable(),
    completed: z.boolean(),
    updated: z.string().nullable(),
  }).passthrough()).optional(),
  tasksAuthRequired: z.boolean().optional(),
  mock: z.boolean().optional(),
}).passthrough()

export const spotifyStatusApiResponseSchema = z.object({
  mock: z.boolean().optional(), isPlaying: z.boolean().optional(), track: z.unknown().optional(), artist: z.unknown().optional(),
  album: z.unknown().optional(), deviceName: z.unknown().optional(), deviceType: z.unknown().optional(), volumePercent: z.unknown().optional(),
  shuffle: z.boolean().optional(), repeat: z.unknown().optional(),
}).passthrough()

export const homeAssistantEntitiesApiResponseSchema = z.object({
  entities: z.array(z.object({
    entityId: z.string(), domain: z.string(), name: z.string(), state: z.string(), deviceClass: z.string().nullable(), unit: z.string().nullable(), brightness: z.number().nullable(), supportsBrightness: z.boolean(), supportsColor: z.boolean(), controllable: z.boolean(),
  }).passthrough()).optional(),
  mock: z.boolean().optional(),
}).passthrough()

export const financeSummaryApiResponseSchema = z.object({
  source: z.enum(["MANUAL", "PLUGGY"]).nullable().optional(),
  observedAt: z.string().datetime({ offset: true }).nullable().optional(),
  fetchedAt: z.string().datetime({ offset: true }).optional(),
  targetBasketName: z.string().nullable().optional(),
  totalValue: z.number().optional(), cashBalance: z.number().optional(), driftPercentage: z.number().optional(), unrealizedGain: z.number().optional(),
  outsideStrategyValue: z.number().optional(), unresolvedValue: z.number().optional(), unresolvedCount: z.number().int().nonnegative().optional(),
  warnings: z.array(z.string()).optional(),
  assets: z.array(z.object({
    ticker: z.string(), label: z.string(), percentage: z.number(), targetPercentage: z.number(), gainPercentage: z.number(),
    dailyChangePercentage: z.number().nullable(),
  }).passthrough()).optional(),
  funds: z.array(z.object({
    id: z.string(), name: z.string(), indexTicker: z.string().optional(), currentValue: z.number(), gain: z.number(), gainPercentage: z.number(),
  }).passthrough()).optional(),
  mock: z.boolean().optional(),
}).passthrough()

export const financeDockSummaryApiResponseSchema = z.object({
  source: z.enum(["MANUAL", "PLUGGY"]).nullable(),
  observedAt: z.string().datetime({ offset: true }).nullable(),
  fetchedAt: z.string().datetime({ offset: true }),
  targetBasketName: z.string().nullable(),
  totalValue: z.number(),
  positionsValue: z.number(),
  fundsValue: z.number(),
  cashBalance: z.number(),
  positionCount: z.number().int().nonnegative(),
  driftPercentage: z.number(),
  unrealizedGain: z.number(),
  outsideStrategyValue: z.number(),
  unresolvedValue: z.number(),
  unresolvedCount: z.number().int().nonnegative(),
  warnings: z.array(z.string()),
  assets: z.array(z.object({
    id: z.string(), ticker: z.string(), label: z.string(), shares: z.number().nullable(),
    percentage: z.number(), targetPercentage: z.number(), currentPrice: z.number().nullable(),
    currentValue: z.number(), gain: z.number(), gainPercentage: z.number(), dailyChangePercentage: z.number().nullable(),
  }).passthrough()),
  funds: z.array(z.object({
    id: z.string(), name: z.string(), indexTicker: z.string().optional(), currentValue: z.number(), gain: z.number(), gainPercentage: z.number(),
  }).passthrough()),
  prices: z.array(z.object({
    ticker: z.string(), name: z.string(), price: z.number(), priceDate: z.string(), calculationType: z.string(),
  }).passthrough()),
  updatedAt: z.string().datetime({ offset: true }),
  mock: z.boolean().optional(),
  error: z.string().optional(),
}).passthrough()
