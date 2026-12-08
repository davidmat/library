import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { Search } from "../Search";

export const Route = createFileRoute("/search")({
  component: () => <Search api={api} />,
});
