import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { fetchJellyfinVideo, getJellyfinConnection, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"
import { z } from "zod"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const paramsSchema = z.object({ itemId: z.string().min(1) }).strict()
const FORWARDED_HEADERS = ["accept-ranges", "content-length", "content-range", "content-type", "etag", "last-modified"]

async function proxyVideo(request: Request, context: { params: Promise<{ itemId: string }> }) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const params = paramsSchema.safeParse(await context.params)
  if (!params.success) return new Response(null, { status: 400 })

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    const upstream = await fetchJellyfinVideo(connection, params.data.itemId, request)
    const headers = new Headers({ "Cache-Control": "private, no-store" })
    for (const name of FORWARDED_HEADERS) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers })
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível reproduzir o filme")
    return operationErrorResponse(operationError, { status: operationError.category === "authorization" ? 401 : undefined })
  }
}

export const GET = proxyVideo
export const HEAD = proxyVideo
