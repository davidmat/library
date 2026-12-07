import { createFileRoute } from "@tanstack/react-router";
import { BuildInfo } from "../BuildInfo";
import { config } from "../config";

export const Route = createFileRoute("/")({
  component: () => (
    <>
      <h1>Library</h1>
      <BuildInfo apiUrl={config.apiUrl} webCommit={config.commit} />
    </>
  ),
});
