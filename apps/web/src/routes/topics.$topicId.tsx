import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { TopicPage } from "../Topics";

export const Route = createFileRoute("/topics/$topicId")({
  component: function TopicRoute() {
    const { topicId } = Route.useParams();
    return <TopicPage api={api} topicId={topicId} />;
  },
});
