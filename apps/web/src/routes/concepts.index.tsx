import { createFileRoute } from "@tanstack/react-router";
import { ConceptsPage } from "../Concepts";
import { api } from "../config";

export const Route = createFileRoute("/concepts/")({
  component: () => <ConceptsPage api={api} />,
});
