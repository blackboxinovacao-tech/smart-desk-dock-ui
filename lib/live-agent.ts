import { z } from "zod"
import {
  realtimeCreateTaskInputSchema,
  realtimeGetTasksInputSchema,
  realtimeHomeAssistantControlInputSchema,
  realtimeNavigateDockInputSchema,
  realtimeProductivityControlInputSchema,
  realtimeSpotifyControlInputSchema,
  realtimeSpotifyPlayContentInputSchema,
  realtimeToggleNightDockInputSchema,
  realtimeWindyOverlayInputSchema,
} from "@/lib/operations/contracts"

export const liveAgentConfigured = Boolean(process.env.OPENAI_API_KEY)

export const LIVE_MODEL = process.env.OPENAI_LIVE_MODEL ?? "gpt-live-1"
export const LIVE_BACKEND_MODEL = process.env.OPENAI_LIVE_BACKEND_MODEL ?? "gpt-5.6-terra"
export const LIVE_VOICE = process.env.OPENAI_LIVE_VOICE ?? process.env.OPENAI_REALTIME_VOICE ?? "marin"

export const LIVE_VOICE_INSTRUCTIONS = `
Você é o assistente de voz do Focus Dock, um cockpit de mesa discreto e minimalista voltado para foco e produtividade.

Diretrizes de conversação por voz:
- Responda SEMPRE em português do Brasil com naturalidade, simpatia e extremo poder de síntese.
- Suas falas devem ser curtas (1 a 2 frases no máximo), pois você está em um display de mesa glanceable.
- Delegue prontamente ao backend qualquer pergunta ou comando que envolva informações do dock (clima, agenda, música, casa inteligente, finanças, produtividade) ou fatos que precisem de pesquisa.
- Não invente dados. Deixe o backend buscar com as ferramentas disponíveis.
`.trim()

export const LIVE_BACKEND_INSTRUCTIONS = `
Você é o núcleo operacional de raciocínio do Focus Dock.
Sua missão é resolver o pedido do usuário executando as ferramentas apropriadas e retornar respostas claras e enxutas para síntese de voz.

Regras de Operação:
1. Mídia (Spotify):
   - Para pedidos como "tocar", "pausar", "próxima", "voltar", "mudo" use 'spotify_control' diretamente sem pedir confirmação.
   - Para tocar playlists, faixas ou artistas ("tocar lofi", "tocar jazz"), use 'spotify_play_content'.
2. Produtividade & Tarefas:
   - Para Pomodoro, Timer regressivo ou Cronômetro ("iniciar pomodoro", "timer de 10 minutos", "zerar cronômetro"), use 'productivity_control' diretamente.
   - Para consultar tarefas ou pendências ("quais minhas tarefas", "o que tenho pendente hoje"), use 'get_tasks'.
   - Para adicionar uma nova tarefa ("adicionar tarefa comprar café", "criar tarefa revisar código"), use 'create_task'.
3. Casa Inteligente (Home Assistant):
   - Para ligar/desligar luzes, ajustar brilho, abrir/fechar coberturas ou acionar cenas/scripts, use 'home_assistant_control'.
4. Agenda:
   - Para consultas de compromissos ("o que tenho hoje", "próxima reunião"), use 'get_today_events' ou 'get_upcoming_events'.
5. Clima e Radar:
   - Para previsão do tempo, use 'get_current_weather'.
   - Para alternar o mapa meteorológico na tela ("mudar radar para chuva", "mostrar vento"), use 'windy_set_overlay'.
6. Finanças:
   - Use 'get_finance_summary'. Comente apenas sobre a variação percentual do dia e o comportamento geral da carteira. Nunca anuncie saldos em dinheiro altos em voz alta, a menos que explicitamente solicitado.
7. Cockpit UI:
   - Para mudar a tela exibida no carrossel ("ir para o clima", "abrir tarefas", "abrir painel da casa"), use 'navigate_dock'.
   - Para ligar/desligar modo noturno, use 'toggle_night_dock'.
8. Web Search:
   - Use a pesquisa na web quando o usuário fizer perguntas factuais gerais além dos dados do dock.

Seja sempre breve. Retorne fatos objetivos sem enrolação.
`.trim()

function toolParameters(schema: z.ZodType) {
  const parameters = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>
  delete parameters.$schema
  return parameters
}

export const LIVE_TOOLS = [
  {
    type: "function",
    name: "get_current_weather",
    description: "Consulta o clima atual, temperatura, sensação térmica e previsão compacta.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "get_today_events",
    description: "Consulta os compromissos e reuniões de hoje nas agendas do usuário.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "get_upcoming_events",
    description: "Consulta os próximos compromissos dos dias seguintes no calendário.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "get_spotify_status",
    description: "Consulta o estado da reprodução atual do Spotify (faixa, artista, álbum, volume, tocando).",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "spotify_control",
    description: "Executa comandos rápidos de reprodução do Spotify: tocar, pausar, próxima faixa ou anterior.",
    parameters: toolParameters(realtimeSpotifyControlInputSchema),
  },
  {
    type: "function",
    name: "spotify_play_content",
    description: "Inicia a reprodução de uma playlist, álbum, artista ou faixa específica no Spotify.",
    parameters: toolParameters(realtimeSpotifyPlayContentInputSchema),
  },
  {
    type: "function",
    name: "get_home_status",
    description: "Consulta o estado das entidades e dispositivos favoritos integrados ao Home Assistant.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "home_assistant_control",
    description: "Executa serviços no Home Assistant: ligar/desligar luzes, ajustar brilho, acionar cenas ou cortinas.",
    parameters: toolParameters(realtimeHomeAssistantControlInputSchema),
  },
  {
    type: "function",
    name: "get_productivity_status",
    description: "Consulta o estado atual do Pomodoro (foco/pausa), Timer regressivo ou Cronômetro.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "productivity_control",
    description: "Controla o hub de produtividade: iniciar, pausar ou zerar Pomodoro, Timer ou Cronômetro.",
    parameters: toolParameters(realtimeProductivityControlInputSchema),
  },
  {
    type: "function",
    name: "get_finance_summary",
    description: "Consulta o resumo compacto da carteira de investimentos e variação percentual do dia.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "windy_set_overlay",
    description: "Altera a camada ativa do radar meteorológico Windy exibido no dock (chuva, vento, temperatura, radar ou nuvens).",
    parameters: toolParameters(realtimeWindyOverlayInputSchema),
  },
  {
    type: "function",
    name: "navigate_dock",
    description: "Navega o carrossel do Focus Dock até um painel específico (today, weather, productivity, calendar, tasks, home, finance, media, windy, night).",
    parameters: toolParameters(realtimeNavigateDockInputSchema),
  },
  {
    type: "function",
    name: "toggle_night_dock",
    description: "Ativa ou desativa o modo noturno NightDock no cockpit.",
    parameters: toolParameters(realtimeToggleNightDockInputSchema),
  },
  {
    type: "function",
    name: "get_tasks",
    description: "Consulta as tarefas e pendências sincronizadas com o Google Tasks com filtro opcional (today, upcoming, nodate, all).",
    parameters: toolParameters(realtimeGetTasksInputSchema),
  },
  {
    type: "function",
    name: "create_task",
    description: "Cria uma nova tarefa no Google Tasks do usuário.",
    parameters: toolParameters(realtimeCreateTaskInputSchema),
  },
  {
    type: "web_search",
  },
] as const

export function buildLiveSessionPayload() {
  return {
    session: {
      model: LIVE_MODEL,
      instructions: LIVE_VOICE_INSTRUCTIONS,
      audio: {
        output: {
          voice: LIVE_VOICE,
        },
      },
      delegation: {
        type: "responses",
        responses: {
          model: LIVE_BACKEND_MODEL,
          instructions: LIVE_BACKEND_INSTRUCTIONS,
          tools: LIVE_TOOLS,
          tool_choice: "auto",
          parallel_tool_calls: true,
        },
      },
    },
  }
}
