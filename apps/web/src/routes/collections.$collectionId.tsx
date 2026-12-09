import { createFileRoute } from "@tanstack/react-router";
import { CollectionPage } from "../Collections";
import { api } from "../config";

export const Route = createFileRoute("/collections/$collectionId")({
  component: function CollectionRoute() {
    const { collectionId } = Route.useParams();
    return <CollectionPage key={collectionId} api={api} collectionId={collectionId} />;
  },
});
