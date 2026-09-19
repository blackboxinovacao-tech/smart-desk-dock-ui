"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import Image from "next/image"
import { ArrowLeft, ChevronLeft, ChevronRight, Clapperboard, Clock3, Play, Search, Star, X } from "lucide-react"
import { DockDataSourceError, useDockDataSource, useDockRuntime } from "@/components/dock-runtime-provider"
import { JELLYFIN_AUTH_CHANGED_EVENT } from "@/lib/jellyfin-auth"
import { cn } from "@/lib/utils"
import {
  jellyfinIntegrationStatusSchema,
  jellyfinMoviesApiResponseSchema,
  type JellyfinIntegrationStatus,
  type JellyfinMovie,
} from "@/lib/operations/contracts"

type CatalogMode = "recent" | "resume" | "az"

const PAGE_SIZE = 5
const EMPTY_STATUS: JellyfinIntegrationStatus = {
  connected: false,
  url: null,
  displayName: null,
  serverName: null,
  serverVersion: null,
}

function formatRuntime(minutes: number | null) {
  if (!minutes) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours}h ${rest}min` : `${rest}min`
}

function playbackTicks(video: HTMLVideoElement | null) {
  return Math.max(0, Math.round((video?.currentTime ?? 0) * 10_000_000))
}

function MovieArtwork({ movie, backdrop = false }: { movie: JellyfinMovie; backdrop?: boolean }) {
  const imageUrl = backdrop ? movie.backdropUrl ?? movie.imageUrl : movie.imageUrl
  if (!imageUrl) {
    return (
      <div className="flex size-full items-center justify-center bg-secondary text-muted-foreground">
        <Clapperboard className="size-[clamp(1.2rem,4vw,2rem)]" aria-hidden="true" />
      </div>
    )
  }
  return <Image src={imageUrl} alt="" fill unoptimized sizes={backdrop ? "100vw" : "20vw"} className="object-cover" draggable={false} />
}

function JellyfinPlayer({ movie, onClose, isActive }: { movie: JellyfinMovie; onClose: () => void; isActive: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const lastProgressAtRef = useRef(0)
  const stoppedRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [showControls, setShowControls] = useState(true)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const startHideTimer = useCallback(() => {
    clearHideTimer()
    hideTimerRef.current = setTimeout(() => {
      const video = videoRef.current
      if (video && !video.paused) {
        setShowControls(false)
      }
    }, 3000)
  }, [clearHideTimer])

  const handleActivity = useCallback(() => {
    setShowControls(true)
    startHideTimer()
  }, [startHideTimer])

  useEffect(() => {
    startHideTimer()
    return () => clearHideTimer()
  }, [clearHideTimer, startHideTimer])

  const report = useCallback((event: "start" | "progress" | "stop", video: HTMLVideoElement | null) => {
    void fetch("/api/jellyfin/playback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        itemId: movie.id,
        positionTicks: playbackTicks(video),
        paused: video?.paused ?? false,
        muted: video?.muted ?? false,
      }),
      keepalive: event === "stop",
    }).catch(() => undefined)
  }, [movie.id])

  const stop = useCallback(() => {
    if (stoppedRef.current) return
    stoppedRef.current = true
    report("stop", videoRef.current)
  }, [report])

  const closePlayer = useCallback(() => {
    stop()
    onClose()
  }, [onClose, stop])

  useEffect(() => () => stop(), [stop])

  // Escape key listener to exit player
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closePlayer()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [closePlayer])

  useEffect(() => {
    if (isActive) return
    const video = videoRef.current
    if (video && !video.paused) video.pause()
  }, [isActive])

  useEffect(() => {
    const pauseVideo = () => {
      const video = videoRef.current
      if (video && !video.paused) video.pause()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") pauseVideo()
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("blur", pauseVideo)
    window.addEventListener("pagehide", pauseVideo)

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("blur", pauseVideo)
      window.removeEventListener("pagehide", pauseVideo)
    }
  }, [])

  function handleLoadedMetadata() {
    const video = videoRef.current
    if (!video) return
    const resumeAt = movie.playbackPositionTicks / 10_000_000
    if (resumeAt > 10 && resumeAt < video.duration - 20) video.currentTime = resumeAt
  }

  function handleTimeUpdate() {
    const now = Date.now()
    if (now - lastProgressAtRef.current < 10_000) return
    lastProgressAtRef.current = now
    report("progress", videoRef.current)
  }

  return (
    <section
      aria-label={`Reproduzindo ${movie.name}`}
      onMouseMove={handleActivity}
      onTouchStart={handleActivity}
      onClick={handleActivity}
      onKeyDown={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      className={cn(
        "fixed inset-0 z-[60] flex size-full items-center justify-center overflow-hidden bg-black select-none pointer-events-auto",
        !showControls && "cursor-none"
      )}
    >
      <video
        ref={videoRef}
        src={`/api/jellyfin/stream/${movie.id}`}
        poster={movie.backdropUrl ?? movie.imageUrl ?? undefined}
        controls
        autoPlay
        playsInline
        preload="metadata"
        controlsList="nodownload"
        className="size-full object-contain"
        onLoadedMetadata={handleLoadedMetadata}
        onPlaying={() => {
          report("start", videoRef.current)
          startHideTimer()
        }}
        onPause={() => {
          report("progress", videoRef.current)
          setShowControls(true)
          clearHideTimer()
        }}
        onTimeUpdate={handleTimeUpdate}
        onEnded={() => { stop(); onClose() }}
        onError={() => setError("O formato não pôde ser reproduzido neste navegador.")}
      />

      {/* Top Floating Controls Overlay */}
      <div
        className={cn(
          "absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/85 via-black/40 to-transparent p-[clamp(0.75rem,2vw,1.25rem)] transition-opacity duration-300",
          showControls ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
      >
        <button
          type="button"
          onClick={closePlayer}
          className="flex items-center gap-2 rounded-full border border-white/20 bg-black/60 px-3.5 py-1.5 text-white backdrop-blur-md transition-[background-color,transform] duration-150 hover:bg-black/90 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
          aria-label="Voltar ao catálogo de filmes"
        >
          <ArrowLeft className="size-4" />
          <span className="text-[clamp(0.68rem,1.5vw,0.82rem)] font-medium truncate max-w-[min(20rem,50vw)]">
            {movie.name}
          </span>
        </button>

        <button
          type="button"
          onClick={closePlayer}
          className="flex size-9 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-md transition-[background-color,transform] duration-150 hover:bg-black/90 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
          aria-label="Fechar player"
        >
          <X className="size-4" />
        </button>
      </div>

      {error && (
        <div role="alert" className="absolute inset-x-3 bottom-16 z-20 rounded-lg border border-destructive/50 bg-black/90 px-3 py-2 text-center text-[clamp(0.62rem,1.5vw,0.76rem)] text-white">
          {error}
        </div>
      )}
    </section>
  )
}

export function JellyfinPanel() {
  const { activePanelId } = useDockRuntime()
  const [status, setStatus] = useState<JellyfinIntegrationStatus>(EMPTY_STATUS)
  const [statusReady, setStatusReady] = useState(false)
  const [mode, setMode] = useState<CatalogMode>("recent")
  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [startIndex, setStartIndex] = useState(0)
  const [selectedMovie, setSelectedMovie] = useState<JellyfinMovie | null>(null)
  const [playingMovie, setPlayingMovie] = useState<JellyfinMovie | null>(null)
  const [selectedGenre, setSelectedGenre] = useState<string>("")
  const [selectedYear, setSelectedYear] = useState<string>("")
  const [availableGenres, setAvailableGenres] = useState<string[]>([])
  const [availableYears, setAvailableYears] = useState<number[]>([])

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/integrations/jellyfin")
      const parsed = response.ok ? jellyfinIntegrationStatusSchema.safeParse(await response.json()) : null
      setStatus(parsed?.success ? parsed.data : EMPTY_STATUS)
    } catch {
      setStatus(EMPTY_STATUS)
    } finally {
      setStatusReady(true)
    }
  }, [])

  useEffect(() => {
    if (activePanelId !== "jellyfin") return
    void loadStatus()
    const handleAuthChanged = () => void loadStatus()
    window.addEventListener(JELLYFIN_AUTH_CHANGED_EVENT, handleAuthChanged)
    return () => window.removeEventListener(JELLYFIN_AUTH_CHANGED_EVENT, handleAuthChanged)
  }, [activePanelId, loadStatus])

  useEffect(() => {
    if (!status.connected) return
    async function loadFilters() {
      try {
        const res = await fetch("/api/jellyfin/movies/filters")
        if (res.ok) {
          const data = (await res.json()) as { genres?: string[]; years?: number[] }
          if (Array.isArray(data.genres)) setAvailableGenres(data.genres)
          if (Array.isArray(data.years)) setAvailableYears(data.years)
        }
      } catch {}
    }
    void loadFilters()
  }, [status.connected])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setStartIndex(0)
    }, 300)
    return () => window.clearTimeout(timeout)
  }, [searchInput])

  useEffect(() => {
    if (!selectedMovie) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedMovie(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [selectedMovie])

  const fetchMovies = useCallback(async () => {
    if (!status.connected) {
      return { connected: false, mode, startIndex: 0, totalCount: 0, items: [] }
    }
    const query = new URLSearchParams({ mode, search, startIndex: String(startIndex), limit: String(PAGE_SIZE) })
    if (selectedGenre) query.set("genre", selectedGenre)
    if (selectedYear) query.set("year", selectedYear)
    const response = await fetch(`/api/jellyfin/movies?${query}`)
    if (response.status === 401) throw new DockDataSourceError("UNAUTHORIZED")
    if (!response.ok) throw new DockDataSourceError("UPSTREAM_UNAVAILABLE")
    const parsed = jellyfinMoviesApiResponseSchema.safeParse(await response.json())
    if (!parsed.success) throw new DockDataSourceError("INVALID_RESPONSE")
    return parsed.data
  }, [mode, search, selectedGenre, selectedYear, startIndex, status.connected])

  const moviesSource = useDockDataSource("jellyfin", fetchMovies, {
    panelId: "jellyfin",
    schema: jellyfinMoviesApiResponseSchema,
  })
  const catalog = moviesSource.data

  const displayGenres = useMemo(() => {
    const set = new Set<string>(availableGenres)
    if (catalog?.items) {
      for (const m of catalog.items) {
        for (const g of m.genres) {
          if (g.trim()) set.add(g.trim())
        }
      }
    }
    return Array.from(set).sort()
  }, [availableGenres, catalog?.items])

  const displayYears = useMemo(() => {
    const set = new Set<number>(availableYears)
    if (catalog?.items) {
      for (const m of catalog.items) {
        if (m.year) set.add(m.year)
      }
    }
    return Array.from(set).sort((a, b) => b - a)
  }, [availableYears, catalog?.items])

  function changeMode(nextMode: CatalogMode) {
    setMode(nextMode)
    setStartIndex(0)
    setSelectedMovie(null)
  }

  if (playingMovie) {
    const player = (
      <JellyfinPlayer
        movie={playingMovie}
        isActive={activePanelId === "jellyfin"}
        onClose={() => setPlayingMovie(null)}
      />
    )
    if (typeof document !== "undefined") {
      return createPortal(player, document.body)
    }
    return player
  }

  if (!statusReady) return null

  if (!status.connected) {
    return (
      <section aria-labelledby="jellyfin-heading" className="dock-px flex size-full items-center justify-center overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)] pb-[clamp(1rem,3vh,1.8rem)]">
        <div className="max-w-[clamp(18rem,46vw,29rem)] text-center">
          <Clapperboard className="mx-auto mb-2 size-[clamp(1.3rem,3.2vw,1.8rem)] text-muted-foreground" />
          <h2 id="jellyfin-heading" className="text-[clamp(0.85rem,2vw,1.1rem)] font-semibold">Filmes</h2>
          <p className="mt-1 text-[clamp(0.6rem,1.4vw,0.72rem)] text-muted-foreground">
            Conecte sua conta do Jellyfin em Configurações para navegar e assistir aos filmes.
          </p>
        </div>
      </section>
    )
  }

  if (selectedMovie) {
    const runtime = formatRuntime(selectedMovie.runtimeMinutes)
    return (
      <section aria-labelledby="jellyfin-movie-heading" className="dock-px flex size-full min-h-0 items-center overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)] pb-[clamp(1rem,3vh,1.8rem)]">
        <div className="relative grid size-full min-h-0 grid-cols-[clamp(7.5rem,22vw,11rem)_minmax(0,1fr)] gap-[clamp(0.8rem,2.5vw,1.5rem)] overflow-hidden rounded-xl border border-border/35 bg-card p-[clamp(0.65rem,1.6vw,1rem)]">
          {selectedMovie.backdropUrl && (
            <div className="pointer-events-none absolute inset-0 opacity-[0.08]">
              <MovieArtwork movie={selectedMovie} backdrop />
            </div>
          )}
          <div className="relative min-h-0 overflow-hidden rounded-lg border border-border/35 bg-secondary">
            <MovieArtwork movie={selectedMovie} />
          </div>
          <div className="relative flex min-w-0 flex-col justify-center overflow-hidden">
            <div className="mb-1 flex items-center justify-between gap-2 pr-14">
              <button
                type="button"
                onClick={() => setSelectedMovie(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/50 bg-secondary/50 px-2.5 py-1 text-[clamp(0.62rem,1.4vw,0.74rem)] font-medium text-foreground transition-[background-color,transform] hover:bg-secondary active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                aria-label="Voltar para a biblioteca de filmes"
              >
                <ArrowLeft className="size-3.5" />
                <span>Voltar à biblioteca</span>
              </button>
              <span className="text-[clamp(0.55rem,1.3vw,0.68rem)] uppercase tracking-[0.12em] text-muted-foreground">
                Jellyfin · Filme
              </span>
            </div>
            <h2 id="jellyfin-movie-heading" className="mt-1 line-clamp-2 text-[clamp(1rem,3vw,1.65rem)] font-semibold leading-tight text-foreground">{selectedMovie.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[clamp(0.55rem,1.3vw,0.68rem)] text-muted-foreground">
              {selectedMovie.year && <span>{selectedMovie.year}</span>}
              {runtime && <span className="flex items-center gap-1"><Clock3 className="size-3" />{runtime}</span>}
              {selectedMovie.rating !== null && <span className="flex items-center gap-1"><Star className="size-3" />{selectedMovie.rating.toFixed(1)}</span>}
              {selectedMovie.genres.slice(0, 2).map((genre) => <span key={genre}>{genre}</span>)}
            </div>
            <p className="mt-2 line-clamp-3 max-w-[48rem] text-[clamp(0.62rem,1.55vw,0.78rem)] leading-relaxed text-muted-foreground">{selectedMovie.overview}</p>
            <button
              type="button"
              onClick={() => setPlayingMovie(selectedMovie)}
              className="mt-3 inline-flex min-h-10 w-fit items-center gap-2 rounded-lg bg-accent px-4 text-[clamp(0.66rem,1.55vw,0.78rem)] font-semibold text-accent-foreground transition-transform active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <Play className="size-4 fill-current" />
              {selectedMovie.playbackPositionTicks > 0 && selectedMovie.progressPercent < 95 ? "Continuar" : "Assistir"}
            </button>
          </div>
        </div>
      </section>
    )
  }

  const hasPrevious = startIndex > 0
  const hasNext = Boolean(catalog && startIndex + catalog.items.length < catalog.totalCount)
  const loading = moviesSource.isLoading && !catalog
  const error = moviesSource.state.status === "error" || moviesSource.state.status === "unauthorized"

  return (
    <section aria-labelledby="jellyfin-heading" className="dock-px flex size-full min-h-0 items-center overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)] pb-[clamp(1rem,3vh,1.8rem)]">
      <div className="grid size-full min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-[clamp(0.35rem,1vh,0.6rem)] overflow-hidden">
        <header className="flex min-w-0 items-center gap-2 border-b border-border/25 pb-[clamp(0.35rem,1vh,0.55rem)]">
          <Clapperboard className="size-[clamp(0.9rem,2vw,1.1rem)] shrink-0 text-muted-foreground" />
          <h2 id="jellyfin-heading" className="shrink-0 text-[clamp(0.72rem,1.8vw,0.9rem)] font-semibold">Filmes</h2>
          <label className="ml-auto flex min-h-8 min-w-0 w-[clamp(10rem,31vw,18rem)] items-center gap-1.5 rounded-lg border border-border/45 bg-secondary/40 px-2 text-muted-foreground focus-within:border-ring">
            <Search className="size-3.5 shrink-0" />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[clamp(0.6rem,1.45vw,0.72rem)] text-foreground outline-none placeholder:text-muted-foreground/60"
              placeholder="Buscar filme"
              aria-label="Buscar filme no Jellyfin"
            />
          </label>
        </header>

        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-secondary/35 p-0.5">
              {([
                ["recent", "Recentes"],
                ["resume", "Continuar"],
                ["az", "A–Z"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => changeMode(value)}
                  className={`min-h-7 rounded-md px-2.5 text-[clamp(0.56rem,1.35vw,0.68rem)] font-medium transition-[background-color,color,transform] active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-ring ${mode === value ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  aria-pressed={mode === value}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Genre Filter */}
            {displayGenres.length > 0 && (
              <select
                value={selectedGenre}
                onChange={(e) => {
                  setSelectedGenre(e.target.value)
                  setStartIndex(0)
                }}
                className={cn(
                  "h-7 max-w-[8.5rem] truncate rounded-lg border px-2 text-[clamp(0.56rem,1.3vw,0.68rem)] text-foreground outline-none focus:border-ring cursor-pointer",
                  selectedGenre ? "border-accent bg-accent/20 font-medium" : "border-border/50 bg-secondary/60"
                )}
                aria-label="Filtrar por gênero"
              >
                <option value="" className="bg-background text-foreground">Gênero: Todos</option>
                {displayGenres.map((g) => (
                  <option key={g} value={g} className="bg-background text-foreground">{g}</option>
                ))}
              </select>
            )}

            {/* Year Filter */}
            {displayYears.length > 0 && (
              <select
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(e.target.value)
                  setStartIndex(0)
                }}
                className={cn(
                  "h-7 rounded-lg border px-2 text-[clamp(0.56rem,1.3vw,0.68rem)] text-foreground outline-none focus:border-ring cursor-pointer",
                  selectedYear ? "border-accent bg-accent/20 font-medium" : "border-border/50 bg-secondary/60"
                )}
                aria-label="Filtrar por ano"
              >
                <option value="" className="bg-background text-foreground">Ano: Todos</option>
                {displayYears.map((y) => (
                  <option key={y} value={String(y)} className="bg-background text-foreground">{y}</option>
                ))}
              </select>
            )}

            {/* Clear filters button */}
            {(selectedGenre || selectedYear) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedGenre("")
                  setSelectedYear("")
                  setStartIndex(0)
                }}
                className="h-7 px-2 text-[clamp(0.54rem,1.25vw,0.66rem)] text-muted-foreground hover:text-foreground transition active:scale-[0.96] cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 ml-auto">
            <span className="mr-1 font-mono text-[clamp(0.5rem,1.2vw,0.62rem)] tabular-nums text-muted-foreground">
              {catalog?.totalCount ?? 0} filmes
            </span>
            <button type="button" disabled={!hasPrevious} onClick={() => setStartIndex(Math.max(0, startIndex - PAGE_SIZE))} className="flex size-8 items-center justify-center rounded-lg border border-border/40 bg-secondary/40 text-muted-foreground transition-transform active:scale-[0.96] disabled:opacity-30" aria-label="Página anterior"><ChevronLeft className="size-4" /></button>
            <button type="button" disabled={!hasNext} onClick={() => setStartIndex(startIndex + PAGE_SIZE)} className="flex size-8 items-center justify-center rounded-lg border border-border/40 bg-secondary/40 text-muted-foreground transition-transform active:scale-[0.96] disabled:opacity-30" aria-label="Próxima página"><ChevronRight className="size-4" /></button>
          </div>
        </div>

        <div className="min-h-0 overflow-hidden">
          {loading && <div className="flex size-full items-center justify-center text-[clamp(0.62rem,1.5vw,0.75rem)] text-muted-foreground">Carregando filmes...</div>}
          {error && <div role="alert" className="flex size-full items-center justify-center text-center text-[clamp(0.62rem,1.5vw,0.75rem)] text-destructive">Não foi possível carregar o catálogo do Jellyfin.</div>}
          {!loading && !error && catalog?.items.length === 0 && <div className="flex size-full items-center justify-center text-[clamp(0.62rem,1.5vw,0.75rem)] text-muted-foreground">Nenhum filme encontrado.</div>}
          {!loading && !error && catalog && catalog.items.length > 0 && (
            <div className="grid size-full grid-cols-5 gap-[clamp(0.4rem,1.4vw,0.8rem)]">
              {catalog.items.map((movie) => (
                <button
                  key={movie.id}
                  type="button"
                  onClick={() => setSelectedMovie(movie)}
                  className="group grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-1 text-left transition-transform active:scale-[0.97] focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="relative min-h-0 overflow-hidden rounded-lg border border-border/35 bg-secondary">
                    <MovieArtwork movie={movie} />
                    {movie.progressPercent > 0 && movie.progressPercent < 95 && (
                      <span className="absolute inset-x-1 bottom-1 h-1 overflow-hidden rounded-full bg-black/65">
                        <span className="block h-full bg-white/80" style={{ width: `${movie.progressPercent}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[clamp(0.58rem,1.35vw,0.7rem)] font-medium leading-tight text-foreground">{movie.name}</span>
                    <span className="mt-0.5 block truncate font-mono text-[clamp(0.48rem,1.1vw,0.57rem)] text-muted-foreground">{movie.year ?? "—"}{movie.runtimeMinutes ? ` · ${formatRuntime(movie.runtimeMinutes)}` : ""}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
