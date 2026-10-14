import { NextResponse } from "next/server"
import { z } from "zod"
import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { fetchJellyfinPlaybackInfo, getJellyfinConnection, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const paramsSchema = z.object({ itemId: z.string().min(1) }).strict()

export async function GET(request: Request, context: { params: Promise<{ itemId: string }> }) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const params = paramsSchema.safeParse(await context.params)
  if (!params.success) return new Response(null, { status: 400 })

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    const info = await fetchJellyfinPlaybackInfo(connection, params.data.itemId)
    return NextResponse.json(info)
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível carregar as faixas de áudio e legendas")
    return operationErrorResponse(operationError, {
      status: operationError.category === "authorization" ? 401 : undefined,
    })
  }
}
