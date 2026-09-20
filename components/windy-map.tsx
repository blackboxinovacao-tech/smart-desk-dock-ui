"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Compass } from "lucide-react"
import { cn } from "@/lib/utils"

type WindyOverlay = "rain" | "wind" | "temp" | "clouds"

interface OverlayOption {
  id: WindyOverlay
  label: string
}

const OVERLAY_OPTIONS: OverlayOption[] = [
  { id: "rain", label: "Chuva / Radar" },
  { id: "wind", label: "Vento" },
  { id: "temp", label: "Temperatura" },
  { id: "clouds", label: "Nuvens" },
]

const DEFAULT_COORDS = {
  lat: -15.886953,
  lon: -47.813873,
  location: "Brasília",
}

export function WindyMap() {
  const [interactive, setInteractive] = useState(false)
  const [overlay, setOverlay] = useState<WindyOverlay>("rain")
  const [coords, setCoords] = useState(DEFAULT_COORDS)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const touchStartRef = useRef<{ x: number; y: number; page: number } | null>(null)

  const exit = useCallback(() => setInteractive(false), [])

  // Listen for voice commands to change overlay (e.g. from GPT-Live agent)
  useEffect(() => {
    const handleOverlayChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ overlay: string }>
      if (customEvent.detail?.overlay) {
        const targetOverlay = customEvent.detail.overlay as WindyOverlay
        if (["rain", "wind", "temp", "clouds"].includes(targetOverlay)) {
          setOverlay(targetOverlay)
        }
      }
    }
    window.addEventListener("focusdock:windy-overlay", handleOverlayChange)
    return () => window.removeEventListener("focusdock:windy-overlay", handleOverlayChange)
  }, [])

  // Load weather location from profile if configured
  useEffect(() => {
    async function loadProfileCoords() {
      try {
        const response = await fetch("/api/profile")
        if (!response.ok) return
        const data = (await response.json()) as {
          profile?: { weatherLat?: number | null; weatherLon?: number | null; weatherLocation?: string | null }
        }
        if (data?.profile?.weatherLat && data?.profile?.weatherLon) {
          setCoords({
            lat: data.profile.weatherLat,
            lon: data.profile.weatherLon,
            location: data.profile.weatherLocation?.trim() || "Local",
          })
        }
      } catch {
        // Keep default coordinates
      }
    }
    void loadProfileCoords()
  }, [])

  const scrollCarouselBy = useCallback((direction: -1 | 1, fromPage?: number) => {
    const carousel = wrapperRef.current?.closest<HTMLElement>("[data-dock-carousel]")
    if (!carousel) return

    const currentPage = fromPage ?? Math.round(carousel.scrollLeft / carousel.clientWidth)
    const maxPage = Math.max(0, Math.round(carousel.scrollWidth / carousel.clientWidth) - 1)
    const nextPage = Math.min(maxPage, Math.max(0, currentPage + direction))
    carousel.scrollTo({ left: carousel.clientWidth * nextPage, behavior: "smooth" })
  }, [])

  const handleSwipeStart = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
    if (interactive) return
    const touch = event.touches[0]
    const carousel = wrapperRef.current?.closest<HTMLElement>("[data-dock-carousel]")
    const page = carousel ? Math.round(carousel.scrollLeft / carousel.clientWidth) : 0
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, page }
  }, [interactive])

  const handleSwipeEnd = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
    if (interactive) return
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start) return

    const touch = event.changedTouches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y

    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.2) return
    scrollCarouselBy(dx > 0 ? -1 : 1, start.page)
  }, [interactive, scrollCarouselBy])

  // iOS Safari workaround: force synchronous reflow after exiting interactive
  // mode to release the iframe's touch event capture (WebKit bug).
  useLayoutEffect(() => {
    if (interactive) return
    const el = wrapperRef.current
    if (!el) return
    el.style.display = "none"
    void el.offsetHeight
    el.style.display = ""
  }, [interactive])

  useEffect(() => {
    if (!interactive) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exit()
    }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [interactive, exit])

  const embedUrl = useMemo(() => {
    const params = new URLSearchParams({
      type: "map",
      location: "coordinates",
      metricRain: "mm",
      metricTemp: "°C",
      metricWind: "km/h",
      zoom: "10",
      overlay,
      product: "ecmwf",
      level: "surface",
      lat: String(coords.lat),
      lon: String(coords.lon),
      message: "true",
    })
    return `https://embed.windy.com/embed.html?${params.toString()}`
  }, [coords.lat, coords.lon, overlay])

  return (
    <section
      aria-labelledby="windy-heading"
      className="dock-px flex size-full min-h-0 items-center overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)] pb-[clamp(1rem,3vh,1.8rem)]"
    >
      <div className="grid size-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-[clamp(0.35rem,1vh,0.6rem)] overflow-hidden">
        {/* Cockpit Header with Layer Selector and Safety Margin for Settings Gear */}
        <header className="flex min-w-0 items-center justify-between gap-2 border-b border-border/25 pb-[clamp(0.35rem,1vh,0.55rem)] pr-14">
          <div className="flex min-w-0 items-center gap-2">
            <Compass className="size-[clamp(0.9rem,2vw,1.1rem)] shrink-0 text-muted-foreground" />
            <h2 id="windy-heading" className="shrink-0 text-[clamp(0.72rem,1.8vw,0.9rem)] font-semibold text-foreground">
              Radar & Clima
            </h2>
            {coords.location && (
              <span className="hidden sm:inline truncate rounded-md bg-secondary/60 px-2 py-0.5 text-[clamp(0.55rem,1.2vw,0.66rem)] font-medium text-muted-foreground">
                {coords.location}
              </span>
            )}
          </div>

          {/* Layer Selector Pills */}
          <div className="flex items-center gap-1 rounded-lg bg-secondary/35 p-0.5 shrink-0">
            {OVERLAY_OPTIONS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setOverlay(id)}
                className={cn(
                  "min-h-7 rounded-md px-2.5 text-[clamp(0.56rem,1.35vw,0.68rem)] font-medium transition-[background-color,color,transform] active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  overlay === id
                    ? "bg-accent text-accent-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground",
                )}
                aria-pressed={overlay === id}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {/* Map Canvas Frame */}
        <div
          className={cn(
            "relative size-full min-h-0 overflow-hidden rounded-xl border border-border/35 bg-card",
            interactive ? "ring-1 ring-accent/60" : "",
          )}
        >
          <div ref={wrapperRef} className={cn("size-full", !interactive && "pointer-events-none")}>
            <iframe
              key={embedUrl}
              src={embedUrl}
              title="Mapa do Clima Windy"
              className={cn("size-full border-0", !interactive && "pointer-events-none")}
              loading="lazy"
              allow="fullscreen"
            />
          </div>

          {/* Inactive mode: Touch overlay for carousel swiping + center bottom pill to interact */}
          {!interactive && (
            <>
              <div
                className="absolute inset-0 z-10 touch-pan-x cursor-pointer"
                aria-hidden="true"
                onTouchStart={handleSwipeStart}
                onTouchEnd={handleSwipeEnd}
                onClick={() => setInteractive(true)}
              />
              <button
                type="button"
                onClick={() => setInteractive(true)}
                className="absolute bottom-[clamp(0.6rem,1.8vh,1rem)] left-1/2 z-20 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-background/90 px-3.5 py-1.5 text-[clamp(0.6rem,1.4vw,0.72rem)] font-medium text-foreground backdrop-blur-md shadow-xs transition-[background-color,transform] hover:bg-background active:scale-[0.96] cursor-pointer"
              >
                <span>Toque para navegar no mapa</span>
              </button>
            </>
          )}

          {/* Interactive mode: Clear Top-Left Back Button away from settings gear and map controls */}
          {interactive && (
            <div className="absolute left-[clamp(0.5rem,1.5vw,0.8rem)] top-[clamp(0.5rem,1.5vh,0.8rem)] z-20 flex items-center gap-2">
              <button
                type="button"
                onClick={exit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/50 bg-background/95 px-3 py-1.5 text-[clamp(0.6rem,1.4vw,0.74rem)] font-medium text-foreground backdrop-blur-md shadow-sm transition-[background-color,transform] hover:bg-background active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                aria-label="Voltar ao carrossel de painéis"
              >
                <ArrowLeft className="size-3.5" />
                <span>Voltar ao carrossel</span>
              </button>
              <span className="hidden sm:inline rounded-md bg-black/60 px-2 py-1 text-[clamp(0.55rem,1.2vw,0.66rem)] text-white/80 backdrop-blur-sm">
                Esc para sair
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
