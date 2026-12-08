import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { TopicRedirect } from "../Encyclopedia";

/** An old Topic address opens the Topic's page in the Encyclopedia (decision 213). */
export const Route = createFileRoute("/topics/$topicId")({
  component: function TopicRoute() {
    const { topicId } = Route.useParams();
    return <TopicRedirect api={api} topicId={topicId} />;
  },
});
