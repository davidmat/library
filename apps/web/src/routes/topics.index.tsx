import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { TopicsPage } from "../Topics";

export const Route = createFileRoute("/topics/")({
  component: () => <TopicsPage api={api} />,
});
