import { NextResponse } from "next/server"
import { z } from "zod"
import { getIntegrationSecret } from "@/lib/integration-secrets"
import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { operationErrorResponse, parseJsonBody } from "@/lib/http/operation-response"
import { upstreamError } from "@/lib/operations/errors"
import {
  liveSessionRequestSchema,
  type LiveSessionResponse,
} from "@/lib/operations/contracts"
import {
  buildLiveSessionPayload,
  LIVE_BACKEND_MODEL,
  LIVE_MODEL,
  LIVE_VOICE,
} from "@/lib/live-agent"

const openAILiveResponseSchema = z.object({
  session: z.object({
    id: z.string(),
  }).passthrough(),
  transport: z.object({
    type: z.literal("webrtc"),
    sdp: z.string(),
  }).passthrough(),
}).passthrough()

export async function POST(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const apiKey = (await getIntegrationSecret(user.id, "openai", "api_key")) || process.env.OPENAI_API_KEY

  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      model: LIVE_MODEL,
      backendModel: LIVE_BACKEND_MODEL,
      voice: LIVE_VOICE,
      mock: true,
      error: "Configure sua chave OpenAI nas configurações",
    } satisfies LiveSessionResponse)
  }

  const parsedBody = await parseJsonBody(request, liveSessionRequestSchema)
  if (!parsedBody.ok) {
    return operationErrorResponse(parsedBody.error)
  }
  const { sdp } = parsedBody.value

  const payload = {
    ...buildLiveSessionPayload(),
    transport: {
      type: "webrtc",
      sdp,
    },
  }

  try {
    const response = await fetch("https://api.openai.com/v1/live/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    })

    const body = (await response.json().catch(() => null)) as unknown

    if (!response.ok) {
      console.error("OpenAI Live session error", { status: response.status, body })
      return operationErrorResponse(
        upstreamError("OPENAI_LIVE_SESSION_FAILED", "Falha ao criar sessão Live na OpenAI", {
          retryable: response.status === 429 || response.status >= 500,
        }),
        { extra: { configured: true, model: LIVE_MODEL, backendModel: LIVE_BACKEND_MODEL, voice: LIVE_VOICE } },
      )
    }

    const parsedResponse = openAILiveResponseSchema.safeParse(body)
    if (!parsedResponse.success) {
      console.error("OpenAI Live invalid response", parsedResponse.error.issues)
      return operationErrorResponse(
        upstreamError("OPENAI_LIVE_RESPONSE_INVALID", "Resposta inválida da API OpenAI Live", { retryable: false }),
        { extra: { configured: true, model: LIVE_MODEL, backendModel: LIVE_BACKEND_MODEL, voice: LIVE_VOICE } },
      )
    }

    return NextResponse.json({
      configured: true,
      model: LIVE_MODEL,
      backendModel: LIVE_BACKEND_MODEL,
      voice: LIVE_VOICE,
      sessionId: parsedResponse.data.session.id,
      sdp: parsedResponse.data.transport.sdp,
    } satisfies LiveSessionResponse)
  } catch (error) {
    console.error("Failed to connect to OpenAI Live API", error)
    return operationErrorResponse(
      upstreamError("OPENAI_LIVE_NETWORK_ERROR", "Erro de rede ao conectar à API OpenAI Live", { retryable: true }),
      { extra: { configured: true, model: LIVE_MODEL, backendModel: LIVE_BACKEND_MODEL, voice: LIVE_VOICE } },
    )
  }
}
