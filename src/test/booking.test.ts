import { describe, it, expect } from "vitest";
import {
  SERVICES,
  availableSlots,
  canCancel,
  cancellationPolicy,
  dayOptions,
  normalizePhone,
  validName,
  validPhone,
} from "@/lib/booking";
describe("Regras do chat Navalha", () => {
  it("aceita telefone com DDD e ignora caracteres não numéricos", () => {
    expect(normalizePhone("(73) 99999-0000")).toBe("73999990000");
    expect(validPhone("(73) 99999-0000")).toBe(true);
    expect(validPhone("73 9999-0000")).toBe(true);
    expect(validPhone("9999-0000")).toBe(false);
    expect(validPhone("123456789012")).toBe(false);
  });
  it("exige nome e sobrenome", () => {
    expect(validName("Romeu")).toBe(false);
    expect(validName("  Romeu   Silva  ")).toBe(true);
    expect(validName("")).toBe(false);
  });
  it("mantém os preços definidos", () => {
    expect(SERVICES.map((s) => [s.name, s.price])).toEqual([
      ["Corte", 40],
      ["Barba", 25],
      ["Corte + Barba", 60],
    ]);
  });
  it("oferece somente hoje, amanhã e depois de amanhã no fuso brasileiro", () => {
    expect(dayOptions(new Date("2026-12-19T01:00:00Z")).map((d) => d.date)).toEqual([
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
  });
  it("exclui horários ocupados, passados e o instante atual", () => {
    const free = availableSlots(
      "2026-12-18",
      ["10:00"],
      new Date("2026-12-18T09:30:00-03:00").getTime(),
    );
    expect(free).not.toContain("09:00");
    expect(free).not.toContain("09:30");
    expect(free).not.toContain("10:00");
    expect(free[0]).toBe("10:30");
    expect(free).not.toContain("12:00");
    expect(free.at(-1)).toBe("17:30");
  });
  it("dia totalmente ocupado não oferece horários", () => {
    expect(
      availableSlots("2026-12-18", [], new Date("2026-12-18T18:00:00-03:00").getTime()),
    ).toEqual([]);
  });
  it("permite cancelamento exatamente duas horas antes, nunca depois do limite", () => {
    const at = new Date("2026-12-18T10:00:00-03:00").getTime();
    expect(canCancel("2026-12-18", "12:00", at)).toBe(true);
    expect(canCancel("2026-12-18", "11:30", at)).toBe(false);
  });
  it("terceiro cancelamento em 30 dias bloqueia por 30 dias", () => {
    const now = 1800000000000;
    expect(cancellationPolicy([now - 1000, now - 2000], now).blockedUntil).toBe(now + 2592000000);
  });
  it("descarta cancelamentos anteriores a 30 dias", () => {
    const now = 1800000000000;
    expect(cancellationPolicy([now - 2592000001, now - 1000], now)).toEqual({
      recent: [now - 1000, now],
      blockedUntil: null,
    });
  });
});
