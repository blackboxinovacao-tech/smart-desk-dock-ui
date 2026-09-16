import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { fetchJellyfinImage, getJellyfinConnection, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"
import { z } from "zod"

const paramsSchema = z.object({ itemId: z.string().min(1) }).strict()
const imageTypeSchema = z.enum(["Primary", "Backdrop"])

export async function GET(request: Request, context: { params: Promise<{ itemId: string }> }) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const params = paramsSchema.safeParse(await context.params)
  const type = imageTypeSchema.safeParse(new URL(request.url).searchParams.get("type") ?? "Primary")
  if (!params.success || !type.success) return new Response(null, { status: 400 })

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    const upstream = await fetchJellyfinImage(connection, params.data.itemId, type.data)
    const headers = new Headers({
      "Cache-Control": "private, max-age=3600",
      "Content-Type": upstream.headers.get("content-type") ?? "image/jpeg",
    })
    const etag = upstream.headers.get("etag")
    if (etag) headers.set("ETag", etag)
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível carregar a imagem do Jellyfin")
    return operationErrorResponse(operationError, { status: operationError.category === "authorization" ? 401 : undefined })
  }
}
