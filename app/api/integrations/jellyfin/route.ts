import { NextResponse } from "next/server"
import { isAuthResponse, requireCurrentUser } from "@/lib/current-user"
import { deleteIntegrationProvider, getIntegrationSecret, getIntegrationStatus, setIntegrationSecret } from "@/lib/integration-secrets"
import { authenticateJellyfin, getJellyfinConnection, logoutJellyfin } from "@/lib/jellyfin"
import { operationErrorResponse, parseJsonBody, unexpectedUpstreamOperationError } from "@/lib/http/operation-response"
import { jellyfinLoginInputSchema } from "@/lib/operations/contracts"
import { DEFAULT_JELLYFIN_URL } from "@/lib/operations/jellyfin-policy"

const PROVIDER = "jellyfin"

export async function GET(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const keys = await getIntegrationStatus(user.id, PROVIDER)
  const connected = keys.has("url") && keys.has("access_token") && keys.has("user_id")
  const [url, displayName, serverName, serverVersion] = await Promise.all([
    getIntegrationSecret(user.id, PROVIDER, "url"),
    getIntegrationSecret(user.id, PROVIDER, "display_name"),
    getIntegrationSecret(user.id, PROVIDER, "server_name"),
    getIntegrationSecret(user.id, PROVIDER, "server_version"),
  ])

  return NextResponse.json({
    connected,
    url: url ?? DEFAULT_JELLYFIN_URL,
    displayName,
    serverName,
    serverVersion,
  })
}

export async function POST(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const parsed = await parseJsonBody(request, jellyfinLoginInputSchema)
  if (!parsed.ok) return operationErrorResponse(parsed.error)

  try {
    const connection = await authenticateJellyfin(
      user.id,
      parsed.value.url,
      parsed.value.username,
      parsed.value.password,
    )

    await deleteIntegrationProvider(user.id, PROVIDER)
    await Promise.all([
      setIntegrationSecret(user.id, PROVIDER, "url", connection.url),
      setIntegrationSecret(user.id, PROVIDER, "access_token", connection.accessToken),
      setIntegrationSecret(user.id, PROVIDER, "user_id", connection.jellyfinUserId),
      setIntegrationSecret(user.id, PROVIDER, "display_name", connection.displayName),
      ...(connection.serverId ? [setIntegrationSecret(user.id, PROVIDER, "server_id", connection.serverId)] : []),
      ...(connection.serverName ? [setIntegrationSecret(user.id, PROVIDER, "server_name", connection.serverName)] : []),
      ...(connection.serverVersion ? [setIntegrationSecret(user.id, PROVIDER, "server_version", connection.serverVersion)] : []),
    ])

    return NextResponse.json({
      connected: true,
      url: connection.url,
      displayName: connection.displayName,
      serverName: connection.serverName,
      serverVersion: connection.serverVersion,
    })
  } catch (error) {
    const operationError = unexpectedUpstreamOperationError(error, "Não foi possível conectar ao Jellyfin")
    return operationErrorResponse(operationError, {
      status: operationError.category === "authorization" ? 401 : undefined,
    })
  }
}

export async function DELETE(request: Request) {
  const user = await requireCurrentUser(request)
  if (isAuthResponse(user)) return user

  const connection = await getJellyfinConnection(user.id)
  if (connection) {
    try {
      await logoutJellyfin(connection)
    } catch {
      // Local removal still wins when the upstream session is already unavailable.
    }
  }
  await deleteIntegrationProvider(user.id, PROVIDER)
  return NextResponse.json({
    connected: false,
    url: DEFAULT_JELLYFIN_URL,
    displayName: null,
    serverName: null,
    serverVersion: null,
  })
}
