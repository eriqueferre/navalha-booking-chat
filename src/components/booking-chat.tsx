import { useEffect, useRef, useState } from "react";
import { ArrowUp, RotateCcw, ShieldCheck, Scissors, Check, LockKeyhole } from "lucide-react";
import { createChatClient } from "@/lib/chat-client";
import {
  OPENING,
  SERVICES,
  canCancel,
  dateTime,
  dayOptions,
  formatPhone,
  longDay,
  normalizePhone,
  validName,
  validPhone,
  type Appointment,
  type Customer,
} from "@/lib/booking";

type Step =
  | "phone"
  | "name"
  | "service"
  | "day"
  | "time"
  | "summary"
  | "active"
  | "cancel"
  | "end"
  | "offline";
type Option = { label: string; value: string };
type Message = {
  id: number;
  who: "bot" | "user";
  text: string;
  options?: Option[];
  used?: boolean;
  time: string;
};
type Result = { kind: string; appointment?: Appointment; until?: number; count?: number };
const ERROR = "Algo deu errado ao consultar o sistema. Tente de novo em instantes.";
const menu = [{ label: "Voltar ao início", value: "menu" }];
export function BookingChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [step, setStep] = useState<Step>("phone");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(true);
  const [typing, setTyping] = useState(false);
  const [ready, setReady] = useState(false);
  const client = useRef<ReturnType<typeof createChatClient> | null>(null);
  const locked = useRef(true);
  const epoch = useRef(0);
  const sequence = useRef(0);
  const phone = useRef("");
  const name = useRef("");
  const service = useRef("");
  const date = useRef("");
  const time = useRef("");
  const active = useRef<Appointment | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  function append(who: "bot" | "user", value: string, options?: Option[]) {
    const message: Message = {
      id: ++sequence.current,
      who,
      text: value,
      time: new Intl.DateTimeFormat("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      }).format(new Date()),
    };
    if (options) message.options = options;
    setMessages((prev) => [...prev, message]);
  }
  async function say(value: string, options?: Option[]) {
    const current = epoch.current;
    setTyping(true);
    await new Promise((resolve) => setTimeout(resolve, 550));
    if (current !== epoch.current) return;
    setTyping(false);
    append("bot", value, options);
  }
  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await action();
    } catch {
      setTyping(false);
      await say(ERROR);
    } finally {
      locked.current = false;
      setBusy(false);
      input.current?.focus();
    }
  }
  async function reset() {
    epoch.current++;
    setMessages([]);
    setText("");
    phone.current = "";
    name.current = "";
    service.current = "";
    date.current = "";
    time.current = "";
    active.current = null;
    setStep("phone");
    if (!client.current) {
      try {
        const db = createChatClient();
        const { error } = await db.auth.signInAnonymously();
        if (error) throw error;
        client.current = db;
        setReady(true);
      } catch {
        setStep("offline");
        await say("Não consegui conectar ao sistema agora. Tente de novo em instantes.");
        return;
      }
    }
    await say(OPENING);
  }
  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const db = createChatClient();
        const { error } = await db.auth.signInAnonymously();
        if (error) throw error;
        if (!mounted) return;
        client.current = db;
        setReady(true);
        await say(OPENING);
      } catch {
        if (mounted) {
          setStep("offline");
          await say("Não consegui conectar ao sistema agora. Tente de novo em instantes.");
        }
      } finally {
        if (mounted) {
          locked.current = false;
          setBusy(false);
        }
      }
    }
    void init();
    return () => {
      mounted = false;
      epoch.current++;
    };
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "end",
    });
  }, [messages, typing]);
  async function rpc<T>(
    fn: "chat_identify" | "chat_slots" | "chat_book" | "chat_cancel",
    args: Record<string, string> = {},
  ) {
    if (!client.current) throw new Error("Offline");
    const db = client.current;
    const response =
      fn === "chat_identify"
        ? await db.rpc(fn, { p_phone: args["p_phone"] ?? "" })
        : fn === "chat_slots"
          ? await db.rpc(fn, { p_date: args["p_date"] ?? "" })
          : fn === "chat_book"
            ? await db.rpc(fn, {
                p_service: args["p_service"] ?? "",
                p_date: args["p_date"] ?? "",
                p_time: args["p_time"] ?? "",
                p_name: args["p_name"] ?? "",
              })
            : await db.rpc(fn, {});
    const { data, error } = response;
    if (error) throw error;
    return data as unknown as T;
  }
  async function blocked(until: number) {
    setStep("end");
    await say(`Os agendamentos estão bloqueados até ${dateTime(until)}.`, menu);
  }
  async function showActive(a: Appointment) {
    active.current = a;
    setStep("active");
    await say(`Você já tem um horário marcado: ${a.service}, ${longDay(a.date)} às ${a.time}.`, [
      { label: "Cancelar horário", value: "cancel-appointment" },
      ...menu,
    ]);
  }
  async function services() {
    setStep("service");
    await say(
      "O que você quer agendar?",
      SERVICES.map((s) => ({ label: `${s.name} · R$ ${s.price}`, value: s.name })),
    );
  }
  async function days() {
    setStep("day");
    await say(
      "Qual dia fica melhor para você?",
      dayOptions().map((d) => ({ label: d.label, value: d.date })),
    );
  }
  async function slots() {
    const available = await rpc<string[]>("chat_slots", { p_date: date.current });
    if (!available.length) {
      setStep("day");
      await say(
        `Não há horários livres em ${longDay(date.current)}. Escolha outro dia.`,
        dayOptions()
          .filter((d) => d.date !== date.current)
          .map((d) => ({ label: d.label, value: d.date })),
      );
      return;
    }
    setStep("time");
    await say(`Horários disponíveis para ${longDay(date.current)}. Qual você prefere?`, [
      ...available.map((t) => ({ label: t, value: t })),
      { label: "Escolher outro dia", value: "other-day" },
    ]);
  }
  async function submit(value: string, messageId?: number, display?: string) {
    if (!value.trim()) return;
    await run(async () => {
      const isMenu = ["menu", "oi", "olá", "início", "começar"].includes(
        value.trim().toLowerCase(),
      );
      if (isMenu && step !== "phone" && step !== "name") {
        await reset();
        return;
      }
      append("user", display ?? value);
      setText("");
      if (messageId !== undefined)
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: true } : m)));
      // Failed queries leave the current options enabled so the customer can retry.
      try {
        if (step === "phone") {
          if (!validPhone(value)) {
            await say(
              "Não consegui reconhecer o telefone. Envie com DDD, por exemplo (73) 99999-0000.",
            );
            return;
          }
          phone.current = normalizePhone(value);
          const result = await rpc<{ customer: Customer | null; appointment: Appointment | null }>(
            "chat_identify",
            { p_phone: phone.current },
          );
          if (result.customer) {
            name.current = result.customer.name;
            if (result.customer.bloqueado_ate && result.customer.bloqueado_ate > Date.now()) {
              await blocked(result.customer.bloqueado_ate);
              return;
            }
            if (result.appointment) {
              await say(`Oi, ${name.current.split(" ")[0]}! Que bom te ver de novo.`);
              await showActive(result.appointment);
              return;
            }
            setStep("service");
            await say(
              `Oi, ${name.current.split(" ")[0]}! Que bom te ver de novo. O que você quer agendar?`,
              SERVICES.map((s) => ({ label: `${s.name} · R$ ${s.price}`, value: s.name })),
            );
          } else {
            setStep("name");
            await say("Ainda não te conheço. Qual é o seu nome completo?");
          }
          return;
        }
        if (step === "name") {
          if (!validName(value)) {
            await say("Preciso do nome completo, com nome e sobrenome.");
            return;
          }
          name.current = value.trim();
          await say(`Prazer, ${name.current.split(" ")[0]}.`);
          await services();
          return;
        }
        if (messageId === undefined) {
          await say('Escolha uma das opções acima ou digite "menu" para recomeçar.');
          return;
        }
        if (step === "service" && SERVICES.some((s) => s.name === value)) {
          service.current = value;
          await days();
        } else if (step === "day") {
          date.current = value;
          await slots();
        } else if (step === "time") {
          if (value === "other-day") {
            await days();
            return;
          }
          time.current = value;
          setStep("summary");
          const price = SERVICES.find((s) => s.name === service.current)?.price;
          await say(
            `Confira seu agendamento:\n\nServiço: ${service.current}\nDia: ${longDay(date.current)}\nHorário: ${time.current}\nPreço: R$ ${price}\nNome: ${name.current}\nTelefone: ${formatPhone(phone.current)}`,
            [
              { label: "Confirmar", value: "confirm" },
              { label: "Cancelar", value: "discard" },
            ],
          );
        } else if (step === "summary") {
          if (value === "discard") {
            setStep("end");
            await say("Tudo bem. Nenhum horário foi marcado.", menu);
            return;
          }
          const result = await rpc<Result>("chat_book", {
            p_service: service.current,
            p_date: date.current,
            p_time: time.current,
            p_name: name.current,
          });
          if (result.kind === "blocked" && result.until) {
            await blocked(result.until);
          } else if (result.kind === "active" && result.appointment) {
            await showActive(result.appointment);
          } else if (result.kind === "occupied") {
            await say("Esse horário acabou de ficar indisponível. Escolha outro horário.");
            await slots();
          } else if (result.appointment) {
            active.current = result.appointment;
            setStep("active");
            await say(
              `Agendado! ${result.appointment.service}, ${longDay(result.appointment.date)} às ${result.appointment.time}.`,
              [{ label: "Cancelar horário", value: "cancel-appointment" }, ...menu],
            );
          }
        } else if (step === "active" && value === "cancel-appointment") {
          const a = active.current;
          if (!a) return;
          if (!canCancel(a.date, a.time)) {
            setStep("end");
            await say(
              "Faltam menos de 2 horas para seu horário. Para cancelar, fale diretamente com a barbearia.",
              menu,
            );
            return;
          }
          setStep("cancel");
          await say(`Quer mesmo cancelar ${a.service}, ${longDay(a.date)} às ${a.time}?`, [
            { label: "Sim, cancelar", value: "yes-cancel" },
            { label: "Manter horário", value: "keep" },
          ]);
        } else if (step === "cancel") {
          if (value === "keep" && active.current) {
            await say("Seu horário está mantido.");
            await showActive(active.current);
            return;
          }
          const result = await rpc<Result>("chat_cancel");
          setStep("end");
          if (result.kind === "late")
            await say(
              "Faltam menos de 2 horas para seu horário. Para cancelar, fale diretamente com a barbearia.",
              menu,
            );
          else if (result.kind === "blocked" && result.until) await blocked(result.until);
          else if (result.kind === "cancelled") {
            active.current = null;
            await say("Horário cancelado.");
            if (result.until)
              await say(
                `Você cancelou ${result.count} horários em 30 dias. Novos agendamentos ficam bloqueados até ${dateTime(result.until)}.`,
                menu,
              );
            else await say("Quando quiser, podemos marcar um novo horário.", menu);
          } else await say("Você não tem um horário ativo.", menu);
        }
      } catch (error) {
        if (messageId !== undefined)
          setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: false } : m)));
        throw error;
      }
    });
  }
  const accepting = step === "phone" || step === "name";
  return (
    <main className="booking-page">
      <div className="brand-heading">
        <span className="brand-eyebrow">
          <span /> SEU TEMPO. SEU ESTILO.
        </span>
        <h1>Barbearia Navalha</h1>
        <p>Agende seu horário em um minuto</p>
      </div>
      <section className="chat-window" aria-label="Chat de agendamento da Barbearia Navalha">
        <header className="chat-header">
          <div className="avatar">N</div>
          <div className="header-name">
            <h2>Barbearia Navalha</h2>
            <p>
              <span className="online-dot" />
              assistente · online
            </p>
          </div>
          <button
            className="restart"
            disabled={busy}
            onClick={() => void run(reset)}
            aria-label="Reiniciar conversa"
          >
            <RotateCcw size={14} />
            <span>Reiniciar</span>
          </button>
        </header>
        <div className="chat-info">
          <LockKeyhole size={12} />
          <span>Seu próximo horário começa por aqui</span>
        </div>
        <div
          className="chat-log"
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
          aria-label="Mensagens do chat"
          aria-busy={typing}
        >
          <div className="date-separator">
            <span>HOJE</span>
          </div>
          <div className="chat-intro" aria-hidden="true">
            <div>
              <Scissors size={22} strokeWidth={1.4} />
            </div>
            <span>CUIDADO EM CADA DETALHE</span>
          </div>
          {messages.map((m) => (
            <div key={m.id} className={`message-group ${m.who}`}>
              <div className="bubble">
                <p>{m.text}</p>
                <span className="message-time">
                  {m.time}
                  {m.who === "user" && (
                    <span className="double-check">
                      <Check size={11} />
                      <Check size={11} />
                    </span>
                  )}
                </span>
              </div>
              {m.options && (
                <div className="options">
                  {m.options.map((o) => (
                    <button
                      key={o.value}
                      disabled={busy || m.used}
                      onClick={() => void submit(o.value, m.id, o.label)}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {typing && (
            <div className="typing-indicator">
              <span />
              <span />
              <span />
              <small>digitando…</small>
            </div>
          )}
          <div ref={bottom} />
        </div>
        <footer className="chat-footer">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(text);
            }}
          >
            <label htmlFor="message-input" className="sr-only">
              {step === "phone"
                ? "Telefone com DDD"
                : step === "name"
                  ? "Nome completo"
                  : "Mensagem"}
            </label>
            <input
              id="message-input"
              ref={input}
              value={text}
              maxLength={60}
              disabled={busy || !ready}
              inputMode={step === "phone" ? "tel" : "text"}
              autoComplete={step === "phone" ? "tel" : step === "name" ? "name" : "off"}
              placeholder={
                step === "phone"
                  ? "Seu telefone com DDD…"
                  : step === "name"
                    ? "Seu nome completo…"
                    : "Escreva uma mensagem…"
              }
              onChange={(e) => setText(e.target.value)}
            />
            <button
              className="send"
              type="submit"
              aria-label="Enviar"
              disabled={busy || !ready || !text.trim()}
            >
              <ArrowUp size={20} />
            </button>
          </form>
          <div className="composer-hint">
            <span>{accepting ? "Pressione Enter para enviar" : "Digite menu para recomeçar"}</span>
            <span>{text.length}/60</span>
          </div>
        </footer>
      </section>
      <p className="page-footnote">
        <ShieldCheck size={13} /> Simples de agendar. Bom de se cuidar.
      </p>
    </main>
  );
}
