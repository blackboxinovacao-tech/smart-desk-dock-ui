"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Disc,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { useDockDataSource } from "@/components/dock-runtime-provider"
import { JELLYFIN_AUTH_CHANGED_EVENT } from "@/lib/jellyfin-auth"
import {
  jellyfinIntegrationStatusSchema,
  jellyfinMusicApiResponseSchema,
  type JellyfinIntegrationStatus,
  type JellyfinMusicApiResponse,
  type JellyfinTrack,
  type JellyfinAlbum,
} from "@/lib/operations/contracts"

type ViewMode = "player" | "catalog"
type CatalogTab = "recent" | "tracks" | "albums"
type RepeatMode = "off" | "all" | "one"

const PAGE_SIZE = 8
const ALBUM_PAGE_SIZE = 50
const EMPTY_STATUS: JellyfinIntegrationStatus = {
  connected: false,
  url: null,
  displayName: null,
  serverName: null,
  serverVersion: null,
}

function formatTime(seconds: number) {
  if (!seconds || isNaN(seconds) || seconds < 0) return "0:00"
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${secs.toString().padStart(2, "0")}`
}

function playbackTicks(audio: HTMLAudioElement | null) {
  return Math.max(0, Math.round((audio?.currentTime ?? 0) * 10_000_000))
}

export function JellyfinMusicPanel() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const lastProgressAtRef = useRef(0)

  const [status, setStatus] = useState<JellyfinIntegrationStatus>(EMPTY_STATUS)
  const [viewMode, setViewMode] = useState<ViewMode>("player")
  const [catalogTab, setCatalogTab] = useState<CatalogTab>("recent")
  const [catalogOrigin, setCatalogOrigin] = useState<"player" | "catalog">("player")
  const [searchTerm, setSearchTerm] = useState("")
  const [catalogPage, setCatalogPage] = useState(0)
  const [selectedAlbum, setSelectedAlbum] = useState<JellyfinAlbum | null>(null)
  const [selectedGenre, setSelectedGenre] = useState<string>("")
  const [selectedYear, setSelectedYear] = useState<string>("")
  const [availableGenres, setAvailableGenres] = useState<string[]>([])
  const [availableYears, setAvailableYears] = useState<number[]>([])

  // Player state
  const [queue, setQueue] = useState<JellyfinTrack[]>([])
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(-1)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(80)
  const [isMuted, setIsMuted] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<RepeatMode>("all")
  const [playbackError, setPlaybackError] = useState<string | null>(null)

  const currentTrack = useMemo(() => {
    if (currentTrackIndex >= 0 && currentTrackIndex < queue.length) {
      return queue[currentTrackIndex] ?? null
    }
    return null
  }, [queue, currentTrackIndex])

  // Auth status check
  const refreshStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/integrations/jellyfin")
      const parsed = response.ok ? jellyfinIntegrationStatusSchema.safeParse(await response.json()) : null
      if (parsed?.success) setStatus(parsed.data)
    } catch {
      setStatus(EMPTY_STATUS)
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
    window.addEventListener(JELLYFIN_AUTH_CHANGED_EVENT, refreshStatus)
    return () => window.removeEventListener(JELLYFIN_AUTH_CHANGED_EVENT, refreshStatus)
  }, [refreshStatus])

  // Load available genres and years filters
  useEffect(() => {
    if (!status.connected) return
    async function loadFilters() {
      try {
        const res = await fetch("/api/jellyfin/music/filters")
        if (res.ok) {
          const data = (await res.json()) as { genres?: string[]; years?: number[] }
          if (Array.isArray(data.genres)) setAvailableGenres(data.genres)
          if (Array.isArray(data.years)) setAvailableYears(data.years)
        }
      } catch {}
    }
    void loadFilters()
  }, [status.connected])

  // Dock data source for initial music catalog
  const fetchMusicCatalog = useCallback(async () => {
    const limit = selectedAlbum ? ALBUM_PAGE_SIZE : PAGE_SIZE
    const query = new URLSearchParams({
      mode: selectedAlbum ? "album-tracks" : catalogTab,
      search: searchTerm.trim(),
      startIndex: String(catalogPage * limit),
      limit: String(limit),
    })
    if (selectedAlbum) query.set("albumId", selectedAlbum.id)
    if (!selectedAlbum && selectedGenre) query.set("genre", selectedGenre)
    if (!selectedAlbum && selectedYear) query.set("year", selectedYear)

    const response = await fetch(`/api/jellyfin/music?${query}`)
    if (!response.ok) {
      throw new Error("Falha ao carregar catálogo de músicas")
    }
    const parsed = jellyfinMusicApiResponseSchema.safeParse(await response.json())
    if (!parsed.success) {
      throw new Error("Resposta inválida do Jellyfin")
    }
    return parsed.data
  }, [catalogPage, catalogTab, searchTerm, selectedAlbum, selectedGenre, selectedYear])

  const musicSource = useDockDataSource<JellyfinMusicApiResponse>("jellyfin-music", fetchMusicCatalog, {
    panelId: "jellyfin-music",
    schema: jellyfinMusicApiResponseSchema,
    activeOnly: false,
  })

  const displayGenres = useMemo(() => {
    const set = new Set<string>(availableGenres)
    if (musicSource.data?.tracks) {
      for (const t of musicSource.data.tracks) {
        for (const g of t.genres) {
          if (g.trim()) set.add(g.trim())
        }
      }
    }
    return Array.from(set).sort()
  }, [availableGenres, musicSource.data?.tracks])

  const displayYears = useMemo(() => {
    const set = new Set<number>(availableYears)
    if (musicSource.data?.albums) {
      for (const a of musicSource.data.albums) {
        if (a.year) set.add(a.year)
      }
    }
    return Array.from(set).sort((a, b) => b - a)
  }, [availableYears, musicSource.data?.albums])

  // Auto-fill initial queue with tracks if queue is empty
  useEffect(() => {
    if (queue.length === 0 && musicSource.data?.tracks && musicSource.data.tracks.length > 0) {
      setQueue(musicSource.data.tracks)
      setCurrentTrackIndex(0)
    }
  }, [musicSource.data, queue.length])

  // Jellyfin Playback Session Reporting
  const report = useCallback((event: "start" | "progress" | "stop", track: JellyfinTrack | null) => {
    if (!track) return
    const audio = audioRef.current
    void fetch("/api/jellyfin/playback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        itemId: track.id,
        positionTicks: playbackTicks(audio),
        paused: audio?.paused ?? true,
        muted: audio?.muted ?? false,
      }),
      keepalive: event === "stop",
    }).catch(() => undefined)
  }, [])

  // Audio event listeners
  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    setCurrentTime(audio.currentTime)
    if (audio.duration && !isNaN(audio.duration)) {
      setDuration(audio.duration)
    }

    const now = Date.now()
    if (now - lastProgressAtRef.current > 10_000) {
      lastProgressAtRef.current = now
      if (currentTrack) report("progress", currentTrack)
    }
  }, [currentTrack, report])

  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    setDuration(audio.duration || 0)
    setPlaybackError(null)
    if (isPlaying) {
      void audio.play().catch(() => setIsPlaying(false))
    }
  }, [isPlaying])

  // Track switching & queue navigation
  const playTrackAtIndex = useCallback((index: number, newQueue?: JellyfinTrack[]) => {
    const activeQ = newQueue ?? queue
    if (index < 0 || index >= activeQ.length) return

    if (currentTrack) {
      report("stop", currentTrack)
    }

    if (newQueue) setQueue(newQueue)
    setCurrentTrackIndex(index)
    setIsPlaying(true)
    setCurrentTime(0)
    setPlaybackError(null)

    const nextTrack = activeQ[index]
    if (audioRef.current && nextTrack) {
      audioRef.current.src = `/api/jellyfin/audio/${nextTrack.id}`
      audioRef.current.currentTime = 0
      void audioRef.current.play().catch(() => {
        setIsPlaying(false)
        setPlaybackError("Erro ao iniciar áudio")
      })
      report("start", nextTrack)
    }
  }, [currentTrack, queue, report])

  const handleNextTrack = useCallback(() => {
    if (queue.length === 0) return

    if (repeat === "one") {
      if (audioRef.current) {
        audioRef.current.currentTime = 0
        void audioRef.current.play()
      }
      return
    }

    if (shuffle && queue.length > 1) {
      let nextIndex = Math.floor(Math.random() * queue.length)
      if (nextIndex === currentTrackIndex) {
        nextIndex = (nextIndex + 1) % queue.length
      }
      playTrackAtIndex(nextIndex)
      return
    }

    const nextIndex = currentTrackIndex + 1
    if (nextIndex < queue.length) {
      playTrackAtIndex(nextIndex)
    } else if (repeat === "all") {
      playTrackAtIndex(0)
    } else {
      setIsPlaying(false)
      if (currentTrack) report("stop", currentTrack)
    }
  }, [currentTrack, currentTrackIndex, playTrackAtIndex, queue.length, repeat, report, shuffle])

  const handlePreviousTrack = useCallback(() => {
    if (queue.length === 0) return

    const audio = audioRef.current
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setCurrentTime(0)
      return
    }

    const prevIndex = currentTrackIndex - 1
    if (prevIndex >= 0) {
      playTrackAtIndex(prevIndex)
    } else if (repeat === "all") {
      playTrackAtIndex(queue.length - 1)
    }
  }, [currentTrackIndex, playTrackAtIndex, queue.length, repeat])

  const handlePlayPause = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !currentTrack) return

    if (audio.paused) {
      void audio.play().then(() => {
        setIsPlaying(true)
        report("start", currentTrack)
      }).catch(() => {
        setIsPlaying(false)
        setPlaybackError("Toque para autorizar áudio no dispositivo")
      })
    } else {
      audio.pause()
      setIsPlaying(false)
      report("progress", currentTrack)
    }
  }, [currentTrack, report])

  const handleSeek = useCallback((value: number[]) => {
    const targetSeconds = value[0] ?? 0
    if (audioRef.current) {
      audioRef.current.currentTime = targetSeconds
      setCurrentTime(targetSeconds)
    }
  }, [])

  const handleVolumeChange = useCallback((value: number[]) => {
    const newVol = value[0] ?? 0
    setVolume(newVol)
    setIsMuted(newVol === 0)
    if (audioRef.current) {
      audioRef.current.volume = newVol / 100
      audioRef.current.muted = newVol === 0
    }
  }, [])

  const toggleMute = useCallback(() => {
    if (!audioRef.current) return
    const nextMuted = !isMuted
    setIsMuted(nextMuted)
    audioRef.current.muted = nextMuted
  }, [isMuted])

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev)
  }, [])

  const cycleRepeat = useCallback(() => {
    setRepeat((prev) => (prev === "off" ? "all" : prev === "all" ? "one" : "off"))
  }, [])

  // Sync volume with element
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume / 100
    }
  }, [isMuted, volume])

  // Handle Album Selection & Opening
  const handleOpenAlbum = useCallback((track?: JellyfinTrack | null, from: "player" | "catalog" = "player") => {
    const target = track ?? currentTrack
    if (!target) return

    setCatalogOrigin(from)
    setSelectedAlbum({
      id: target.albumId || target.id,
      name: target.album || target.name,
      artistName: target.artistName,
      imageUrl: target.imageUrl,
      year: null,
      songCount: null,
    })
    setSearchTerm("")
    setCatalogPage(0)
    setViewMode("catalog")
  }, [currentTrack])

  const handleSelectAlbum = useCallback((album: JellyfinAlbum) => {
    setCatalogOrigin("catalog")
    setSelectedAlbum(album)
    setCatalogTab("tracks")
    setCatalogPage(0)
  }, [])

  // Empty state: not connected
  if (!status.connected) {
    return (
      <section
        aria-labelledby="jellyfin-music-heading"
        className="dock-px flex size-full items-center justify-center overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)] pb-[clamp(1rem,3vh,1.8rem)]"
      >
        <div className="flex max-w-sm flex-col items-center text-center">
          <div className="flex size-[clamp(3rem,8vw,4.5rem)] items-center justify-center rounded-2xl bg-secondary/80 text-muted-foreground shadow-sm">
            <Music className="size-[clamp(1.5rem,4vw,2.25rem)]" aria-hidden="true" />
          </div>
          <h2 id="jellyfin-music-heading" className="mt-3 text-[clamp(0.88rem,2.1vw,1.15rem)] font-semibold text-foreground">
            Músicas do Jellyfin
          </h2>
          <p className="mt-1.5 text-[clamp(0.68rem,1.6vw,0.85rem)] leading-relaxed text-muted-foreground">
            Conecte sua conta do Jellyfin em Configurações para ouvir suas músicas e álbuns diretamente no Dock.
          </p>
        </div>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="jellyfin-music-heading"
      className="dock-px h-full w-full overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)] pb-[clamp(1rem,3vh,1.8rem)]"
    >
      {/* Hidden Native Audio Element */}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleNextTrack}
        onError={() => setPlaybackError("Não foi possível carregar o arquivo de áudio")}
      />

      {/* VIEW: CATALOG / LIBRARY */}
      {viewMode === "catalog" ? (
        <div className="flex h-full min-h-0 flex-col gap-2">
          {/* Row 1: Header Bar with back button, title, and search, cleared from settings gear with pr-14 */}
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border/30 pb-1.5 pr-14">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  if (selectedAlbum) {
                    setSelectedAlbum(null)
                    if (catalogOrigin === "player") {
                      setViewMode("player")
                    } else {
                      setCatalogTab("albums")
                    }
                  } else {
                    setViewMode("player")
                  }
                }}
                className="h-7 gap-1 rounded-lg border-border/50 bg-secondary/40 px-2.5 text-[clamp(0.62rem,1.4vw,0.75rem)] font-medium transition active:scale-[0.96]"
              >
                <ArrowLeft className="size-3.5" />
                <span>
                  {selectedAlbum
                    ? catalogOrigin === "player"
                      ? "Voltar ao Player"
                      : "Voltar aos Álbuns"
                    : "Voltar ao Player"}
                </span>
              </Button>
              {selectedAlbum && catalogOrigin === "player" && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedAlbum(null)
                    setCatalogTab("albums")
                    setCatalogOrigin("catalog")
                  }}
                  className="h-7 px-2 text-[clamp(0.62rem,1.4vw,0.75rem)] text-muted-foreground hover:text-foreground"
                >
                  Biblioteca
                </Button>
              )}
              <span className="hidden sm:inline font-semibold text-[clamp(0.7rem,1.7vw,0.85rem)] text-foreground truncate max-w-[14rem]">
                {selectedAlbum ? `Álbum: ${selectedAlbum.name}` : "Biblioteca de Músicas"}
              </span>
            </div>

            {/* Search Input */}
            <div className="relative ml-auto">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCatalogPage(0) }}
                placeholder={selectedAlbum ? "Buscar na lista do álbum..." : "Buscar música ou álbum..."}
                className="h-7 w-[clamp(8rem,22vw,14rem)] pl-7 pr-2 text-[clamp(0.62rem,1.4vw,0.75rem)]"
              />
            </div>
          </header>

          {/* Row 2: Tabs (Recentes, Músicas, Álbuns) and Pagination Controls */}
          <div className="flex shrink-0 items-center justify-between gap-2">
            {/* Tabs & Filters */}
            {!selectedAlbum ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 rounded-lg bg-secondary/50 p-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={catalogTab === "recent" ? "secondary" : "ghost"}
                    onClick={() => { setCatalogTab("recent"); setCatalogPage(0) }}
                    className={cn(
                      "h-7 px-3 text-[clamp(0.62rem,1.45vw,0.75rem)] font-medium transition active:scale-[0.96]",
                      catalogTab === "recent" ? "bg-accent text-accent-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Recentes
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={catalogTab === "tracks" ? "secondary" : "ghost"}
                    onClick={() => { setCatalogTab("tracks"); setCatalogPage(0) }}
                    className={cn(
                      "h-7 px-3 text-[clamp(0.62rem,1.45vw,0.75rem)] font-medium transition active:scale-[0.96]",
                      catalogTab === "tracks" ? "bg-accent text-accent-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Músicas
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={catalogTab === "albums" ? "secondary" : "ghost"}
                    onClick={() => { setCatalogTab("albums"); setCatalogPage(0) }}
                    className={cn(
                      "h-7 px-3 text-[clamp(0.62rem,1.45vw,0.75rem)] font-medium transition active:scale-[0.96]",
                      catalogTab === "albums" ? "bg-accent text-accent-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Álbuns
                  </Button>
                </div>

                {/* Genre Filter */}
                {displayGenres.length > 0 && (
                  <select
                    value={selectedGenre}
                    onChange={(e) => { setSelectedGenre(e.target.value); setCatalogPage(0) }}
                    className={cn(
                      "h-7 rounded-lg border px-2 text-[clamp(0.58rem,1.35vw,0.7rem)] text-foreground outline-none focus:border-ring cursor-pointer",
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
                    onChange={(e) => { setSelectedYear(e.target.value); setCatalogPage(0) }}
                    className={cn(
                      "h-7 rounded-lg border px-2 text-[clamp(0.58rem,1.35vw,0.7rem)] text-foreground outline-none focus:border-ring cursor-pointer",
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
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => { setSelectedGenre(""); setSelectedYear(""); setCatalogPage(0) }}
                    className="h-7 px-2 text-[clamp(0.56rem,1.3vw,0.68rem)] text-muted-foreground hover:text-foreground"
                  >
                    Limpar
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                {selectedAlbum.imageUrl && (
                  <div className="relative size-7 shrink-0 overflow-hidden rounded border border-border/40 bg-secondary">
                    <Image src={selectedAlbum.imageUrl} alt="" fill unoptimized className="object-cover" />
                  </div>
                )}
                <div className="min-w-0">
                  <span className="truncate block text-[clamp(0.68rem,1.5vw,0.82rem)] font-semibold text-foreground leading-tight">
                    {selectedAlbum.name}
                  </span>
                  <span className="truncate block text-[clamp(0.55rem,1.3vw,0.66rem)] text-muted-foreground leading-tight mt-0.5">
                    {selectedAlbum.artistName ?? "Artista Desconhecido"} · {musicSource.data?.totalCount ?? 0} {musicSource.data?.totalCount === 1 ? "faixa" : "faixas"}
                  </span>
                </div>
                {musicSource.data?.tracks && musicSource.data.tracks.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      playTrackAtIndex(0, musicSource.data?.tracks)
                      setViewMode("player")
                    }}
                    className="ml-2 h-7 gap-1 rounded-md bg-foreground px-2.5 text-[clamp(0.6rem,1.35vw,0.72rem)] font-medium text-background transition active:scale-[0.96] hover:bg-foreground/90"
                  >
                    <Play className="size-3 fill-current" />
                    <span>Tocar Álbum</span>
                  </Button>
                )}
              </div>
            )}

            {/* Pagination & Count */}
            <div className="flex items-center gap-1.5 ml-auto shrink-0">
              <span className="font-mono text-[clamp(0.55rem,1.2vw,0.66rem)] tabular-nums text-muted-foreground">
                {musicSource.data && musicSource.data.totalCount > 0
                  ? `${Math.min((catalogPage + 1) * (selectedAlbum ? ALBUM_PAGE_SIZE : PAGE_SIZE), musicSource.data.totalCount)} de ${musicSource.data.totalCount}`
                  : ""}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                disabled={catalogPage === 0}
                onClick={() => setCatalogPage((p) => Math.max(0, p - 1))}
                className="size-7 rounded-md border-border/50 bg-secondary/30 transition active:scale-[0.96]"
                aria-label="Página anterior"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                disabled={!musicSource.data || (catalogPage + 1) * (selectedAlbum ? ALBUM_PAGE_SIZE : PAGE_SIZE) >= musicSource.data.totalCount}
                onClick={() => setCatalogPage((p) => p + 1)}
                className="size-7 rounded-md border-border/50 bg-secondary/30 transition active:scale-[0.96]"
                aria-label="Próxima página"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>

          {/* Catalog Content Grid */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {catalogTab === "albums" && !selectedAlbum ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {musicSource.data?.albums.map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => handleSelectAlbum(album)}
                    className="group flex flex-col items-center rounded-lg border border-border/40 bg-secondary/20 p-2 text-center transition active:scale-[0.98] hover:bg-secondary/40"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-md bg-secondary/80">
                      {album.imageUrl ? (
                        <Image src={album.imageUrl} alt="" fill unoptimized className="object-cover" />
                      ) : (
                        <div className="flex size-full items-center justify-center text-muted-foreground">
                          <Disc className="size-8 opacity-40" />
                        </div>
                      )}
                    </div>
                    <span className="mt-1.5 line-clamp-1 w-full text-[clamp(0.65rem,1.5vw,0.78rem)] font-medium text-foreground">
                      {album.name}
                    </span>
                    <span className="line-clamp-1 w-full text-[clamp(0.55rem,1.3vw,0.68rem)] text-muted-foreground">
                      {album.artistName ?? "Vários Artistas"}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {musicSource.data?.tracks.map((track, idx) => {
                  const isCurrent = currentTrack?.id === track.id
                  return (
                    <div
                      key={track.id}
                      className={cn(
                        "group/row flex items-center gap-2 rounded-lg border p-1.5 text-left transition",
                        isCurrent
                          ? "border-accent bg-secondary/60 text-foreground"
                          : "border-border/40 bg-secondary/20 hover:bg-secondary/40"
                      )}
                    >
                      {/* Album art thumbnail: if not in selectedAlbum view, click it to open the album */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (!selectedAlbum) {
                            handleOpenAlbum(track, "catalog")
                          } else {
                            playTrackAtIndex(idx, musicSource.data?.tracks)
                            setViewMode("player")
                          }
                        }}
                        title={!selectedAlbum && track.album ? `Ver faixas do álbum "${track.album}"` : `Tocar ${track.name}`}
                        className={cn(
                          "group/thumb relative size-10 shrink-0 overflow-hidden rounded bg-secondary transition",
                          !selectedAlbum ? "cursor-pointer hover:ring-2 hover:ring-accent/70" : "cursor-pointer"
                        )}
                      >
                        {track.imageUrl ? (
                          <Image src={track.imageUrl} alt="" fill unoptimized className="object-cover" />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <Disc className="size-5 opacity-40" />
                          </div>
                        )}
                        {!selectedAlbum && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover/thumb:opacity-100">
                            <ListMusic className="size-3.5 text-white" />
                          </div>
                        )}
                      </button>

                      {/* Click track title to play */}
                      <button
                        type="button"
                        onClick={() => {
                          playTrackAtIndex(idx, musicSource.data?.tracks)
                          setViewMode("player")
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer transition active:scale-[0.99]"
                      >
                        <p className={cn("truncate text-[clamp(0.68rem,1.6vw,0.82rem)] font-medium", isCurrent && "text-foreground font-semibold")}>
                          {track.trackNumber ? `${track.trackNumber}. ` : ""}{track.name}
                        </p>
                        <p className="truncate text-[clamp(0.58rem,1.35vw,0.7rem)] text-muted-foreground">
                          {track.artistName} {track.album && !selectedAlbum ? `· ${track.album}` : ""}
                        </p>
                      </button>

                      <span className="shrink-0 font-mono text-[clamp(0.55rem,1.3vw,0.65rem)] text-muted-foreground tabular-nums pr-1">
                        {formatTime(track.durationMs / 1000)}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* VIEW: MAIN PLAYER (COCKPIT 2-COLUMN LAYOUT) */
        <div className="flex h-full min-h-0 flex-col justify-between">
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(9rem,0.75fr)_minmax(0,1.35fr)] items-center gap-[clamp(1rem,3vw,2.5rem)]">
            {/* Left Column: Big Album Art (Click to list album tracks) */}
            <div className="flex min-h-0 items-center justify-center">
              <button
                type="button"
                onClick={() => handleOpenAlbum(currentTrack, "player")}
                disabled={!currentTrack}
                title={currentTrack?.album ? `Ver faixas do álbum "${currentTrack.album}"` : "Ver faixas do álbum"}
                aria-label={currentTrack?.album ? `Ver faixas do álbum ${currentTrack.album}` : "Ver faixas do álbum"}
                className={cn(
                  "group relative aspect-square h-[min(60vh,19rem)] max-h-full max-w-full overflow-hidden rounded-xl border border-border/50 bg-secondary/40 shadow-inner text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  currentTrack ? "cursor-pointer hover:border-accent/80 hover:ring-2 hover:ring-accent/30 active:scale-[0.98]" : "cursor-default"
                )}
              >
                {currentTrack?.imageUrl ? (
                  <>
                    <Image
                      src={currentTrack.imageUrl}
                      alt={currentTrack.album ?? currentTrack.name}
                      fill
                      unoptimized
                      priority
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                      draggable={false}
                    />
                    {/* Hover indicator overlay */}
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 backdrop-blur-[1px] transition-opacity duration-200 group-hover:opacity-100">
                      <div className="flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1.5 text-[clamp(0.62rem,1.4vw,0.75rem)] font-medium text-foreground shadow-md">
                        <ListMusic className="size-3.5 text-accent" />
                        <span>Ver álbum</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground">
                    <Disc className="size-16 opacity-30 animate-[spin_10s_linear_infinite]" />
                    <span className="text-[clamp(0.6rem,1.4vw,0.72rem)] opacity-40">Jellyfin Audio</span>
                  </div>
                )}
              </button>
            </div>

            {/* Right Column: Track Info + Controls */}
            <div className="flex min-w-0 flex-col gap-[clamp(0.45rem,1.35vh,0.85rem)]">
              {/* Header Badge */}
              <div className="flex items-center justify-between pr-14">
                <span className="text-[clamp(0.62rem,1.5vw,0.75rem)] font-semibold uppercase tracking-wider text-muted-foreground">
                  Jellyfin · {isPlaying ? "Tocando agora" : "Pausado"}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setViewMode("catalog")}
                  className="h-7 gap-1.5 rounded-full border-border/60 bg-secondary/50 px-3 text-[clamp(0.62rem,1.4vw,0.75rem)] font-medium transition active:scale-[0.96] hover:bg-secondary"
                >
                  <ListMusic className="size-3.5" />
                  <span>Biblioteca</span>
                </Button>
              </div>

              {/* Title & Artist */}
              <div className="min-w-0">
                <h1 className="truncate text-[clamp(1.35rem,3.8vw,2.5rem)] font-bold leading-tight text-foreground">
                  {currentTrack?.name ?? "Nenhuma música selecionada"}
                </h1>
                <p className="mt-0.5 truncate text-[clamp(0.8rem,2vw,1.1rem)] text-muted-foreground">
                  {currentTrack?.artistName ?? "Selecione uma faixa da biblioteca"}
                </p>
                {currentTrack?.album && (
                  <button
                    type="button"
                    onClick={() => handleOpenAlbum(currentTrack, "player")}
                    title={`Ver faixas do álbum "${currentTrack.album}"`}
                    className="mt-0.5 block truncate text-[clamp(0.68rem,1.6vw,0.85rem)] text-muted-foreground/70 hover:text-foreground hover:underline transition text-left cursor-pointer"
                  >
                    {currentTrack.album}
                  </button>
                )}
              </div>

              {/* Progress Slider */}
              <div className="space-y-1">
                <Slider
                  value={[currentTime]}
                  min={0}
                  max={duration || 100}
                  step={1}
                  disabled={!currentTrack}
                  aria-label="Progresso da música"
                  onValueChange={handleSeek}
                  className="cursor-pointer"
                />
                <div className="flex justify-between font-mono text-[clamp(0.58rem,1.35vw,0.7rem)] text-muted-foreground tabular-nums">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex items-center justify-center gap-[clamp(0.65rem,1.8vw,1.2rem)]">
                {/* Shuffle */}
                <Button
                  size="icon-lg"
                  variant="ghost"
                  disabled={!currentTrack}
                  aria-label={shuffle ? "Desativar aleatório" : "Ativar aleatório"}
                  onClick={toggleShuffle}
                  className={cn(
                    "size-[clamp(2.1rem,4.6vw,2.8rem)] rounded-full transition active:scale-[0.96]",
                    shuffle ? "text-foreground bg-secondary" : "text-muted-foreground"
                  )}
                >
                  <Shuffle className="size-[clamp(0.95rem,2.3vw,1.2rem)]" />
                </Button>

                {/* Previous */}
                <Button
                  size="icon-lg"
                  variant="ghost"
                  disabled={!currentTrack}
                  aria-label="Faixa anterior"
                  onClick={handlePreviousTrack}
                  className="size-[clamp(2.25rem,5vw,3rem)] rounded-full transition active:scale-[0.96]"
                >
                  <SkipBack className="size-[clamp(1.1rem,2.8vw,1.4rem)]" fill="currentColor" />
                </Button>

                {/* Play / Pause */}
                <Button
                  size="icon-lg"
                  disabled={!currentTrack}
                  aria-label={isPlaying ? "Pausar" : "Tocar"}
                  onClick={handlePlayPause}
                  className="size-[clamp(3.1rem,6.8vw,4.2rem)] rounded-full bg-foreground text-background shadow-md transition active:scale-[0.96] hover:bg-foreground/90"
                >
                  {isPlaying ? (
                    <Pause className="size-[clamp(1.3rem,3.5vw,1.75rem)]" fill="currentColor" />
                  ) : (
                    <Play className="ml-0.5 size-[clamp(1.3rem,3.5vw,1.75rem)]" fill="currentColor" />
                  )}
                </Button>

                {/* Next */}
                <Button
                  size="icon-lg"
                  variant="ghost"
                  disabled={!currentTrack}
                  aria-label="Próxima faixa"
                  onClick={handleNextTrack}
                  className="size-[clamp(2.25rem,5vw,3rem)] rounded-full transition active:scale-[0.96]"
                >
                  <SkipForward className="size-[clamp(1.1rem,2.8vw,1.4rem)]" fill="currentColor" />
                </Button>

                {/* Repeat */}
                <Button
                  size="icon-lg"
                  variant="ghost"
                  disabled={!currentTrack}
                  aria-label={`Repetir: ${repeat}`}
                  onClick={cycleRepeat}
                  className={cn(
                    "size-[clamp(2.1rem,4.6vw,2.8rem)] rounded-full transition active:scale-[0.96]",
                    repeat !== "off" ? "text-foreground bg-secondary" : "text-muted-foreground"
                  )}
                >
                  {repeat === "one" ? (
                    <Repeat1 className="size-[clamp(0.95rem,2.3vw,1.2rem)]" />
                  ) : (
                    <Repeat className="size-[clamp(0.95rem,2.3vw,1.2rem)]" />
                  )}
                </Button>
              </div>

              {/* Volume Bar & Feedback */}
              <div className="flex items-center gap-2 rounded-md bg-secondary/30 px-3 py-1.5">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={toggleMute}
                  aria-label={isMuted ? "Desmutar" : "Mutar"}
                  className="size-6 text-muted-foreground hover:text-foreground"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="size-3.5" />
                  ) : (
                    <Volume2 className="size-3.5" />
                  )}
                </Button>
                <Slider
                  value={[isMuted ? 0 : volume]}
                  min={0}
                  max={100}
                  step={5}
                  aria-label="Volume"
                  onValueChange={handleVolumeChange}
                  className="w-[clamp(5rem,14vw,9rem)]"
                />
                <span className="font-mono text-[clamp(0.55rem,1.3vw,0.68rem)] text-muted-foreground tabular-nums">
                  {isMuted ? "0%" : `${volume}%`}
                </span>
                {playbackError && (
                  <span className="ml-auto line-clamp-1 text-[clamp(0.55rem,1.3vw,0.68rem)] text-destructive">
                    {playbackError}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
