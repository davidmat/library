/**
 * The Library or a Collection page on the real API client, for the drop test in Chromium. The
 * page's address picks it: `#collection=<id>` shows that Collection, anything else the Library.
 */
import { createRoot } from "react-dom/client";
import { createApi } from "../src/api";
import { CollectionPage } from "../src/Collections";
import { Library } from "../src/Library";

const api = createApi("https://api.library.test");
const collection = new URLSearchParams(location.hash.slice(1)).get("collection");
createRoot(document.getElementById("root") as HTMLElement).render(
  collection ? (
    <CollectionPage api={api} collectionId={collection} />
  ) : (
    <Library api={api} view="reading" />
  ),
);
