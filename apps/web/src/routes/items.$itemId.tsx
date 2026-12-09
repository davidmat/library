import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { ItemPage } from "../ItemPage";

export const Route = createFileRoute("/items/$itemId")({
  /** `?t=<seconds>` opens a video or audio item's player at that time (decision 281). */
  validateSearch: (search: Record<string, unknown>): { t?: number } => {
    const t = Number(search.t);
    return Number.isFinite(t) && t >= 0 ? { t } : {};
  },
  component: function ItemRoute() {
    const { itemId } = Route.useParams();
    const { t } = Route.useSearch();
    return <ItemPage api={api} itemId={itemId} startAt={t ?? null} />;
  },
});
