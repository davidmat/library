import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extract } from "../src/index";
import { findMedia } from "../src/media";

const URL = "https://www.nytimes.com/2026/09/29/opinion/ezra-klein-podcast-bill-gates.html";
const html = readFileSync(
  new globalThis.URL(
    "../../../corpus/nytimes-ezra-klein-gates-transcript/source.html",
    import.meta.url,
  ),
  "utf8",
);

describe("a news site's video episode page with its transcript as text", () => {
  it("takes the title and authors from the page, not the site's name", async () => {
    const result = await extract({ html, url: URL });
    expect(result.title).toBe("Bill Gates’s Blunt Warning on A.I.");
    expect(result.author).toBe("Ezra Klein, Jack McCordick");
    expect(result.language).toBe("en");
  });

  it("is a video, by the VideoObject that has the page's own title, with its episode's audio", () => {
    expect(findMedia(html, URL)).toMatchObject({
      kind: "video",
      audio: expect.stringMatching(/^https:\/\/nyt\.simplecastaudio\.com\/.+\/default\.mp3/),
      video: null,
    });
  });

  it("is not a video when the page only embeds a clip with another name", () => {
    const article = `<html><head><title>Rates rise again</title>
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
        {"@type":"NewsArticle","headline":"Rates rise again"},
        {"@type":"VideoObject","name":"What a rate rise means for you","contentUrl":"https://cdn.example/clip.mp4"}]}</script>
      </head><body><h1>Rates rise again</h1><p>Text.</p></body></html>`;
    expect(findMedia(article, "https://news.example/rates").kind).toBeNull();
  });

  it("is an episode when the only media it names with its title is audio", () => {
    const episode = `<html><head><title>Episode 12: Gardens</title>
      <script type="application/ld+json">{"@type":"PodcastEpisode","name":"x"}</script>
      <script type="application/ld+json">{"@type":"AudioObject","name":"Episode 12: Gardens","contentUrl":"/ep12.mp3"}</script>
      </head><body><h1>Episode 12: Gardens</h1></body></html>`;
    expect(findMedia(episode, "https://pod.example/12")).toMatchObject({
      kind: "audio",
      audio: "https://pod.example/ep12.mp3",
    });
  });
});
