import { createFileRoute } from "@tanstack/react-router";
import { BuildInfo } from "../BuildInfo";
import { api, config } from "../config";
import { Home } from "../Home";

export const Route = createFileRoute("/")({
  component: () => (
    <>
      <Home api={api} />
      <footer>
        <BuildInfo apiUrl={config.apiUrl} webCommit={config.commit} />
      </footer>
    </>
  ),
});
