import type { ItemsOfTopic, TopicList } from "@library/schema";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { ItemRow } from "./ItemRow";
import { Empty, PageHeader } from "./Layout";

/** Topics the system maintains, largest first. */
export function TopicsPage({ api }: { api: Api }) {
  const [topics, setTopics] = useState<TopicList["topics"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.topics().then(
      (list) => setTopics(list.topics),
      (e: Error) => setError(e.message),
    );
  }, [api]);
  return (
    <section>
      <PageHeader
        title="Topics"
        lede="Groupings the Librarian keeps up to date as you save. Largest first."
      />
      {error && <p role="alert">{error}</p>}
      {topics === null ? (
        !error && <p>Loading…</p>
      ) : topics.length === 0 ? (
        <Empty>No Topics yet. They appear as saved items are processed.</Empty>
      ) : (
        <ul aria-label="Topics" className="cards tiles">
          {topics.map((t) => (
            <li key={t.id}>
              <a className="tile-title" href={`/topics/${encodeURIComponent(t.id)}`}>
                {t.name}
              </a>
              <small className="meta">
                {t.items} {t.items === 1 ? "item" : "items"}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TopicPage({ api, topicId }: { api: Api; topicId: string }) {
  const [topic, setTopic] = useState<ItemsOfTopic | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.topic(topicId).then(setTopic, (e: Error) => setError(e.message));
  }, [api, topicId]);
  return (
    <section>
      <p className="back">
        <a href="/topics">← Topics</a>
      </p>
      {error && <p role="alert">{error}</p>}
      {topic && (
        <>
          <PageHeader title={topic.topic.name} lede={topic.topic.description || undefined} />
          <ul aria-label="Items in Topic" className="cards">
            {topic.items.map((item) => (
              <li key={item.id}>
                <ItemRow item={item} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
