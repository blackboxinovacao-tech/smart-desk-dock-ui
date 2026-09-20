"use client"

import { AlertCircle, Cpu, Loader2, Mic, MicOff, PhoneOff, Sparkles, Volume2, Waves } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useLiveAgent, type LiveAgentStatus } from "@/hooks/use-live-agent"
import { cn } from "@/lib/utils"

import { AgentAudioVisualizerAura } from "@/components/ui/agent-audio-visualizer-aura"
import { useDockTheme } from "@/components/dock-theme-provider"
import { DOCK_ACCENT_HEX_COLORS } from "@/lib/dock-theme"

const STATUS_TEXT: Record<LiveAgentStatus, string> = {
  idle: "Toque para falar",
  connecting: "Conectando ao GPT-Live",
  listening: "Ouvindo",
  thinking: "Pensando",
  delegating: "Executando ação...",
  speaking: "Falando",
  error: "Toque para tentar novamente",
}

const TOOL_LABELS: Record<string, string> = {
  get_current_weather: "Consultando clima...",
  get_today_events: "Lendo agenda de hoje...",
  get_upcoming_events: "Buscando próximos eventos...",
  get_spotify_status: "Consultando Spotify...",
  spotify_control: "Controlando Spotify...",
  spotify_play_content: "Iniciando reprodução...",
  get_home_status: "Lendo casa inteligente...",
  home_assistant_control: "Acionando Home Assistant...",
  get_productivity_status: "Consultando foco...",
  productivity_control: "Ajustando produtividade...",
  get_finance_summary: "Consultando carteira...",
  windy_set_overlay: "Alternando radar...",
  navigate_dock: "Navegando no dock...",
  toggle_night_dock: "Ajustando modo noturno...",
  get_tasks: "Consultando tarefas...",
  create_task: "Criando nova tarefa...",
}

function statusIcon(status: LiveAgentStatus) {
  if (status === "connecting" || status === "thinking") {
    return <Loader2 className="size-[clamp(1.25rem,3vw,1.7rem)] animate-spin text-accent" />
  }
  if (status === "delegating") {
    return <Cpu className="size-[clamp(1.25rem,3vw,1.7rem)] animate-pulse text-accent" />
  }
  if (status === "speaking") {
    return <Volume2 className="size-[clamp(1.25rem,3vw,1.7rem)] text-accent" />
  }
  if (status === "listening") {
    return <Waves className="size-[clamp(1.25rem,3vw,1.7rem)] text-accent" />
  }
  if (status === "error") {
    return <AlertCircle className="size-[clamp(1.25rem,3vw,1.7rem)] text-destructive" />
  }
  return <Mic className="size-[clamp(1.25rem,3vw,1.7rem)]" />
}

export function VoiceAgentPanel() {
  const { activeTool, backendModel, error, isConfigured, model, status, stop, toggle, transcript } = useLiveAgent()
  const { appearance } = useDockTheme()
  const isActive = status !== "idle" && status !== "error"
  const isBusy = status === "connecting"

  const accentHex = DOCK_ACCENT_HEX_COLORS[appearance.accentPreset] ?? "#00e5ff"
  const auraColor = status === "delegating" ? "#f59e0b" : status === "error" ? "#ef4444" : accentHex

  return (
    <section
      aria-labelledby="voice-heading"
      className="dock-px flex h-full w-full flex-col items-center justify-between overflow-hidden py-[clamp(0.45rem,1.4vh,0.95rem)]"
    >
      <div className="flex min-h-[clamp(2.8rem,10vh,4rem)] w-full max-w-[34rem] flex-col items-center justify-center text-center">
        <div className="flex items-center gap-2">
          <h2
            id="voice-heading"
            className="flex items-center gap-1.5 text-[clamp(0.6rem,1.45vw,0.72rem)] font-medium uppercase tracking-wider text-accent"
          >
            <Sparkles className="size-[clamp(0.78rem,1.6vw,0.9rem)]" />
            <span>GPT-Live Cockpit</span>
          </h2>
          <span className="rounded-full border border-border/40 bg-secondary/30 px-2 py-0.5 text-[clamp(0.55rem,1.2vw,0.65rem)] font-mono text-muted-foreground/80">
            {model} + {backendModel}
          </span>
        </div>

        <p className="mt-1 max-w-[26rem] text-[clamp(0.62rem,1.45vw,0.75rem)] leading-snug text-muted-foreground/75">
          {isConfigured === false
            ? "Configure sua OPENAI_API_KEY para habilitar a conversa por voz."
            : "Controle música, luzes, foco, clima e agenda com voz em tempo real."}
        </p>

        {error ? (
          <div className="mt-1 line-clamp-1 max-w-[28rem] text-[clamp(0.62rem,1.45vw,0.75rem)] text-destructive">
            {error}
          </div>
        ) : null}
      </div>

      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-[clamp(0.45rem,1.4vh,0.85rem)]">
        <button
          type="button"
          onClick={toggle}
          disabled={isBusy}
          aria-label={isActive ? "Encerrar conversa por voz" : "Iniciar conversa com GPT-Live"}
          className={cn(
            "group relative flex aspect-square h-[min(52vh,14.5rem)] min-h-[8.5rem] items-center justify-center rounded-full transition-all duration-300 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 disabled:pointer-events-none disabled:opacity-75",
            isActive
              ? "shadow-[0_0_3.4rem_color-mix(in_oklch,var(--accent)_30%,transparent)]"
              : "hover:scale-[1.02]",
            status === "error" && "text-destructive",
          )}
        >
          {/* Visualizador Aura WebGL sempre ativo como núcleo dinâmico do Cockpit */}
          <div className="absolute -inset-6 sm:-inset-8 pointer-events-none flex items-center justify-center overflow-visible">
            <AgentAudioVisualizerAura
              state={status}
              color={auraColor}
              scaleMultiplier={1.15}
              size="fill"
              className="scale-110"
            />
          </div>

          <div
            className={cn(
              "relative z-10 flex items-center justify-center rounded-full p-3 transition-all duration-300 group-hover:scale-105",
              isActive
                ? "bg-black/60 backdrop-blur-sm text-foreground shadow-[0_0_2rem_color-mix(in_oklch,var(--accent)_35%,transparent)] border border-accent/40"
                : "bg-black/40 backdrop-blur-sm text-foreground/90 border border-white/10 group-hover:border-white/20 group-hover:bg-black/60",
            )}
          >
            {statusIcon(status)}
          </div>
        </button>

        <div className="flex h-[clamp(1.7rem,4.6vh,2.2rem)] items-center gap-2 text-[clamp(0.85rem,2.1vw,1.08rem)] font-semibold text-foreground">
          <span>{activeTool ? (TOOL_LABELS[activeTool] ?? `Executando ${activeTool}...`) : STATUS_TEXT[status]}</span>
          {isActive ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={stop}
              aria-label="Encerrar conversa"
              className="size-[clamp(1.8rem,4.5vw,2.25rem)] rounded-full text-muted-foreground hover:text-foreground"
            >
              <PhoneOff className="size-[clamp(0.9rem,2vw,1.1rem)]" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid min-h-[clamp(3.4rem,12vh,5.4rem)] w-full max-w-[28rem] content-end gap-1 overflow-hidden pb-[clamp(0.15rem,0.5vh,0.35rem)]">
        {transcript.length ? (
          transcript.map((item) => (
            <div
              key={item.id}
              className={cn(
                "truncate rounded-md px-2.5 py-1 text-[clamp(0.62rem,1.45vw,0.76rem)]",
                item.role === "user" ? "bg-secondary/40 text-muted-foreground" : "bg-accent/10 text-foreground font-medium",
              )}
            >
              <span className="mr-1 text-muted-foreground/70">{item.role === "user" ? "Você" : "GPT-Live"}:</span>
              {item.text}
            </div>
          ))
        ) : (
          <div className="flex items-center justify-center gap-2 text-[clamp(0.66rem,1.55vw,0.8rem)] text-muted-foreground/70">
            {status === "idle" ? <MicOff className="size-4" /> : <Waves className="size-4 animate-pulse" />}
            <span>{status === "idle" ? "Toque no microfone para conversar" : "Áudio full duplex ativo"}</span>
          </div>
        )}
      </div>
    </section>
  )
}
