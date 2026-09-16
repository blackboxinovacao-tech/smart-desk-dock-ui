import { describe, expect, it } from "vitest"
import { DEFAULT_JELLYFIN_URL, parseAllowedJellyfinHosts, validateJellyfinUrl } from "@/lib/operations/jellyfin-policy"

describe("Jellyfin URL policy", () => {
  it("allows and normalizes the configured HTTPS host", () => {
    const result = validateJellyfinUrl(`${DEFAULT_JELLYFIN_URL}/`, parseAllowedJellyfinHosts(undefined))
    expect(result).toEqual({ ok: true, value: DEFAULT_JELLYFIN_URL })
  })

  it("rejects plaintext HTTP and unknown hosts", () => {
    const allowed = parseAllowedJellyfinHosts(undefined)
    expect(validateJellyfinUrl("http://jellyfin.blackboxinovacao.com.br", allowed).ok).toBe(false)
    expect(validateJellyfinUrl("https://example.com", allowed).ok).toBe(false)
  })

  it("supports an explicit host allowlist", () => {
    const allowed = parseAllowedJellyfinHosts("media.example.com, media.internal:8920")
    expect(validateJellyfinUrl("https://media.example.com", allowed).ok).toBe(true)
    expect(validateJellyfinUrl("https://media.internal:8920/jellyfin", allowed).ok).toBe(true)
  })
})
