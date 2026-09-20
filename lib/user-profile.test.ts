import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { mockSelect, mockInsert } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockInsert: vi.fn(),
}))

vi.mock("@/lib/drizzle", () => ({
  drizzleDb: {
    select: mockSelect,
    insert: mockInsert,
  },
}))

import { clearUserProfileCache, getUserProfile, updateUserProfile } from "@/lib/user-profile"

describe("User profile server-side caching", () => {
  beforeEach(() => {
    clearUserProfileCache()
    vi.clearAllMocks()
  })

  afterEach(() => {
    clearUserProfileCache()
    vi.restoreAllMocks()
  })

  it("caches profile in memory and reuses it without re-querying database", async () => {
    const mockLimit = vi.fn().mockResolvedValue([{
      weatherLocation: "São Paulo",
      weatherLat: -23.5505,
      weatherLon: -46.6333,
      weatherTimezone: "America/Sao_Paulo",
    }])
    const mockWhere = vi.fn().mockReturnValue({ limit: mockLimit })
    const mockFrom = vi.fn().mockReturnValue({ where: mockWhere })
    mockSelect.mockReturnValue({ from: mockFrom })

    const profile1 = await getUserProfile("user-test-1")
    expect(profile1.weatherLocation).toBe("São Paulo")
    expect(mockSelect).toHaveBeenCalledTimes(1)

    // Second call should return cached profile and not call select() again
    const profile2 = await getUserProfile("user-test-1")
    expect(profile2.weatherLocation).toBe("São Paulo")
    expect(mockSelect).toHaveBeenCalledTimes(1)
  })

  it("invalidates and updates cache on updateUserProfile", async () => {
    const mockLimit = vi.fn().mockResolvedValue([{
      weatherLocation: "Brasília",
      weatherLat: -15.886953,
      weatherLon: -47.813873,
    }])
    const mockWhere = vi.fn().mockReturnValue({ limit: mockLimit })
    const mockFrom = vi.fn().mockReturnValue({ where: mockWhere })
    mockSelect.mockReturnValue({ from: mockFrom })

    const mockOnConflictDoUpdate = vi.fn().mockResolvedValue(undefined)
    const mockValues = vi.fn().mockReturnValue({ onConflictDoUpdate: mockOnConflictDoUpdate })
    mockInsert.mockReturnValue({ values: mockValues })

    // Populate cache with initial value
    await getUserProfile("user-test-2")
    expect(mockSelect).toHaveBeenCalledTimes(1)

    // Update profile
    const updated = await updateUserProfile("user-test-2", {
      weatherLocation: "Rio de Janeiro",
      weatherLat: -22.9068,
      weatherLon: -43.1729,
    })
    expect(updated.weatherLocation).toBe("Rio de Janeiro")

    // Subsequent read should return updated cached value without re-querying
    const cached = await getUserProfile("user-test-2")
    expect(cached.weatherLocation).toBe("Rio de Janeiro")
    expect(mockSelect).toHaveBeenCalledTimes(1)
  })
})
