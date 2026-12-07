import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { ItemPage } from "../ItemPage";

export const Route = createFileRoute("/items/$itemId")({
  component: function ItemRoute() {
    const { itemId } = Route.useParams();
    return <ItemPage api={api} itemId={itemId} />;
  },
});
