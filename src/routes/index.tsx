import { createFileRoute } from "@tanstack/react-router";
import { BookingChat } from "@/components/booking-chat";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Barbearia Navalha | Agende seu horário" },
      {
        name: "description",
        content: "Agende corte e barba em um minuto pelo chat da Barbearia Navalha.",
      },
      { property: "og:title", content: "Barbearia Navalha | Agende seu horário" },
      {
        property: "og:description",
        content:
          "Seu próximo horário começa por aqui. Escolha seu serviço, dia e horário pelo chat.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BookingChat,
});
