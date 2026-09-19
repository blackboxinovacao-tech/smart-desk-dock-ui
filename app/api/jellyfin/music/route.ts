import { NextResponse } from "next/server"
import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { fetchJellyfinMusic, getJellyfinConnection, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"
import { jellyfinMusicQuerySchema } from "@/lib/operations/contracts"
import { validationError } from "@/lib/operations/errors"

export async function GET(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const url = new URL(request.url)
  const parsed = jellyfinMusicQuerySchema.safeParse({
    mode: url.searchParams.get("mode") ?? undefined,
    albumId: url.searchParams.get("albumId") ?? undefined,
    genre: url.searchParams.get("genre") ?? undefined,
    year: url.searchParams.get("year") ?? undefined,
    search: url.searchParams.get("search") ?? undefined,
    startIndex: url.searchParams.get("startIndex") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  })
  if (!parsed.success) {
    return operationErrorResponse(validationError("Consulta de músicas inválida", parsed.error.issues.map((issue) => issue.path.join("."))))
  }

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    return NextResponse.json(await fetchJellyfinMusic(connection, parsed.data))
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível carregar as músicas do Jellyfin")
    return operationErrorResponse(operationError, {
      status: operationError.category === "authorization" ? 401 : undefined,
      extra: operationError.category === "authorization" ? { jellyfinAuthRequired: true } : undefined,
    })
  }
}
