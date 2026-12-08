import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { EncyclopediaHome } from "../Encyclopedia";

/** The Encyclopedia's home; `?kind=` lists the pages of one kind. */
export const Route = createFileRoute("/encyclopedia/")({
  validateSearch: (search: Record<string, unknown>): { kind?: string } =>
    typeof search.kind === "string" ? { kind: search.kind } : {},
  component: function EncyclopediaRoute() {
    const { kind } = Route.useSearch();
    return <EncyclopediaHome api={api} kind={kind} />;
  },
});
