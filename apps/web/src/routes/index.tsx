import { createFileRoute } from "@tanstack/react-router";
import { BuildInfo } from "../BuildInfo";
import { api, config } from "../config";
import { Home } from "../Home";

export const Route = createFileRoute("/")({
  component: () => (
    <>
      <h1>Library</h1>
      <Home api={api} />
      <footer style={{ marginTop: "3rem", color: "#666", fontSize: "0.8rem" }}>
        <BuildInfo apiUrl={config.apiUrl} webCommit={config.commit} />
      </footer>
    </>
  ),
});
