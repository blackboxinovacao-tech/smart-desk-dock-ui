import { failure, success, validationError, type Result } from "@/lib/operations/errors"

export const DEFAULT_JELLYFIN_URL = "https://jellyfin.blackboxinovacao.com.br"

const BLOCKED_HOSTS = new Set([
  "169.254.169.254",
  "metadata.google.internal",
])

export function parseAllowedJellyfinHosts(value: string | undefined) {
  const configured = value
    ?.split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean) ?? []

  return new Set(configured.length > 0 ? configured : [new URL(DEFAULT_JELLYFIN_URL).host])
}

export function validateJellyfinUrl(value: string, allowedHosts: ReadonlySet<string>): Result<string> {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return failure(validationError("URL do Jellyfin inválida", ["url"]))
  }

  const host = url.host.toLowerCase()
  const hostname = url.hostname.toLowerCase()
  if (url.protocol !== "https:") {
    return failure(validationError("O Jellyfin deve usar HTTPS", ["url"]))
  }
  if (url.username || url.password || url.search || url.hash) {
    return failure(validationError("A URL do Jellyfin não pode conter credenciais, parâmetros ou fragmentos", ["url"]))
  }
  if (BLOCKED_HOSTS.has(hostname) || (!allowedHosts.has(host) && !allowedHosts.has(hostname))) {
    return failure(validationError("Host do Jellyfin não autorizado", ["url"]))
  }

  const normalizedPath = url.pathname.replace(/\/+$/, "")
  return success(`${url.origin}${normalizedPath}`)
}
