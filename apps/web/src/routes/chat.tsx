import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { ChatPage } from "../Librarian";

export const Route = createFileRoute("/chat")({
  // `?card=<id>` opens Chat about a card (Discuss).
  validateSearch: (search: Record<string, unknown>): { card?: string } =>
    typeof search.card === "string" ? { card: search.card } : {},
  component: function Chat() {
    const { card } = Route.useSearch();
    return <ChatPage api={api} cardId={card} />;
  },
});
