import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { DraftPage } from "../WritingDesk";

export const Route = createFileRoute("/desk/drafts/$draftId")({
  component: function DraftRoute() {
    const { draftId } = Route.useParams();
    return <DraftPage key={draftId} api={api} draftId={draftId} />;
  },
});
