import { describe, expect, it } from "vitest"
import { getSubscriptionState } from "./subscription"

const now = new Date("2026-11-27T12:00:00Z")
const inDays = (d: number) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000).toISOString()

describe("getSubscriptionState", () => {
  it("sin fecha = sin registrar (no se muestra cartel)", () => {
    expect(getSubscriptionState(null, now)).toBe("unregistered")
    expect(getSubscriptionState(undefined, now)).toBe("unregistered")
  })

  it("vencida si la fecha ya pasó o es justo ahora", () => {
    expect(getSubscriptionState(inDays(-1), now)).toBe("expired")
    expect(getSubscriptionState(now.toISOString(), now)).toBe("expired")
  })

  it("vence pronto dentro de los 3 días", () => {
    expect(getSubscriptionState(inDays(2), now)).toBe("due_soon")
    expect(getSubscriptionState(inDays(3), now)).toBe("due_soon")
  })

  it("al día si faltan más de 3 días", () => {
    expect(getSubscriptionState(inDays(30), now)).toBe("active")
  })
})
