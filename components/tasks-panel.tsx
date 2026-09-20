"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListFilter,
  ListTodo,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react"
import { authClient } from "@/lib/auth-client"
import { DockDataSourceError, useDockDataSource } from "@/components/dock-runtime-provider"
import { GOOGLE_TASKS_SCOPE } from "@/lib/google-scopes"
import { googleTasksApiResponseSchema } from "@/lib/operations/contracts"
import { readUserCache, writeUserCache } from "@/lib/user-cache"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

type TaskItem = {
  id: string
  taskListId: string
  taskListTitle: string
  title: string
  notes: string | null
  due: string | null
  completed: boolean
  updated: string | null
}

type TaskListOption = {
  id: string
  title: string
}

type FilterType = "today" | "upcoming" | "nodate" | "completed"

const PAGE_SIZE = 4

function getDueDateCategory(due: string | null): "overdue" | "today" | "upcoming" | "nodate" {
  if (!due) return "nodate"
  const dueDate = new Date(due)
  if (Number.isNaN(dueDate.getTime())) return "nodate"

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

  if (dueDate < todayStart) return "overdue"
  if (dueDate <= todayEnd) return "today"
  return "upcoming"
}

function formatTaskDue(due: string | null): { text: string; category: "overdue" | "today" | "upcoming" | "nodate" } {
  const cat = getDueDateCategory(due)
  if (cat === "nodate" || !due) return { text: "", category: "nodate" }
  const d = new Date(due)
  const dayMonth = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
  if (cat === "overdue") return { text: `Atrasada · ${dayMonth}`, category: "overdue" }
  if (cat === "today") return { text: "Hoje", category: "today" }
  return { text: dayMonth, category: "upcoming" }
}

export function TasksPanel() {
  const { data: session } = authClient.useSession()
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [taskLists, setTaskLists] = useState<TaskListOption[]>([])
  const [selectedListId, setSelectedListId] = useState<string>("all")
  const [activeFilter, setActiveFilter] = useState<FilterType>("today")
  const [currentPage, setCurrentPage] = useState(0)

  const [isAuthorizing, setIsAuthorizing] = useState(false)
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [cachedAt, setCachedAt] = useState<string | null>(null)

  // New task dialog state
  const [isNewTaskOpen, setIsNewTaskOpen] = useState(false)
  const [newTitle, setNewTitle] = useState("")
  const [newNotes, setNewNotes] = useState("")
  const [newDueDate, setNewDueDate] = useState<"today" | "tomorrow" | "next_week" | "none">("today")
  const [newListId, setNewListId] = useState<string>("")
  const [isSubmittingTask, setIsSubmittingTask] = useState(false)

  const fetchTasks = useCallback(async () => {
    const response = await fetch("/api/google-tasks?includeCompleted=true", { cache: "no-store" })
    const payload: unknown = await response.json()
    const parsed = googleTasksApiResponseSchema.safeParse(payload)
    if (!parsed.success) throw new DockDataSourceError("INVALID_RESPONSE")
    if (!response.ok) {
      throw new DockDataSourceError(parsed.data.tasksAuthRequired || response.status === 403 ? "UNAUTHORIZED" : "UPSTREAM_UNAVAILABLE")
    }
    writeUserCache(session?.user?.id, "google-tasks", parsed.data)
    return parsed.data
  }, [session?.user?.id])

  const tasksSource = useDockDataSource("tasks", fetchTasks, {
    panelId: "tasks",
    schema: googleTasksApiResponseSchema,
  })

  useEffect(() => {
    const cached = readUserCache(session?.user?.id, "google-tasks", googleTasksApiResponseSchema)
    if (cached) {
      setTasks(cached.data.tasks ?? [])
      setTaskLists(cached.data.taskLists ?? [])
      setCachedAt(cached.savedAt)
    }
  }, [session?.user?.id])

  useEffect(() => {
    if (!tasksSource.data) return
    setTasks(tasksSource.data.tasks ?? [])
    setTaskLists(tasksSource.data.taskLists ?? [])
    setCachedAt(tasksSource.state.updatedAt)
    setActionError(null)
  }, [tasksSource.data, tasksSource.state.updatedAt])

  const isLoading = tasksSource.isLoading
  const tasksAuthRequired = tasksSource.state.status === "unauthorized"
  const isStale = tasksSource.isStale || (tasksSource.data === null && tasks.length > 0)
  const error = actionError ?? (tasksSource.state.status === "error" ? "Google Tasks indisponível" : null)

  // Filter tasks according to selected list
  const listFilteredTasks = useMemo(() => {
    if (selectedListId === "all") return tasks
    return tasks.filter((t) => t.taskListId === selectedListId)
  }, [tasks, selectedListId])

  // Counts by filter
  const counts = useMemo(() => {
    let pendingCount = 0
    let todayCount = 0
    let upcomingCount = 0
    let nodateCount = 0
    let completedCount = 0

    for (const t of listFilteredTasks) {
      if (t.completed) {
        completedCount += 1
      } else {
        pendingCount += 1
        const cat = getDueDateCategory(t.due)
        if (cat === "overdue" || cat === "today") todayCount += 1
        else if (cat === "upcoming") upcomingCount += 1
        else nodateCount += 1
      }
    }

    return { pendingCount, todayCount, upcomingCount, nodateCount, completedCount }
  }, [listFilteredTasks])

  // Active filtered tasks
  const filteredTasks = useMemo(() => {
    return listFilteredTasks.filter((t) => {
      if (activeFilter === "completed") return t.completed
      if (t.completed) return false

      const cat = getDueDateCategory(t.due)
      if (activeFilter === "today") return cat === "overdue" || cat === "today"
      if (activeFilter === "upcoming") return cat === "upcoming"
      if (activeFilter === "nodate") return cat === "nodate"
      return true
    })
  }, [listFilteredTasks, activeFilter])

  // Total pages
  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / PAGE_SIZE))
  const safePage = Math.min(currentPage, totalPages - 1)
  const visibleTasks = filteredTasks.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  // Handle filter change
  const handleFilterChange = (filter: FilterType) => {
    setActiveFilter(filter)
    setCurrentPage(0)
  }

  // Handle list change
  const handleListChange = (listId: string) => {
    setSelectedListId(listId)
    setCurrentPage(0)
  }

  async function authorizeTasks() {
    setIsAuthorizing(true)
    setActionError(null)
    const result = await authClient.linkSocial({
      provider: "google",
      callbackURL: "/",
      scopes: [GOOGLE_TASKS_SCOPE],
    })
    if (result.error) {
      setIsAuthorizing(false)
      setActionError("Não foi possível abrir a autorização do Google Tasks")
    }
  }

  async function toggleTaskStatus(task: TaskItem) {
    if (updatingTaskId) return
    const nextCompleted = !task.completed
    setUpdatingTaskId(task.id)
    setActionError(null)

    // Optimistic update
    setTasks((current) =>
      current.map((item) =>
        item.id === task.id ? { ...item, completed: nextCompleted } : item
      )
    )

    try {
      const response = await fetch("/api/google-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskListId: task.taskListId,
          taskId: task.id,
          completed: nextCompleted,
        }),
      })
      if (!response.ok) throw new Error("Task update failed")
      window.setTimeout(() => tasksSource.refresh(), 350)
    } catch {
      // Revert optimistic update
      setTasks((current) =>
        current.map((item) =>
          item.id === task.id ? { ...item, completed: task.completed } : item
        )
      )
      setActionError("Não foi possível atualizar a tarefa")
    } finally {
      setUpdatingTaskId(null)
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault()
    if (!newTitle.trim() || isSubmittingTask) return
    setIsSubmittingTask(true)
    setActionError(null)

    let dueIso: string | undefined
    const now = new Date()

    if (newDueDate === "today") {
      dueIso = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString()
    } else if (newDueDate === "tomorrow") {
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 23, 59, 59)
      dueIso = tomorrow.toISOString()
    } else if (newDueDate === "next_week") {
      const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59, 59)
      dueIso = nextWeek.toISOString()
    }

    const targetListId = newListId || (taskLists[0]?.id ?? "")

    try {
      const response = await fetch("/api/google-tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          notes: newNotes.trim() || undefined,
          due: dueIso,
          taskListId: targetListId || undefined,
        }),
      })

      if (!response.ok) throw new Error("Create task failed")

      setIsNewTaskOpen(false)
      setNewTitle("")
      setNewNotes("")
      setNewDueDate("today")
      tasksSource.refresh()
    } catch {
      setActionError("Não foi possível criar a tarefa")
    } finally {
      setIsSubmittingTask(false)
    }
  }

  return (
    <section
      aria-labelledby="tasks-heading"
      className="flex h-full w-full flex-col justify-between dock-px py-[clamp(0.4rem,1.2vh,0.75rem)] overflow-hidden"
    >
      {/* ── Top Header ─────────────────────────────────────────────── */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border/25 pb-[clamp(0.35rem,1vh,0.55rem)] pr-14">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary/40 text-foreground">
            <ListTodo className="size-4 text-accent" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 id="tasks-heading" className="text-[clamp(0.85rem,2vw,1.05rem)] font-semibold leading-tight text-foreground">
                Tarefas
              </h2>
              {counts.pendingCount > 0 && (
                <span className="rounded-full bg-secondary/50 px-2 py-0.5 font-mono text-[clamp(0.58rem,1.4vw,0.7rem)] font-medium tabular-nums text-muted-foreground">
                  {counts.pendingCount} pendentes
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {taskLists.length > 1 && (
            <div className="relative inline-flex items-center">
              <select
                value={selectedListId}
                onChange={(e) => handleListChange(e.target.value)}
                aria-label="Filtrar por lista do Google Tasks"
                className="h-7 rounded-md border border-border/40 bg-secondary/35 px-2 py-1 text-[clamp(0.62rem,1.5vw,0.74rem)] text-foreground outline-none transition-colors hover:bg-secondary/60 focus:ring-1 focus:ring-ring"
              >
                <option value="all">Todas as listas</option>
                {taskLists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <Button
            size="sm"
            onClick={() => {
              setNewListId(selectedListId !== "all" ? selectedListId : (taskLists[0]?.id ?? ""))
              setIsNewTaskOpen(true)
            }}
            disabled={tasksAuthRequired}
            className="h-7 gap-1 rounded-md bg-secondary/50 px-2.5 text-[clamp(0.62rem,1.5vw,0.74rem)] font-medium text-foreground hover:bg-secondary/80 active:scale-[0.97]"
          >
            <Plus className="size-3 text-accent" />
            <span>Nova tarefa</span>
          </Button>

          <button
            type="button"
            onClick={() => tasksSource.refresh()}
            disabled={isLoading}
            aria-label="Atualizar tarefas"
            className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border/30 bg-secondary/30 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {/* ── Main Cockpit Content (2-Column Grid, Zero Vertical Scroll) ── */}
      <div className="grid min-h-0 flex-1 grid-cols-[clamp(11rem,32%,14.5rem)_minmax(0,1fr)] gap-[clamp(0.55rem,1.8vw,1.1rem)] pt-[clamp(0.35rem,1vh,0.55rem)] overflow-hidden">
        {/* Left Column: Metric & Quick Filters */}
        <aside className="flex min-h-0 min-w-0 flex-col justify-between rounded-xl border border-border/35 bg-secondary/20 p-[clamp(0.5rem,1.3vw,0.8rem)] overflow-hidden">
          {/* Main Metric */}
          <div className="min-w-0">
            <span className="text-[clamp(0.55rem,1.3vw,0.66rem)] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
              Total pendente
            </span>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="font-mono text-[clamp(2rem,6vw,3.2rem)] font-semibold leading-none tabular-nums text-foreground">
                {counts.pendingCount}
              </span>
              <span className="text-[clamp(0.62rem,1.5vw,0.75rem)] text-muted-foreground/60">
                tarefas
              </span>
            </div>
          </div>

          {/* Filter Navigation Tabs */}
          <nav aria-label="Filtros de tarefas" className="my-auto flex flex-col gap-1">
            <button
              type="button"
              onClick={() => handleFilterChange("today")}
              className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[clamp(0.65rem,1.6vw,0.78rem)] transition-colors active:scale-[0.98] ${
                activeFilter === "today"
                  ? "border border-accent/40 bg-accent/15 font-medium text-accent"
                  : "border border-transparent text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
              }`}
            >
              <div className="flex items-center gap-2">
                <Clock className="size-3.5 shrink-0" />
                <span>Hoje & Atrasadas</span>
              </div>
              <span className="font-mono tabular-nums text-[clamp(0.58rem,1.4vw,0.7rem)] opacity-85">
                {counts.todayCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleFilterChange("upcoming")}
              className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[clamp(0.65rem,1.6vw,0.78rem)] transition-colors active:scale-[0.98] ${
                activeFilter === "upcoming"
                  ? "border border-accent/40 bg-accent/15 font-medium text-accent"
                  : "border border-transparent text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
              }`}
            >
              <div className="flex items-center gap-2">
                <Calendar className="size-3.5 shrink-0" />
                <span>Próximas</span>
              </div>
              <span className="font-mono tabular-nums text-[clamp(0.58rem,1.4vw,0.7rem)] opacity-85">
                {counts.upcomingCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleFilterChange("nodate")}
              className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[clamp(0.65rem,1.6vw,0.78rem)] transition-colors active:scale-[0.98] ${
                activeFilter === "nodate"
                  ? "border border-accent/40 bg-accent/15 font-medium text-accent"
                  : "border border-transparent text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
              }`}
            >
              <div className="flex items-center gap-2">
                <ListFilter className="size-3.5 shrink-0" />
                <span>Sem data</span>
              </div>
              <span className="font-mono tabular-nums text-[clamp(0.58rem,1.4vw,0.7rem)] opacity-85">
                {counts.nodateCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleFilterChange("completed")}
              className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[clamp(0.65rem,1.6vw,0.78rem)] transition-colors active:scale-[0.98] ${
                activeFilter === "completed"
                  ? "border border-accent/40 bg-accent/15 font-medium text-accent"
                  : "border border-transparent text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
              }`}
            >
              <div className="flex items-center gap-2">
                <Check className="size-3.5 shrink-0" />
                <span>Concluídas</span>
              </div>
              <span className="font-mono tabular-nums text-[clamp(0.58rem,1.4vw,0.7rem)] opacity-85">
                {counts.completedCount}
              </span>
            </button>
          </nav>

          {/* Footer Metadata */}
          <div className="min-w-0 text-[clamp(0.52rem,1.2vw,0.62rem)] text-muted-foreground/60">
            {cachedAt && isStale && (
              <p className="truncate">
                Snapshot {new Date(cachedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </p>
            )}
            {error && <p className="truncate text-destructive">{error}</p>}
          </div>
        </aside>

        {/* Right Column: Task Cards (4 items max) & Pagination */}
        <main className="flex min-h-0 min-w-0 flex-col justify-between rounded-xl border border-border/35 bg-secondary/20 p-[clamp(0.5rem,1.3vw,0.8rem)] overflow-hidden">
          {/* Main Card List Area */}
          <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden">
            {tasksAuthRequired ? (
              <div className="flex flex-col items-center justify-center gap-2 py-4 text-center">
                <p className="max-w-[20rem] text-[clamp(0.68rem,1.7vw,0.82rem)] text-muted-foreground">
                  Conecte sua conta Google para sincronizar e gerenciar suas tarefas direto pelo dock.
                </p>
                <Button
                  size="sm"
                  onClick={() => void authorizeTasks()}
                  disabled={isAuthorizing}
                  className="gap-1.5 rounded-md border border-border/50 bg-secondary/40 text-foreground hover:bg-secondary/70"
                >
                  {isAuthorizing ? <Loader2 className="size-3 animate-spin" /> : null}
                  <span>{isAuthorizing ? "Conectando..." : "Autorizar Google Tasks"}</span>
                </Button>
              </div>
            ) : isLoading && tasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-6 text-muted-foreground/60">
                <Loader2 className="size-5 animate-spin" />
                <span className="text-[clamp(0.68rem,1.7vw,0.82rem)]">Carregando tarefas do Google...</span>
              </div>
            ) : visibleTasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 py-6 text-center text-muted-foreground/60">
                <Sparkles className="size-6 text-accent/70" />
                <p className="text-[clamp(0.72rem,1.8vw,0.86rem)] font-medium text-foreground/80">
                  {activeFilter === "today"
                    ? "Nenhuma tarefa pendente para hoje!"
                    : activeFilter === "upcoming"
                    ? "Nenhuma tarefa futura agendada."
                    : activeFilter === "nodate"
                    ? "Nenhuma tarefa sem data na lista."
                    : "Nenhuma tarefa concluída registrada."}
                </p>
                <p className="text-[clamp(0.58rem,1.4vw,0.68rem)] text-muted-foreground/50">
                  Tudo organizado e em dia.
                </p>
              </div>
            ) : (
              visibleTasks.map((task) => {
                const dueInfo = formatTaskDue(task.due)
                const isUpdating = updatingTaskId === task.id

                return (
                  <div
                    key={`${task.taskListId}:${task.id}`}
                    className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition-colors ${
                      task.completed
                        ? "border-border/15 bg-background/30 opacity-60"
                        : "border-border/25 bg-background/55 hover:border-border/40 hover:bg-background/70"
                    }`}
                  >
                    {/* 1-Tap Completion Checkbox */}
                    <button
                      type="button"
                      onClick={() => void toggleTaskStatus(task)}
                      disabled={isUpdating}
                      aria-label={task.completed ? `Marcar como pendente: ${task.title}` : `Concluir tarefa: ${task.title}`}
                      className={`flex size-5 shrink-0 items-center justify-center rounded border transition-colors ${
                        task.completed
                          ? "border-accent bg-accent/20 text-accent"
                          : "border-border/60 text-transparent hover:border-foreground/80 hover:text-foreground/80"
                      } focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40`}
                    >
                      {isUpdating ? (
                        <Loader2 className="size-3 animate-spin text-foreground" />
                      ) : (
                        <Check className="size-3" />
                      )}
                    </button>

                    {/* Task Title with Details Popover */}
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="min-w-0 flex-1 truncate text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          <span
                            className={`truncate text-[clamp(0.74rem,1.8vw,0.88rem)] font-medium leading-tight ${
                              task.completed ? "line-through text-muted-foreground" : "text-foreground"
                            }`}
                          >
                            {task.title}
                          </span>
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        side="top"
                        align="start"
                        className="w-[min(22rem,calc(100vw-2rem))] border-border/70 bg-card p-3 shadow-none"
                      >
                        <p className="break-words text-left font-medium leading-snug text-foreground" style={{ fontSize: "clamp(0.82rem,2vw,1rem)" }}>
                          {task.title}
                        </p>
                        {task.notes && (
                          <p className="mt-1.5 whitespace-pre-wrap text-left text-muted-foreground/80" style={{ fontSize: "clamp(0.68rem,1.7vw,0.8rem)" }}>
                            {task.notes}
                          </p>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/30 pt-2 text-[clamp(0.58rem,1.35vw,0.68rem)] text-muted-foreground/60">
                          <span>Lista: {task.taskListTitle}</span>
                          {dueInfo.text && <span className="font-mono tabular-nums">Prazo: {dueInfo.text}</span>}
                          <span>Status: {task.completed ? "Concluída" : "Pendente"}</span>
                        </div>
                      </PopoverContent>
                    </Popover>

                    {/* Task Metadata Badges */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      {taskLists.length > 1 && (
                        <span className="max-w-[4.5rem] truncate rounded bg-secondary/40 px-1.5 py-0.5 text-[clamp(0.52rem,1.2vw,0.62rem)] text-muted-foreground/70">
                          {task.taskListTitle}
                        </span>
                      )}

                      {dueInfo.text && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[clamp(0.55rem,1.3vw,0.66rem)] font-medium tabular-nums ${
                            dueInfo.category === "overdue"
                              ? "border border-destructive/30 bg-destructive/15 text-destructive"
                              : dueInfo.category === "today"
                              ? "border border-accent/30 bg-accent/15 text-accent"
                              : "text-muted-foreground/60"
                          }`}
                        >
                          {dueInfo.text}
                        </span>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Bottom Pagination Bar (Zero scroll guarantee) */}
          <footer className="flex shrink-0 items-center justify-between border-t border-border/20 pt-1 text-[clamp(0.58rem,1.35vw,0.68rem)] text-muted-foreground/70">
            <span className="font-mono tabular-nums">
              {filteredTasks.length > 0
                ? `${filteredTasks.length} ${filteredTasks.length === 1 ? "tarefa" : "tarefas"}`
                : "0 tarefas"}
            </span>

            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                  disabled={safePage === 0}
                  aria-label="Página anterior"
                  className="flex size-6 items-center justify-center rounded border border-border/30 bg-secondary/25 text-foreground transition-colors hover:bg-secondary disabled:opacity-30"
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <span className="px-1.5 font-mono tabular-nums">
                  {safePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={safePage >= totalPages - 1}
                  aria-label="Próxima página"
                  className="flex size-6 items-center justify-center rounded border border-border/30 bg-secondary/25 text-foreground transition-colors hover:bg-secondary disabled:opacity-30"
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            )}
          </footer>
        </main>
      </div>

      {/* ── Quick Add Task Accessible Dialog ──────────────────────── */}
      <Dialog open={isNewTaskOpen} onOpenChange={setIsNewTaskOpen}>
        <DialogContent className="max-w-[min(26rem,calc(100vw-2rem))] border-border/70 bg-card p-4 text-foreground shadow-none">
          <form onSubmit={handleCreateTask} className="flex flex-col gap-3">
            <DialogHeader>
              <DialogTitle className="text-base font-semibold">Nova Tarefa</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Adicione uma nova tarefa diretamente ao Google Tasks.
              </DialogDescription>
            </DialogHeader>

            {/* Title Input */}
            <div className="flex flex-col gap-1">
              <label htmlFor="task-title" className="text-xs font-medium text-foreground">
                Título
              </label>
              <input
                id="task-title"
                type="text"
                required
                autoFocus
                placeholder="Ex: Revisar relatório financeiro"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="h-8 rounded-md border border-border/60 bg-background px-2.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            {/* Quick Due Date Chips */}
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">Prazo</span>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: "today", label: "Hoje" },
                    { id: "tomorrow", label: "Amanhã" },
                    { id: "next_week", label: "Próx. sem." },
                    { id: "none", label: "Sem data" },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setNewDueDate(chip.id)}
                    className={`h-7 rounded-md border px-2 text-[0.7rem] font-medium transition-colors ${
                      newDueDate === chip.id
                        ? "border-accent/40 bg-accent/15 text-accent"
                        : "border-border/40 bg-secondary/30 text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Task List Picker (if multiple lists) */}
            {taskLists.length > 1 && (
              <div className="flex flex-col gap-1">
                <label htmlFor="task-list-select" className="text-xs font-medium text-foreground">
                  Lista de destino
                </label>
                <select
                  id="task-list-select"
                  value={newListId}
                  onChange={(e) => setNewListId(e.target.value)}
                  className="h-8 rounded-md border border-border/60 bg-background px-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
                >
                  {taskLists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Optional Notes */}
            <div className="flex flex-col gap-1">
              <label htmlFor="task-notes" className="text-xs font-medium text-foreground">
                Notas (opcional)
              </label>
              <textarea
                id="task-notes"
                rows={2}
                placeholder="Detalhes ou lembretes adicionais..."
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="resize-none rounded-md border border-border/60 bg-background p-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <DialogFooter className="mt-1 flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsNewTaskOpen(false)}
                disabled={isSubmittingTask}
                className="h-8 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingTask || !newTitle.trim()}
                className="h-8 gap-1.5 bg-accent text-xs font-medium text-accent-foreground hover:bg-accent/90"
              >
                {isSubmittingTask ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
                <span>{isSubmittingTask ? "Salvando..." : "Criar Tarefa"}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
