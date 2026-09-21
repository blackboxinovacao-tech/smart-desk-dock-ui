"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import Image from "next/image"
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock3,
  Headphones,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Star,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import { DockDataSourceError, useDockDataSource, useDockRuntime } from "@/components/dock-runtime-provider"
import { JELLYFIN_AUTH_CHANGED_EVENT } from "@/lib/jellyfin-auth"
import { cn } from "@/lib/utils"
import {
  jellyfinIntegrationStatusSchema,
  jellyfinMoviesApiResponseSchema,
  type JellyfinIntegrationStatus,
  type JellyfinMovie,
  type JellyfinPlaybackInfo,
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

function formatPlayerTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00"
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
  }
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
}

function JellyfinPlayer({ movie, onClose, isActive }: { movie: JellyfinMovie; onClose: () => void; isActive: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const lastProgressAtRef = useRef(0)
  const stoppedRef = useRef(false)
  const preservedTimeRef = useRef<number | null>(null)
  const railRef = useRef<HTMLDivElement>(null)

  const [error, setError] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const [scrubTime, setScrubTime] = useState(0)

  const [showControls, setShowControls] = useState(true)
  const [playbackInfo, setPlaybackInfo] = useState<JellyfinPlaybackInfo | null>(null)
  const [selectedAudioIndex, setSelectedAudioIndex] = useState<number | null>(null)
  const [selectedSubtitleIndex, setSelectedSubtitleIndex] = useState<number | null>(null)
  const [showAudioMenu, setShowAudioMenu] = useState(false)
  const [showSubtitleMenu, setShowSubtitleMenu] = useState(false)

  const [brightness, setBrightness] = useState(1.0)
  const [volume, setVolume] = useState(1.0)
  const [hud, setHud] = useState<{ type: "brightness" | "volume"; value: number } | null>(null)
  const hudTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touchStateRef = useRef<{
    x: number
    y: number
    startBrightness: number
    startVolume: number
    isLeft: boolean
    hasMoved: boolean
    startTime: number
  } | null>(null)

  // Fetch playback info (audio and subtitle streams)
  useEffect(() => {
    fetch(`/api/jellyfin/movies/${movie.id}/playback-info`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: JellyfinPlaybackInfo | null) => {
        if (!data) return
        setPlaybackInfo(data)
        const defaultAudio = data.audioStreams.find((s) => s.isDefault) ?? data.audioStreams[0]
        if (defaultAudio) setSelectedAudioIndex(defaultAudio.index)
        const defaultSub = data.subtitleStreams.find((s) => s.isDefault)
        if (defaultSub) setSelectedSubtitleIndex(defaultSub.index)
      })
      .catch(() => undefined)
  }, [movie.id])

  const streamUrl = useMemo(() => {
    const params = new URLSearchParams()
    if (selectedAudioIndex !== null) {
      params.set("audioStreamIndex", String(selectedAudioIndex))
    }
    const qs = params.toString()
    return `/api/jellyfin/stream/${movie.id}${qs ? `?${qs}` : ""}`
  }, [movie.id, selectedAudioIndex])

  // Reload video pipeline cleanly when audio track changes
  useEffect(() => {
    const video = videoRef.current
    if (!video || preservedTimeRef.current === null) return

    const targetTime = preservedTimeRef.current
    const onCanPlay = () => {
      video.currentTime = targetTime
      preservedTimeRef.current = null
      void video.play().catch(() => undefined)
      video.removeEventListener("canplay", onCanPlay)
    }

    video.addEventListener("canplay", onCanPlay)
    video.load()

    return () => {
      video.removeEventListener("canplay", onCanPlay)
    }
  }, [streamUrl])

  // Activate subtitle track in HTML5 TextTrackList when selected
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    if (selectedSubtitleIndex === null) {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = "disabled"
      }
      return
    }

    const activateTrack = () => {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = "showing"
      }
    }

    activateTrack()
    const timer = setTimeout(activateTrack, 150)
    return () => clearTimeout(timer)
  }, [selectedSubtitleIndex])


  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const startHideTimer = useCallback(() => {
    clearHideTimer()
    if (showAudioMenu || showSubtitleMenu || isScrubbing) return
    hideTimerRef.current = setTimeout(() => {
      const video = videoRef.current
      if (video && !video.paused) {
        setShowControls(false)
      }
    }, 3500)
  }, [clearHideTimer, isScrubbing, showAudioMenu, showSubtitleMenu])

  const handleActivity = useCallback(() => {
    setShowControls(true)
    startHideTimer()
  }, [startHideTimer])

  useEffect(() => {
    startHideTimer()
    return () => clearHideTimer()
  }, [clearHideTimer, startHideTimer])

  const showHud = useCallback((type: "brightness" | "volume", value: number) => {
    setHud({ type, value })
    if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current)
    hudTimeoutRef.current = setTimeout(() => setHud(null), 1200)
  }, [])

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
        if (showAudioMenu || showSubtitleMenu) {
          setShowAudioMenu(false)
          setShowSubtitleMenu(false)
        } else {
          closePlayer()
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [closePlayer, showAudioMenu, showSubtitleMenu])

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
    setDuration(video.duration || 0)

    if (preservedTimeRef.current !== null) {
      video.currentTime = preservedTimeRef.current
      preservedTimeRef.current = null
      void video.play().catch(() => undefined)
      return
    }

    const resumeAt = movie.playbackPositionTicks / 10_000_000
    if (resumeAt > 10 && resumeAt < video.duration - 20) {
      video.currentTime = resumeAt
      setCurrentTime(resumeAt)
    }
  }

  function handleTimeUpdate() {
    const video = videoRef.current
    if (!video) return

    if (!isScrubbing) {
      setCurrentTime(video.currentTime)
    }
    if (video.buffered.length > 0) {
      setBuffered(video.buffered.end(video.buffered.length - 1))
    }

    const now = Date.now()
    if (now - lastProgressAtRef.current >= 10_000) {
      lastProgressAtRef.current = now
      report("progress", video)
    }
  }

  function togglePlayPause() {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      void video.play().catch(() => undefined)
      setIsPlaying(true)
      startHideTimer()
    } else {
      video.pause()
      setIsPlaying(false)
      setShowControls(true)
      clearHideTimer()
    }
  }

  function skip(delta: number) {
    const video = videoRef.current
    if (!video) return
    const next = Math.max(0, Math.min(video.duration || 0, video.currentTime + delta))
    video.currentTime = next
    setCurrentTime(next)
    startHideTimer()
  }

  // Scrubber drag handlers
  function calcSeekTime(clientX: number) {
    const rail = railRef.current
    if (!rail || duration <= 0) return 0
    const rect = rail.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return ratio * duration
  }

  function handlePointerDown(e: React.PointerEvent) {
    e.stopPropagation()
    setIsScrubbing(true)
    clearHideTimer()
    const targetTime = calcSeekTime(e.clientX)
    setScrubTime(targetTime)
    if (videoRef.current) {
      videoRef.current.currentTime = targetTime
    }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!isScrubbing) return
    e.stopPropagation()
    const targetTime = calcSeekTime(e.clientX)
    setScrubTime(targetTime)
    if (videoRef.current) {
      videoRef.current.currentTime = targetTime
    }
  }

  function handlePointerUp(e: React.PointerEvent) {
    if (!isScrubbing) return
    e.stopPropagation()
    const targetTime = calcSeekTime(e.clientX)
    if (videoRef.current) {
      videoRef.current.currentTime = targetTime
      setCurrentTime(targetTime)
    }
    setIsScrubbing(false)
    startHideTimer()
  }

  // Gestures for Brightness (left) & Volume (right)
  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length !== 1) return
    const touch = e.touches[0]
    touchStateRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startBrightness: brightness,
      startVolume: volume,
      isLeft: touch.clientX < window.innerWidth / 2,
      hasMoved: false,
      startTime: Date.now(),
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    const state = touchStateRef.current
    if (!state || e.touches.length !== 1) return
    const touch = e.touches[0]
    const deltaY = state.y - touch.clientY
    const deltaX = Math.abs(state.x - touch.clientX)

    if (!state.hasMoved && Math.abs(deltaY) > 12 && Math.abs(deltaY) > deltaX) {
      state.hasMoved = true
    }

    if (state.hasMoved) {
      const step = deltaY / (window.innerHeight * 0.45)
      if (state.isLeft) {
        const nextBrightness = Math.min(1.0, Math.max(0.15, state.startBrightness + step))
        setBrightness(nextBrightness)
        showHud("brightness", nextBrightness)
      } else {
        const nextVolume = Math.min(1.0, Math.max(0.0, state.startVolume + step))
        setVolume(nextVolume)
        if (videoRef.current) {
          videoRef.current.volume = nextVolume
          videoRef.current.muted = nextVolume === 0
        }
        showHud("volume", nextVolume)
      }
    }
  }

  function handleTouchEnd() {
    const state = touchStateRef.current
    if (!state) return
    const elapsed = Date.now() - state.startTime
    if (!state.hasMoved && elapsed < 350) {
      if (showAudioMenu || showSubtitleMenu) {
        setShowAudioMenu(false)
        setShowSubtitleMenu(false)
      } else {
        setShowControls((prev) => {
          const next = !prev
          if (next) startHideTimer()
          else clearHideTimer()
          return next
        })
      }
    }
    touchStateRef.current = null
  }

  function selectAudio(index: number) {
    if (selectedAudioIndex === index) {
      setShowAudioMenu(false)
      startHideTimer()
      return
    }
    if (videoRef.current) {
      preservedTimeRef.current = videoRef.current.currentTime
    }
    setSelectedAudioIndex(index)
    setShowAudioMenu(false)
    startHideTimer()
  }

  function selectSubtitle(index: number | null) {
    setSelectedSubtitleIndex(index)
    setShowSubtitleMenu(false)
    startHideTimer()
  }

  const activeTime = isScrubbing ? scrubTime : currentTime
  const progressPercent = duration > 0 ? (activeTime / duration) * 100 : 0
  const bufferPercent = duration > 0 ? (buffered / duration) * 100 : 0

  return (
    <section
      aria-label={`Reproduzindo ${movie.name}`}
      onMouseMove={handleActivity}
      className={cn(
        "fixed inset-0 z-[60] flex size-full items-center justify-center overflow-hidden bg-black select-none pointer-events-auto",
        !showControls && "cursor-none"
      )}
    >
      <video
        ref={videoRef}
        src={streamUrl}
        poster={movie.backdropUrl ?? movie.imageUrl ?? undefined}
        autoPlay
        playsInline
        preload="metadata"
        className="size-full object-contain"
        onLoadedMetadata={handleLoadedMetadata}
        onPlaying={() => {
          setIsPlaying(true)
          report("start", videoRef.current)
          startHideTimer()
        }}
        onPause={() => {
          setIsPlaying(false)
          report("progress", videoRef.current)
          setShowControls(true)
          clearHideTimer()
        }}
        onTimeUpdate={handleTimeUpdate}
        onEnded={() => { stop(); onClose() }}
        onError={() => setError("O formato não pôde ser reproduzido neste navegador.")}
      >
        {selectedSubtitleIndex !== null && (
          <track
            key={`sub-${selectedSubtitleIndex}`}
            kind="subtitles"
            src={`/api/jellyfin/subtitles/${movie.id}/${selectedSubtitleIndex}${playbackInfo?.mediaSourceId ? `?mediaSourceId=${encodeURIComponent(playbackInfo.mediaSourceId)}` : ""}`}
            srcLang="pt"
            label="Legenda"
            default
            onLoad={(e) => {
              const el = e.currentTarget as HTMLTrackElement
              if (el.track) el.track.mode = "showing"
            }}
          />
        )}
      </video>

      {/* Brightness filter overlay */}
      <div
        className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-75 z-5"
        style={{ opacity: Math.max(0, 1 - brightness) }}
      />

      {/* Video Surface Gesture Layer: Gestures for Brightness (left) & Volume (right), Tap to toggle controls */}
      <div
        className="absolute inset-0 z-10 cursor-pointer"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={() => {
          if (showAudioMenu || showSubtitleMenu) {
            setShowAudioMenu(false)
            setShowSubtitleMenu(false)
            return
          }
          setShowControls((prev) => {
            const next = !prev
            if (next) startHideTimer()
            else clearHideTimer()
            return next
          })
        }}
      />

      {/* Central HUD indicator for Brightness / Volume */}
      {hud && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center">
          <div className="flex items-center gap-2.5 rounded-full border border-white/20 bg-black/75 px-5 py-2.5 text-white backdrop-blur-md shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            {hud.type === "brightness" ? (
              <Sun className="size-5 text-accent" />
            ) : hud.value === 0 ? (
              <VolumeX className="size-5 text-destructive" />
            ) : (
              <Volume2 className="size-5 text-accent" />
            )}
            <span className="font-mono text-sm font-semibold tabular-nums">
              {Math.round(hud.value * 100)}%
            </span>
          </div>
        </div>
      )}

      {/* Top Controls Overlay */}
      <div
        className={cn(
          "absolute inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-black/85 via-black/40 to-transparent p-[clamp(0.6rem,1.8vw,1.1rem)] transition-opacity duration-300",
          showControls ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            closePlayer()
          }}
          className="flex items-center gap-2 rounded-full border border-white/20 bg-black/60 px-3.5 py-1.5 text-white backdrop-blur-md transition-all duration-150 hover:bg-black/90 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
          aria-label="Voltar ao catálogo de filmes"
        >
          <ArrowLeft className="size-4" />
          <span className="text-[clamp(0.68rem,1.5vw,0.82rem)] font-medium truncate max-w-[min(20rem,50vw)]">
            {movie.name}
          </span>
        </button>

        <div className="flex items-center gap-2">
          {/* Audio Selector Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setShowAudioMenu((v) => !v)
              setShowSubtitleMenu(false)
              clearHideTimer()
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-white backdrop-blur-md transition-all duration-150 active:scale-[0.96] cursor-pointer",
              showAudioMenu || (selectedAudioIndex !== null && playbackInfo && playbackInfo.audioStreams.length > 1) ? "bg-accent/25 border-accent text-accent" : "bg-black/60 hover:bg-black/90"
            )}
            aria-label="Selecionar faixa de áudio"
          >
            <Headphones className="size-4" />
            <span className="text-xs font-medium hidden sm:inline">Áudio</span>
          </button>

          {/* Subtitle Selector Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setShowSubtitleMenu((v) => !v)
              setShowAudioMenu(false)
              clearHideTimer()
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-white backdrop-blur-md transition-all duration-150 active:scale-[0.96] cursor-pointer",
              showSubtitleMenu || selectedSubtitleIndex !== null ? "bg-accent/25 border-accent text-accent" : "bg-black/60 hover:bg-black/90"
            )}
            aria-label="Selecionar legendas"
          >
            <Captions className="size-4" />
            <span className="text-xs font-medium hidden sm:inline">Legendas</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              closePlayer()
            }}
            className="flex size-8 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-md transition-all duration-150 hover:bg-black/90 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
            aria-label="Fechar player"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Backdrop for closing open menus */}
      {(showAudioMenu || showSubtitleMenu) && (
        <div
          className="absolute inset-0 z-35 bg-black/30 backdrop-blur-[2px]"
          onClick={(e) => {
            e.stopPropagation()
            setShowAudioMenu(false)
            setShowSubtitleMenu(false)
            startHideTimer()
          }}
          onTouchStart={(e) => {
            e.stopPropagation()
            setShowAudioMenu(false)
            setShowSubtitleMenu(false)
            startHideTimer()
          }}
        />
      )}

      {/* Audio Selector Dropdown Modal */}
      {showAudioMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="absolute top-14 right-4 z-40 w-[min(20rem,85vw)] rounded-xl border border-white/20 bg-neutral-950/95 p-2 text-white shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-150 pointer-events-auto"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Faixas de Áudio</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setShowAudioMenu(false)
                startHideTimer()
              }}
              className="hover:text-white p-1 cursor-pointer"
              aria-label="Fechar menu de áudio"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="mt-1 flex max-h-48 flex-col gap-1 overflow-y-auto">
            {!playbackInfo ? (
              <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin text-accent" />
                <span>Carregando faixas...</span>
              </div>
            ) : playbackInfo.audioStreams.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted-foreground">
                Áudio padrão do vídeo
              </div>
            ) : (
              playbackInfo.audioStreams.map((stream) => {
                const active = selectedAudioIndex === stream.index
                return (
                  <button
                    key={stream.index}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      selectAudio(stream.index)
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                      active ? "bg-accent/20 text-accent font-medium" : "hover:bg-white/10 text-white/90"
                    )}
                  >
                    <span className="truncate mr-2">{stream.displayTitle}</span>
                    {active && <Check className="size-3.5 shrink-0 text-accent" />}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* Subtitles Selector Dropdown Modal */}
      {showSubtitleMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="absolute top-14 right-4 z-40 w-[min(20rem,85vw)] rounded-xl border border-white/20 bg-neutral-950/95 p-2 text-white shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-150 pointer-events-auto"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Legendas</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setShowSubtitleMenu(false)
                startHideTimer()
              }}
              className="hover:text-white p-1 cursor-pointer"
              aria-label="Fechar menu de legendas"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="mt-1 flex max-h-48 flex-col gap-1 overflow-y-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                selectSubtitle(null)
              }}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                selectedSubtitleIndex === null ? "bg-accent/20 text-accent font-medium" : "hover:bg-white/10 text-white/90"
              )}
            >
              <span>Desativada</span>
              {selectedSubtitleIndex === null && <Check className="size-3.5 shrink-0 text-accent" />}
            </button>

            {!playbackInfo ? (
              <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin text-accent" />
                <span>Carregando legendas...</span>
              </div>
            ) : playbackInfo.subtitleStreams.length === 0 ? (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                Nenhuma legenda disponível
              </div>
            ) : (
              playbackInfo.subtitleStreams.map((stream) => {
                const active = selectedSubtitleIndex === stream.index
                return (
                  <button
                    key={stream.index}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      selectSubtitle(stream.index)
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                      active ? "bg-accent/20 text-accent font-medium" : "hover:bg-white/10 text-white/90"
                    )}
                  >
                    <span className="truncate mr-2">{stream.displayTitle}</span>
                    {active && <Check className="size-3.5 shrink-0 text-accent" />}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* Center Controls: Skip -10s, Play/Pause, Skip +10s */}
      <div
        className={cn(
          "absolute inset-0 z-20 flex items-center justify-center gap-8 transition-opacity duration-300 pointer-events-none",
          showControls ? "opacity-100" : "opacity-0"
        )}
      >
        <button
          type="button"
          onClick={() => skip(-10)}
          className="pointer-events-auto flex size-12 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-md transition-all duration-150 hover:bg-black/90 active:scale-90"
          aria-label="Retroceder 10 segundos"
        >
          <RotateCcw className="size-5" />
        </button>

        <button
          type="button"
          onClick={togglePlayPause}
          className="pointer-events-auto flex size-16 items-center justify-center rounded-full border border-white/30 bg-black/70 text-white backdrop-blur-md shadow-xl transition-all duration-150 hover:scale-105 active:scale-95"
          aria-label={isPlaying ? "Pausar vídeo" : "Reproduzir vídeo"}
        >
          {isPlaying ? <Pause className="size-8 fill-current" /> : <Play className="size-8 ml-0.5 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => skip(10)}
          className="pointer-events-auto flex size-12 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-md transition-all duration-150 hover:bg-black/90 active:scale-90"
          aria-label="Avançar 10 segundos"
        >
          <RotateCw className="size-5" />
        </button>
      </div>

      {/* Bottom Cockpit Scrubber Bar */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-30 flex flex-col justify-end bg-gradient-to-t from-black/90 via-black/50 to-transparent px-[clamp(0.75rem,2.5vw,1.5rem)] pb-[clamp(0.6rem,1.8vh,1.1rem)] pt-6 transition-opacity duration-300",
          showControls ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
      >
        <div className="flex w-full items-center gap-3">
          <span className="font-mono text-xs tabular-nums text-white/90 min-w-[3.2rem]">
            {formatPlayerTime(activeTime)}
          </span>

          {/* Interactive Scrubber Rail */}
          <div
            ref={railRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="group relative flex flex-1 h-6 cursor-pointer items-center touch-none"
          >
            {/* Base track */}
            <div className="h-1.5 w-full rounded-full bg-white/20 group-hover:h-2 transition-[height]" />

            {/* Buffer track */}
            <div
              className="absolute h-1.5 rounded-full bg-white/30 group-hover:h-2 transition-[height]"
              style={{ width: `${Math.min(100, Math.max(0, bufferPercent))}%` }}
            />

            {/* Played progress */}
            <div
              className="absolute h-1.5 rounded-full bg-accent group-hover:h-2 transition-[height]"
              style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
            />

            {/* Scrubber Thumb */}
            <div
              className="absolute size-3.5 -ml-1.75 rounded-full bg-white border border-accent shadow-md transition-transform group-hover:scale-125"
              style={{ left: `${Math.min(100, Math.max(0, progressPercent))}%` }}
            />
          </div>

          <span className="font-mono text-xs tabular-nums text-white/60 min-w-[3.5rem] text-right">
            -{formatPlayerTime(Math.max(0, duration - activeTime))}
          </span>
        </div>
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
