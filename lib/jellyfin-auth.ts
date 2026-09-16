export const JELLYFIN_AUTH_CHANGED_EVENT = "focus-dock:jellyfin-auth-changed"

export function notifyJellyfinAuthChanged() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(JELLYFIN_AUTH_CHANGED_EVENT))
}
