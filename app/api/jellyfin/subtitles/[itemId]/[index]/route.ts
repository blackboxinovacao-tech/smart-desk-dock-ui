import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { fetchJellyfinSubtitle, getJellyfinConnection, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"
import { z } from "zod"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const paramsSchema = z.object({
  itemId: z.string().min(1),
  index: z.coerce.number().int(),
}).strict()

export async function GET(
  request: Request,
  context: { params: Promise<{ itemId: string; index: string }> },
) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const params = paramsSchema.safeParse(await context.params)
  if (!params.success) return new Response(null, { status: 400 })

  const url = new URL(request.url)
  const mediaSourceId = url.searchParams.get("mediaSourceId") ?? undefined

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    const upstream = await fetchJellyfinSubtitle(connection, params.data.itemId, params.data.index, mediaSourceId)
    const headers = new Headers({
      "Cache-Control": "private, no-cache",
      "Content-Type": "text/vtt; charset=utf-8",
    })
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível carregar a legenda do Jellyfin")
    return operationErrorResponse(operationError, {
      status: operationError.category === "authorization" ? 401 : undefined,
    })
  }
}
