import { createFileRoute } from "@tanstack/react-router";
import { BuildInfo } from "../BuildInfo";
import { api, config } from "../config";
import { Home } from "../Home";
import { viewFrom } from "../Library";

/** The Library; `?shelf=` picks the view (Reading by default). */
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { shelf?: string } =>
    typeof search.shelf === "string" ? { shelf: search.shelf } : {},
  component: function Index() {
    const { shelf } = Route.useSearch();
    return (
      <>
        <Home api={api} view={viewFrom(shelf ? `?shelf=${shelf}` : "")} />
        <footer>
          <BuildInfo api={api} webCommit={config.commit} />
        </footer>
      </>
    );
  },
});
