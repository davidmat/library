import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { Search } from "../Search";

export const Route = createFileRoute("/search")({
  component: () => (
    <>
      <h1>Search</h1>
      <Search api={api} />
    </>
  ),
});
