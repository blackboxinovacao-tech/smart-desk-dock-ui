import { describe, expect, it } from "vitest"
import {
  buildLiveSessionPayload,
  LIVE_BACKEND_INSTRUCTIONS,
  LIVE_BACKEND_MODEL,
  LIVE_MODEL,
  LIVE_TOOLS,
  LIVE_VOICE_INSTRUCTIONS,
} from "@/lib/live-agent"
import {
  liveSessionRequestSchema,
  liveSessionResponseSchema,
  realtimeHomeAssistantControlInputSchema,
  realtimeNavigateDockInputSchema,
  realtimeSpotifyPlayContentInputSchema,
  realtimeToggleNightDockInputSchema,
  realtimeWindyOverlayInputSchema,
} from "@/lib/operations/contracts"

describe("GPT-Live agent contracts and session payload", () => {
  it("builds a valid two-tier session payload with responses delegation", () => {
    const payload = buildLiveSessionPayload()
    expect(payload.session.model).toBe(LIVE_MODEL)
    expect(payload.session.instructions).toBe(LIVE_VOICE_INSTRUCTIONS)
    expect(payload.session.delegation.type).toBe("responses")
    expect(payload.session.delegation.responses.model).toBe(LIVE_BACKEND_MODEL)
    expect(payload.session.delegation.responses.instructions).toBe(LIVE_BACKEND_INSTRUCTIONS)
    expect(payload.session.delegation.responses.tools).toBe(LIVE_TOOLS)
    expect(payload.session.delegation.responses.tool_choice).toBe("auto")
    expect(payload.session.delegation.responses.parallel_tool_calls).toBe(true)
  })

  it("includes web_search and closed tool parameters in live tools", () => {
    const webSearch = LIVE_TOOLS.find((t) => "type" in t && t.type === "web_search")
    expect(webSearch).toBeDefined()

    const functionTools = LIVE_TOOLS.filter((t) => "type" in t && t.type === "function") as Array<{
      type: "function"
      name: string
      parameters: { type: string; additionalProperties?: boolean }
    }>

    expect(functionTools.length).toBeGreaterThanOrEqual(13)
    const controlTools = functionTools.filter((t) => t.name.endsWith("_control") || t.name.startsWith("navigate_"))
    for (const tool of controlTools) {
      expect(tool.parameters).toMatchObject({ type: "object", additionalProperties: false })
    }
  })

  it("validates Spotify play content input", () => {
    expect(realtimeSpotifyPlayContentInputSchema.safeParse({ query: "Lofi Focus", type: "playlist" }).success).toBe(true)
    expect(realtimeSpotifyPlayContentInputSchema.safeParse({ query: "Jazz" }).success).toBe(true)
    expect(realtimeSpotifyPlayContentInputSchema.safeParse({ query: "" }).success).toBe(false)
  })

  it("validates Home Assistant control input", () => {
    expect(
      realtimeHomeAssistantControlInputSchema.safeParse({
        entityId: "light.desk",
        action: "turn_on",
        brightness: 80,
      }).success,
    ).toBe(true)
    expect(
      realtimeHomeAssistantControlInputSchema.safeParse({
        entityId: "luz da sala",
        action: "toggle",
      }).success,
    ).toBe(true)
    expect(
      realtimeHomeAssistantControlInputSchema.safeParse({
        entityId: "",
        action: "turn_on",
      }).success,
    ).toBe(false)
  })

  it("validates Windy overlay input", () => {
    expect(realtimeWindyOverlayInputSchema.safeParse({ overlay: "rain" }).success).toBe(true)
    expect(realtimeWindyOverlayInputSchema.safeParse({ overlay: "wind" }).success).toBe(true)
    expect(realtimeWindyOverlayInputSchema.safeParse({ overlay: "invalid" }).success).toBe(false)
  })

  it("validates navigate dock and night dock input", () => {
    expect(realtimeNavigateDockInputSchema.safeParse({ panel: "weather" }).success).toBe(true)
    expect(realtimeNavigateDockInputSchema.safeParse({ panel: "tasks" }).success).toBe(true)
    expect(realtimeNavigateDockInputSchema.safeParse({ panel: "invalid_panel" }).success).toBe(false)
    expect(realtimeToggleNightDockInputSchema.safeParse({ enabled: true }).success).toBe(true)
    expect(realtimeToggleNightDockInputSchema.safeParse({}).success).toBe(true)
  })

  it("validates Live session request and response contracts", () => {
    expect(liveSessionRequestSchema.safeParse({ sdp: "v=0\r\no=..." }).success).toBe(true)
    expect(liveSessionRequestSchema.safeParse({ sdp: "" }).success).toBe(false)

    expect(
      liveSessionResponseSchema.safeParse({
        configured: true,
        model: "gpt-live-1",
        backendModel: "gpt-5.6-terra",
        voice: "marin",
        sessionId: "sess_123",
        sdp: "v=0\r\n...",
      }).success,
    ).toBe(true)
  })
})
