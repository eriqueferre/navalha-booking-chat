export const SERVICES = [
  { name: "Corte", price: 40 },
  { name: "Barba", price: 25 },
  { name: "Corte + Barba", price: 60 },
] as const;
export const SLOTS = [
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
];
export const OPENING =
  "Oi! Sou o assistente da Barbearia Navalha. Me passa seu telefone com DDD para eu te reconhecer.";
export function normalizePhone(value: string) {
  return value.replace(/\D/g, "");
}
export function validPhone(value: string) {
  return /^\d{10,11}$/.test(normalizePhone(value));
}
export function validName(value: string) {
  return value.trim().split(/\s+/).length >= 2;
}
export function brazilDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function dayOptions(now = new Date()) {
  const today = brazilDate(now);
  return ["Hoje", "Amanhã", "Depois de amanhã"].map((label, i) => {
    const date = new Date(`${today}T12:00:00-03:00`);
    date.setUTCDate(date.getUTCDate() + i);
    return { label, date: brazilDate(date) };
  });
}
export function longDay(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${iso}T12:00:00-03:00`));
}
export function dateTime(ms: number) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(ms);
}
export function formatPhone(phone: string) {
  return phone.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
}
export function canCancel(date: string, time: string, now = Date.now()) {
  return new Date(`${date}T${time}:00-03:00`).getTime() - now >= 7200000;
}
export function availableSlots(date: string, occupied: string[], now = Date.now()) {
  return SLOTS.filter(
    (time) => !occupied.includes(time) && new Date(`${date}T${time}:00-03:00`).getTime() > now,
  );
}
export function cancellationPolicy(history: number[], now: number) {
  const recent = [...history.filter((t) => t >= now - 2592000000), now];
  return { recent, blockedUntil: recent.length >= 3 ? now + 2592000000 : null };
}
export type Appointment = {
  id: string;
  phone: string;
  name: string;
  service: string;
  price: number;
  date: string;
  time: string;
  status: string;
};
export type Customer = {
  phone: string;
  name: string;
  cancelamentos: number[];
  bloqueado_ate: number | null;
};
