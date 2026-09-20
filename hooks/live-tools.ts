"use client"

import { appendCalendarIds, readSelectedCalendarIds } from "@/lib/calendar-settings"
import { dispatchProductivityControl, type ProductivityAction, type ProductivityTarget } from "@/lib/productivity-actions"
import type { z } from "zod"
import {
  calendarEventsApiResponseSchema,
  financeSummaryApiResponseSchema,
  googleTasksApiResponseSchema,
  homeAssistantEntitiesApiResponseSchema,
  homeAssistantServiceInputSchema,
  realtimeCreateTaskInputSchema,
  realtimeGetTasksInputSchema,
  realtimeHomeAssistantControlInputSchema,
  realtimeNavigateDockInputSchema,
  realtimeProductivityControlInputSchema,
  realtimeSpotifyControlInputSchema,
  realtimeSpotifyPlayContentInputSchema,
  realtimeToggleNightDockInputSchema,
  realtimeToolArgumentsSchema,
  realtimeWindyOverlayInputSchema,
  spotifyStatusApiResponseSchema,
  weatherApiResponseSchema,
  type RealtimeToolResult,
} from "@/lib/operations/contracts"
import {
  OperationFailure,
  internalError,
  operationErrorSchema,
  upstreamError,
  validationError,
} from "@/lib/operations/errors"

export type LiveToolName =
  | "get_current_weather"
  | "get_today_events"
  | "get_upcoming_events"
  | "get_spotify_status"
  | "spotify_control"
  | "spotify_play_content"
  | "get_home_status"
  | "home_assistant_control"
  | "get_productivity_status"
  | "productivity_control"
  | "get_finance_summary"
  | "windy_set_overlay"
  | "navigate_dock"
  | "toggle_night_dock"
  | "get_tasks"
  | "create_task"

type ToolResult = RealtimeToolResult

const SPOTIFY_ACTION_LABELS: Record<string, string> = {
  play: "tocar",
  pause: "pausar",
  next: "pular para a próxima faixa",
  previous: "voltar para a faixa anterior",
}

function todayRange() {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { start, end }
}

function upcomingRange() {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 4)
  return { start, end }
}

async function readJson<T>(url: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(url)
  const body = (await response.json().catch(() => null)) as unknown
  if (!response.ok) {
    const parsedError = operationErrorSchema.safeParse(
      body && typeof body === "object" && "operationError" in body ? body.operationError : null,
    )
    if (parsedError.success) throw new OperationFailure(parsedError.data)
    throw new OperationFailure(
      upstreamError("DOCK_API_REQUEST_FAILED", `Requisição falhou com status ${response.status}`, {
        retryable: response.status === 429 || response.status >= 500,
      }),
    )
  }
  const embeddedError = operationErrorSchema.safeParse(
    body && typeof body === "object" && "operationError" in body ? body.operationError : null,
  )
  if (embeddedError.success) throw new OperationFailure(embeddedError.data)
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new OperationFailure(
      upstreamError("DOCK_API_RESPONSE_INVALID", "Resposta da API do Dock inválida", { retryable: false }),
    )
  }
  return parsed.data
}

function compactNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value * 10) / 10 : null
}

async function getCurrentWeather(): Promise<ToolResult> {
  const data = await readJson("/api/weather", weatherApiResponseSchema)
  return {
    ok: true,
    data: {
      location: data.location,
      temp: data.temp,
      high: data.high,
      low: data.low,
      description: data.description,
      condition: data.condition,
      forecast: data.forecast?.slice(0, 3),
      mock: data.mock ?? false,
    },
  }
}

async function getTodayEvents(): Promise<ToolResult> {
  const { start, end } = todayRange()
  const params = new URLSearchParams({
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
  })
  appendCalendarIds(params, readSelectedCalendarIds())

  const data = await readJson(`/api/calendar-events?${params.toString()}`, calendarEventsApiResponseSchema)
  const now = Date.now()
  const events = (data.events ?? [])
    .map((event) => ({
      title: event.title,
      time: event.time,
      isAllDay: event.isAllDay,
      startDateTime: event.startDateTime,
      endDateTime: event.endDateTime,
      status:
        event.endDateTime &&
        new Date(event.endDateTime).getTime() > now &&
        event.startDateTime &&
        new Date(event.startDateTime).getTime() <= now
          ? "em_andamento"
          : event.startDateTime && new Date(event.startDateTime).getTime() > now
            ? "proximo"
            : "passado",
    }))
    .slice(0, 8)

  return {
    ok: true,
    data: {
      date: start.toLocaleDateString("pt-BR"),
      events,
      mock: data.mock ?? false,
    },
  }
}

async function getUpcomingEvents(): Promise<ToolResult> {
  const { start, end } = upcomingRange()
  const params = new URLSearchParams({
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
  })
  appendCalendarIds(params, readSelectedCalendarIds())

  const data = await readJson(`/api/calendar-events?${params.toString()}`, calendarEventsApiResponseSchema)
  const events = (data.events ?? []).slice(0, 10).map((event) => ({
    title: event.title,
    date: event.date,
    time: event.time,
    isAllDay: event.isAllDay,
  }))

  return {
    ok: true,
    data: {
      period: "proximos_3_dias",
      events,
      mock: data.mock ?? false,
    },
  }
}

async function getSpotifyStatus(): Promise<ToolResult> {
  const data = await readJson("/api/spotify-now-playing", spotifyStatusApiResponseSchema)
  return {
    ok: true,
    data: {
      isPlaying: Boolean(data.isPlaying),
      track: data.track ?? null,
      artist: data.artist ?? null,
      album: data.album ?? null,
      deviceName: data.deviceName ?? null,
      volumePercent: data.volumePercent ?? null,
      mock: Boolean(data.mock),
    },
  }
}

async function spotifyControl(args: Record<string, unknown>): Promise<ToolResult> {
  const parsed = realtimeSpotifyControlInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Ação Spotify inválida", ["action"])
    return { ok: false, error: error.message, operationError: error }
  }

  const { action } = parsed.data
  const response = await fetch("/api/spotify-control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  })

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { operationError?: unknown } | null
    const parsedError = operationErrorSchema.safeParse(body?.operationError)
    if (parsedError.success) throw new OperationFailure(parsedError.data)
    throw new OperationFailure(
      upstreamError("SPOTIFY_CONTROL_FAILED", "Falha ao controlar reprodução no Spotify", {
        retryable: response.status === 429 || response.status >= 500,
      }),
    )
  }

  return {
    ok: true,
    data: {
      executed: true,
      action,
      label: SPOTIFY_ACTION_LABELS[action] ?? action,
    },
  }
}

async function spotifyPlayContent(args: Record<string, unknown>): Promise<ToolResult> {
  const parsed = realtimeSpotifyPlayContentInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Parâmetros de reprodução inválidos", ["query"])
    return { ok: false, error: error.message, operationError: error }
  }

  const { query } = parsed.data

  // Tenta encontrar uma playlist correspondente
  const playlistsRes = await fetch("/api/spotify-playlists").catch(() => null)
  let playlistUri: string | null = null
  let matchedName: string | null = null

  if (playlistsRes?.ok) {
    const playlistsData = (await playlistsRes.json().catch(() => ({}))) as {
      playlists?: Array<{ uri: string; name: string }>
    }
    const cleanQuery = query.toLowerCase().trim()
    const found = playlistsData.playlists?.find((p) => p.name.toLowerCase().includes(cleanQuery))
    if (found) {
      playlistUri = found.uri
      matchedName = found.name
    }
  }

  const payload = playlistUri
    ? { action: "play-context", contextUri: playlistUri }
    : { action: "play" }

  const response = await fetch("/api/spotify-control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    return {
      ok: false,
      error: "Não foi possível iniciar a reprodução no Spotify",
      operationError: upstreamError("SPOTIFY_PLAY_FAILED", "Falha ao tocar conteúdo no Spotify", { retryable: true }),
    }
  }

  return {
    ok: true,
    data: {
      executed: true,
      query,
      playing: matchedName ? `Playlist: ${matchedName}` : query,
    },
  }
}

async function getHomeStatus(): Promise<ToolResult> {
  const data = await readJson("/api/home-assistant/entities", homeAssistantEntitiesApiResponseSchema)
  return {
    ok: true,
    data: {
      entities: (data.entities ?? []).slice(0, 12).map((entity) => ({
        entityId: entity.entityId,
        name: entity.name,
        domain: entity.domain,
        state: entity.state,
        brightness: entity.brightness,
        controllable: entity.controllable,
      })),
      mock: data.mock ?? false,
    },
  }
}

async function homeAssistantControl(args: Record<string, unknown>): Promise<ToolResult> {
  const parsed = realtimeHomeAssistantControlInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Comando Home Assistant inválido", parsed.error.issues.map((i) => i.path.join(".")))
    return { ok: false, error: error.message, operationError: error }
  }

  let { entityId } = parsed.data
  const { action, brightness } = parsed.data

  // Se o entityId não tiver '.', tenta buscar nas entidades favoritas pelo nome aproximado
  if (!entityId.includes(".")) {
    const entitiesRes = await fetch("/api/home-assistant/entities").catch(() => null)
    if (entitiesRes?.ok) {
      const data = (await entitiesRes.json().catch(() => ({}))) as {
        entities?: Array<{ entityId: string; name: string }>
      }
      const match = data.entities?.find(
        (e) => e.name.toLowerCase().includes(entityId.toLowerCase()) || e.entityId.toLowerCase().includes(entityId.toLowerCase()),
      )
      if (match) {
        entityId = match.entityId
      }
    }
  }

  const payloadCheck = homeAssistantServiceInputSchema.safeParse({
    entityId,
    action,
    ...(brightness !== undefined ? { brightness } : {}),
  })

  if (!payloadCheck.success) {
    const error = validationError("Entidade ou serviço Home Assistant inválido", ["entityId", "action"])
    return { ok: false, error: error.message, operationError: error }
  }

  const response = await fetch("/api/home-assistant/service", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payloadCheck.data),
  })

  if (!response.ok) {
    return {
      ok: false,
      error: "Falha ao executar comando no Home Assistant",
      operationError: upstreamError("HOME_ASSISTANT_COMMAND_FAILED", "Falha ao acionar Home Assistant", { retryable: true }),
    }
  }

  return {
    ok: true,
    data: {
      executed: true,
      entityId,
      action,
      brightness: brightness ?? null,
    },
  }
}

function getProductivityStatus(): ToolResult {
  return {
    ok: true,
    data: {
      dock: "productivity_active",
      message: "Hub de foco ativo. Usuário pode alternar entre Pomodoro, Timer e Cronômetro.",
    },
  }
}

function productivityControl(args: Record<string, unknown>): ToolResult {
  const parsed = realtimeProductivityControlInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Comando de produtividade inválido", parsed.error.issues.map((i) => i.path.join(".")))
    return { ok: false, error: error.message, operationError: error }
  }

  const { target, action, minutes } = parsed.data
  dispatchProductivityControl({
    target: target as ProductivityTarget,
    action: action as ProductivityAction,
    ...(target === "timer" && minutes ? { minutes } : {}),
  })

  return {
    ok: true,
    data: {
      executed: true,
      target,
      action,
      minutes: target === "timer" ? minutes ?? null : null,
    },
  }
}

async function getFinanceSummary(): Promise<ToolResult> {
  const data = await readJson("/api/finance/summary", financeSummaryApiResponseSchema)
  return {
    ok: true,
    data: {
      totalValue: compactNumber(data.totalValue),
      cashBalance: compactNumber(data.cashBalance),
      driftPercentage: compactNumber(data.driftPercentage),
      unrealizedGain: compactNumber(data.unrealizedGain),
      assets: (data.assets ?? []).slice(0, 6).map((asset) => ({
        ticker: asset.ticker,
        label: asset.label,
        percentage: compactNumber(asset.percentage),
        gainPercentage: compactNumber(asset.gainPercentage),
        dailyChangePercentage: compactNumber(asset.dailyChangePercentage),
      })),
      mock: data.mock ?? false,
    },
  }
}

function windySetOverlay(args: Record<string, unknown>): ToolResult {
  const parsed = realtimeWindyOverlayInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Camada de radar inválida", ["overlay"])
    return { ok: false, error: error.message, operationError: error }
  }

  const { overlay } = parsed.data
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("focusdock:windy-overlay", { detail: { overlay } }))
  }

  return {
    ok: true,
    data: {
      executed: true,
      overlay,
    },
  }
}

function navigateDock(args: Record<string, unknown>): ToolResult {
  const parsed = realtimeNavigateDockInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Painel de destino inválido", ["panel"])
    return { ok: false, error: error.message, operationError: error }
  }

  const { panel } = parsed.data
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("focusdock:navigate", { detail: { panel } }))
  }

  return {
    ok: true,
    data: {
      executed: true,
      navigatedTo: panel,
    },
  }
}

function toggleNightDock(args: Record<string, unknown>): ToolResult {
  const parsed = realtimeToggleNightDockInputSchema.safeParse(args)
  const enabled = parsed.success ? parsed.data.enabled : undefined

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("focusdock:toggle-night", { detail: { enabled } }))
  }

  return {
    ok: true,
    data: {
      executed: true,
      enabled: enabled ?? "alternado",
    },
  }
}

async function getTasks(args: Record<string, unknown>): Promise<ToolResult> {
  const parsed = realtimeGetTasksInputSchema.safeParse(args)
  const filter = parsed.success && parsed.data.filter ? parsed.data.filter : "all"

  const data = await readJson("/api/google-tasks", googleTasksApiResponseSchema)
  const tasks = data.tasks ?? []
  const now = new Date()
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

  const filtered = tasks.filter((t) => {
    if (t.completed) return false
    if (filter === "all") return true
    if (!t.due) return filter === "nodate"
    const dueDate = new Date(t.due)
    if (Number.isNaN(dueDate.getTime())) return filter === "nodate"
    if (filter === "today") return dueDate <= todayEnd
    if (filter === "upcoming") return dueDate > todayEnd
    return true
  })

  return {
    ok: true,
    data: {
      total: filtered.length,
      filter,
      tasks: filtered.slice(0, 8).map((t) => ({
        title: t.title,
        due: t.due,
        list: t.taskListTitle,
      })),
    },
  }
}

async function createTask(args: Record<string, unknown>): Promise<ToolResult> {
  const parsed = realtimeCreateTaskInputSchema.safeParse(args)
  if (!parsed.success) {
    const error = validationError("Parâmetros inválidos para criar tarefa", parsed.error.issues.map((i) => i.path.join(".")))
    return { ok: false, error: error.message, operationError: error }
  }

  const response = await fetch("/api/google-tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  })

  if (!response.ok) {
    const error = upstreamError("GOOGLE_TASKS_CREATE_FAILED", "Falha ao criar tarefa no Google Tasks")
    return { ok: false, error: error.message, operationError: error }
  }

  return {
    ok: true,
    data: {
      executed: true,
      title: parsed.data.title,
    },
  }
}

function parseToolArguments(rawArguments: string | undefined): Record<string, unknown> {
  if (!rawArguments) return {}
  try {
    const parsed = JSON.parse(rawArguments) as unknown
    return realtimeToolArgumentsSchema.safeParse(parsed).data ?? {}
  } catch {
    return {}
  }
}

export async function executeLiveTool(name: string, rawArguments?: string): Promise<ToolResult> {
  const args = parseToolArguments(rawArguments)

  try {
    switch (name as LiveToolName) {
      case "get_current_weather":
        return await getCurrentWeather()
      case "get_today_events":
        return await getTodayEvents()
      case "get_upcoming_events":
        return await getUpcomingEvents()
      case "get_spotify_status":
        return await getSpotifyStatus()
      case "spotify_control":
        return await spotifyControl(args)
      case "spotify_play_content":
        return await spotifyPlayContent(args)
      case "get_home_status":
        return await getHomeStatus()
      case "home_assistant_control":
        return await homeAssistantControl(args)
      case "get_productivity_status":
        return getProductivityStatus()
      case "productivity_control":
        return productivityControl(args)
      case "get_finance_summary":
        return await getFinanceSummary()
      case "windy_set_overlay":
        return windySetOverlay(args)
      case "navigate_dock":
        return navigateDock(args)
      case "toggle_night_dock":
        return toggleNightDock(args)
      case "get_tasks":
        return await getTasks(args)
      case "create_task":
        return await createTask(args)
      default:
        return {
          ok: false,
          error: `Ferramenta desconhecida: ${name}`,
          operationError: validationError("Ferramenta desconhecida", ["name"]),
        }
    }
  } catch (error) {
    const operationError =
      error instanceof OperationFailure ? error.operationError : internalError("Falha ao executar ferramenta do dock")
    return { ok: false, error: operationError.message, operationError }
  }
}
