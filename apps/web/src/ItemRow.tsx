import type { Item } from "@library/schema";
import { TYPE_LABEL } from "./Library";

/** An item in a list: its title, linking to the reader, with its site and type. */
export function ItemRow({ item }: { item: Item }) {
  return (
    <div className="item-row">
      <a className="item-title" href={`/items/${encodeURIComponent(item.id)}`}>
        {item.title ?? item.url}
      </a>{" "}
      <small className="meta">
        {item.site}
        {item.type !== "article" ? ` · ${TYPE_LABEL[item.type]}` : ""}
        {item.queued ? "" : " · Not queued"}
      </small>
    </div>
  );
}
