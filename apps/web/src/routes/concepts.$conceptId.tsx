import { createFileRoute } from "@tanstack/react-router";
import { ConceptPageView } from "../Concepts";
import { api } from "../config";

export const Route = createFileRoute("/concepts/$conceptId")({
  component: function ConceptRoute() {
    const { conceptId } = Route.useParams();
    return <ConceptPageView api={api} conceptId={conceptId} />;
  },
});
