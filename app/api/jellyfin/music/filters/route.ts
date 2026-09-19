import { NextResponse } from "next/server"
import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { fetchJellyfinMusicFilters, getJellyfinConnection, requireJellyfinConnection } from "@/lib/jellyfin"
import { operationErrorResponse, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"

export async function GET(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  try {
    const connection = requireJellyfinConnection(await getJellyfinConnection(user.id))
    return NextResponse.json(await fetchJellyfinMusicFilters(connection))
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível carregar os filtros de música do Jellyfin")
    return operationErrorResponse(operationError, {
      status: operationError.category === "authorization" ? 401 : undefined,
      extra: operationError.category === "authorization" ? { jellyfinAuthRequired: true } : undefined,
    })
  }
}
