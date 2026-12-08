import type { ItemsOfTopic, TopicList } from "@library/schema";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { ItemRow } from "./ItemRow";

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
      <h1>Topics</h1>
      <p>
        <small>Topics are kept up to date automatically as you save.</small>
      </p>
      {error && <p role="alert">{error}</p>}
      {topics === null ? (
        !error && <p>Loading…</p>
      ) : topics.length === 0 ? (
        <p>No Topics yet. They appear as saved items are processed.</p>
      ) : (
        <ul aria-label="Topics" style={{ listStyle: "none", padding: 0 }}>
          {topics.map((t) => (
            <li key={t.id} style={{ padding: "0.3rem 0" }}>
              <a href={`/topics/${encodeURIComponent(t.id)}`}>{t.name}</a>{" "}
              <small>({t.items})</small>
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
      <p>
        <a href="/topics">← Topics</a>
      </p>
      {error && <p role="alert">{error}</p>}
      {topic && (
        <>
          <h1>{topic.topic.name}</h1>
          <ul aria-label="Items in Topic" style={{ listStyle: "none", padding: 0 }}>
            {topic.items.map((item) => (
              <li key={item.id} style={{ padding: "0.4rem 0" }}>
                <ItemRow item={item} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
