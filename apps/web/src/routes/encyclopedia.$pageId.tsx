import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { EncyclopediaPage } from "../Encyclopedia";

export const Route = createFileRoute("/encyclopedia/$pageId")({
  component: function PageRoute() {
    const { pageId } = Route.useParams();
    return <EncyclopediaPage key={pageId} api={api} pageId={pageId} />;
  },
});
