"use client"

import { useCallback, useRef, useState } from "react"
import { liveSessionResponseSchema } from "@/lib/operations/contracts"
import { executeLiveTool } from "@/hooks/live-tools"

export type LiveAgentStatus = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "delegating" | "error"

export type LiveTranscriptItem = {
  id: string
  role: "user" | "assistant" | "system"
  text: string
}

type LiveServerEvent = {
  type?: string
  session?: {
    id?: string
    model?: string
  }
  event?: {
    type?: string
    item?: {
      id?: string
      type?: string
      call_id?: string
      name?: string
      arguments?: string
    }
  }
  delta?: string
  error?: {
    message?: string
  }
}

function isSecureMicrophoneContext() {
  if (typeof window === "undefined") return false
  return window.isSecureContext || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
}

export function useLiveAgent() {
  const [status, setStatus] = useState<LiveAgentStatus>("idle")
  const [error, setError] = useState<string | null>(null)
  const [model, setModel] = useState("gpt-live-1")
  const [backendModel, setBackendModel] = useState("gpt-5.6-terra")
  const [isConfigured, setIsConfigured] = useState<boolean | null>(null)
  const [transcript, setTranscript] = useState<LiveTranscriptItem[]>([])
  const [activeTool, setActiveTool] = useState<string | null>(null)

  const peerRef = useRef<RTCPeerConnection | null>(null)
  const dataChannelRef = useRef<RTCDataChannel | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const handledToolCallsRef = useRef<Set<string>>(new Set())
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  const cleanup = useCallback(() => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current)
      closeTimeoutRef.current = null
    }

    try {
      dataChannelRef.current?.close()
    } catch {
      // Ignora erro ao fechar canal
    }
    dataChannelRef.current = null

    try {
      peerRef.current?.getSenders().forEach((sender) => sender.track?.stop())
      peerRef.current?.close()
    } catch {
      // Ignora erro ao fechar peer
    }
    peerRef.current = null

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
    mediaStreamRef.current = null

    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.srcObject = null
      audioRef.current.remove()
      audioRef.current = null
    }

    handledToolCallsRef.current.clear()
    setActiveTool(null)
  }, [])

  const stop = useCallback(() => {
    const channel = dataChannelRef.current
    if (channel && channel.readyState === "open") {
      try {
        channel.send(JSON.stringify({ type: "session.close" }))
      } catch {
        // Ignora falha de envio
      }
      closeTimeoutRef.current = setTimeout(() => {
        cleanup()
        setStatus("idle")
      }, 3000)
    } else {
      cleanup()
      setStatus("idle")
    }
  }, [cleanup])

  const sendToolResult = useCallback(async (callId: string, toolName: string, rawArguments?: string) => {
    const dataChannel = dataChannelRef.current
    if (!dataChannel || dataChannel.readyState !== "open") return
    if (handledToolCallsRef.current.has(callId)) return

    handledToolCallsRef.current.add(callId)
    setActiveTool(toolName)
    setStatus("delegating")

    const result = await executeLiveTool(toolName, rawArguments)

    if (dataChannel.readyState === "open") {
      dataChannel.send(
        JSON.stringify({
          type: "response.item.create",
          item: {
            type: "function_call_output",
            call_id: callId,
            output: JSON.stringify(result),
          },
        }),
      )
      dataChannel.send(
        JSON.stringify({
          type: "response.create",
        }),
      )
    }

    setActiveTool(null)
    setStatus("thinking")
  }, [])

  const handleServerEvent = useCallback(
    (event: LiveServerEvent) => {
      if (event.type === "error") {
        setError(event.error?.message ?? "Erro no agente de voz")
        setStatus("error")
        return
      }

      if (event.type === "session.started") {
        setStatus("listening")
        return
      }

      if (event.type === "session.closed") {
        cleanup()
        setStatus("idle")
        return
      }

      // Trata envelopes Responses Delegation
      if (event.type === "response.event" && event.event) {
        const inner = event.event
        if (inner.type === "response.output_item.done" && inner.item?.type === "function_call") {
          const callId = inner.item.call_id
          const name = inner.item.name
          const args = inner.item.arguments
          if (callId && name) {
            void sendToolResult(callId, name, args)
            return
          }
        }
      }

      // Detecção de voz e fala
      if (event.type === "input_audio_buffer.speech_started") {
        setStatus("listening")
        return
      }

      if (event.type === "input_audio_buffer.speech_stopped") {
        setStatus("thinking")
        return
      }

      if (event.type === "response.audio.delta" || event.type === "session.output_audio.delta") {
        setStatus("speaking")
        return
      }

      if (event.type === "response.done" || event.type === "session.output_audio.done") {
        setStatus("listening")
        return
      }

      // Transcrições parciais ou completas
      if (event.type === "session.input_transcript.delta" && event.delta) {
        setTranscript((current) => {
          const last = current[current.length - 1]
          if (last && last.role === "user") {
            return [...current.slice(0, -1), { ...last, text: last.text + event.delta }]
          }
          return [...current.slice(-3), { id: crypto.randomUUID(), role: "user", text: event.delta ?? "" }]
        })
        return
      }

      if (event.type === "session.output_transcript.delta" && event.delta) {
        setTranscript((current) => {
          const last = current[current.length - 1]
          if (last && last.role === "assistant") {
            return [...current.slice(0, -1), { ...last, text: last.text + event.delta }]
          }
          return [...current.slice(-3), { id: crypto.randomUUID(), role: "assistant", text: event.delta ?? "" }]
        })
        return
      }
    },
    [cleanup, sendToolResult],
  )

  const start = useCallback(async () => {
    if (status === "connecting") return

    setStatus("connecting")
    setError(null)

    try {
      if (!isSecureMicrophoneContext()) {
        throw new Error("Microfone exige HTTPS, localhost ou 127.0.0.1")
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microfone não disponível neste navegador")
      }

      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      mediaStreamRef.current = mediaStream

      const peer = new RTCPeerConnection()
      peerRef.current = peer

      const audio = document.createElement("audio")
      audio.autoplay = true
      audio.setAttribute("playsinline", "true")
      audioRef.current = audio
      document.body.appendChild(audio)

      peer.ontrack = (event) => {
        audio.srcObject = event.streams[0]
        void audio.play().catch(() => {
          // Navegadores móveis exigem áudio acionado por gesto
        })
      }

      mediaStream.getAudioTracks().forEach((track) => peer.addTrack(track, mediaStream))

      const dataChannel = peer.createDataChannel("oai-events")
      dataChannelRef.current = dataChannel

      dataChannel.onmessage = (message) => {
        try {
          handleServerEvent(JSON.parse(message.data) as LiveServerEvent)
        } catch {
          // Ignora mensagens de diagnóstico inválidas
        }
      }

      dataChannel.onerror = () => {
        setError("Canal de dados Live desconectado")
        setStatus("error")
      }

      // Gera a oferta SDP local
      const offer = await peer.createOffer()
      await peer.setLocalDescription(offer)

      // Aguarda reunião completa dos candidatos ICE antes do envio
      if (peer.iceGatheringState !== "complete") {
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(() => {
            peer.removeEventListener("icegatheringstatechange", onState)
            resolve()
          }, 4000)

          function onState() {
            if (peer.iceGatheringState === "complete") {
              clearTimeout(timeout)
              peer.removeEventListener("icegatheringstatechange", onState)
              resolve()
            }
          }
          peer.addEventListener("icegatheringstatechange", onState)
        })
      }

      const sdpOffer = peer.localDescription?.sdp
      if (!sdpOffer) throw new Error("Não foi possível gerar a oferta SDP local")

      // Troca SDP segura com o backend Next.js
      const sessionResponse = await fetch("/api/live/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sdp: sdpOffer }),
      })

      const parsedSession = liveSessionResponseSchema.safeParse(await sessionResponse.json())
      if (!parsedSession.success) throw new Error("Resposta de sessão Live inválida")
      const session = parsedSession.data

      setModel(session.model)
      setBackendModel(session.backendModel)
      setIsConfigured(session.configured)

      if (!session.configured || !session.sdp) {
        throw new Error(session.error ?? "Configure OPENAI_API_KEY para ativar o agente Live")
      }

      // Define a resposta remota SDP recebida da OpenAI
      await peer.setRemoteDescription({ type: "answer", sdp: session.sdp })

      setTranscript([])
      setStatus("listening")
    } catch (startError) {
      cleanup()
      setError(startError instanceof Error ? startError.message : "Erro ao iniciar o agente GPT-Live")
      setStatus("error")
    }
  }, [cleanup, handleServerEvent, status])

  const toggle = useCallback(() => {
    if (status === "idle" || status === "error") {
      void start()
      return
    }
    stop()
  }, [start, status, stop])

  return {
    activeTool,
    backendModel,
    error,
    isConfigured,
    model,
    start,
    status,
    stop,
    toggle,
    transcript,
  }
}
