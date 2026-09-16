import { NextResponse } from "next/server"
import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { getJellyfinConnection, reportJellyfinPlayback, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, parseJsonBody, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"
import { jellyfinPlaybackEventSchema } from "@/lib/operations/contracts"

export async function POST(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const parsed = await parseJsonBody(request, jellyfinPlaybackEventSchema)
  if (!parsed.ok) return operationErrorResponse(parsed.error)

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    const { event, itemId, positionTicks, paused, muted } = parsed.value
    await reportJellyfinPlayback(connection, event, itemId, positionTicks, paused, muted)
    return NextResponse.json({ ok: true })
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível atualizar o progresso do filme")
    return operationErrorResponse(operationError, { status: operationError.category === "authorization" ? 401 : undefined })
  }
}
