import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchGoogleTasks, updateGoogleTaskStatus } from "@/lib/google-tasks"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("Google Tasks gateway", () => {
  it("loads task lists and keeps only pending tasks", async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("/users/@me/lists")) {
        return new Response(JSON.stringify({
          items: [{ id: "list-1", title: "Meu dia" }],
        }), { status: 200, headers: { "Content-Type": "application/json" } })
      }

      return new Response(JSON.stringify({
        items: [
          { id: "task-1", title: "Enviar relatório", status: "needsAction", due: "2026-08-25T12:00:00.000Z" },
          { id: "task-2", title: "Concluída", status: "completed" },
          { id: "task-3", title: "Removida", status: "needsAction", deleted: true },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)

    const result = await fetchGoogleTasks("test-token")

    expect(result.taskLists).toEqual([{ id: "list-1", title: "Meu dia" }])
    expect(result.tasks).toEqual([expect.objectContaining({
      id: "task-1",
      taskListId: "list-1",
      taskListTitle: "Meu dia",
      title: "Enviar relatório",
      completed: false,
    })])
    expect(fetchMock.mock.calls.every(([, init]) => (init as RequestInit).headers && JSON.stringify((init as RequestInit).headers).includes("test-token"))).toBe(true)
  })

  it("updates completion without retrying a write", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "task-1",
      title: "Enviar relatório",
      status: "completed",
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await updateGoogleTaskStatus({
      accessToken: "test-token",
      taskListId: "list-1",
      taskId: "task-1",
      completed: true,
    })

    expect(result.status).toBe("completed")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string)).toEqual({ status: "completed" })
  })

  it("loads task lists and includes completed tasks when includeCompleted is true", async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("/users/@me/lists")) {
        return new Response(JSON.stringify({
          items: [{ id: "list-1", title: "Meu dia" }],
        }), { status: 200, headers: { "Content-Type": "application/json" } })
      }

      return new Response(JSON.stringify({
        items: [
          { id: "task-1", title: "Enviar relatório", status: "needsAction", due: "2026-08-25T12:00:00.000Z" },
          { id: "task-2", title: "Concluída", status: "completed" },
          { id: "task-3", title: "Removida", status: "needsAction", deleted: true },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)

    const result = await fetchGoogleTasks("test-token", { includeCompleted: true })

    expect(result.taskLists).toEqual([{ id: "list-1", title: "Meu dia" }])
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks).toEqual([
      expect.objectContaining({ id: "task-1", completed: false }),
      expect.objectContaining({ id: "task-2", completed: true }),
    ])
  })

  it("creates a new task via POST without retrying a write", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "task-new",
      title: "Comprar café",
      notes: "Grãos especiais",
      due: "2026-09-20T12:00:00.000Z",
      status: "needsAction",
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)

    const { createGoogleTask } = await import("@/lib/google-tasks")
    const result = await createGoogleTask({
      accessToken: "test-token",
      taskListId: "list-1",
      title: "Comprar café",
      notes: "Grãos especiais",
      due: "2026-09-20T12:00:00.000Z",
    })

    expect(result.id).toBe("task-new")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const callInit = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(callInit.method).toBe("POST")
    expect(JSON.parse(callInit.body as string)).toEqual({
      title: "Comprar café",
      notes: "Grãos especiais",
      due: "2026-09-20T12:00:00.000Z",
    })
  })
})
