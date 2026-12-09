import { describe, expect, it } from "vitest";
import { botWall } from "../src/index";

/** The shape of the page DataDome served the Library's server for a New York Times article. */
const DATADOME = `<html lang="en"><head><title>nytimes.com</title><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="margin:0"><script data-cfasync="false">var dd={'rt':'c','cid':'TEST','host':'geo.captcha-delivery.com'}</script><script data-cfasync="false" src="https://ct.captcha-delivery.com/c.js"></script><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=TEST" title="DataDome CAPTCHA" width="100%" height="100%" frameborder="0"></iframe></body></html>`;

const CLOUDFLARE = `<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head><body><div class="main-wrapper"><noscript>Enable JavaScript and cookies to continue</noscript></div><script>(function(){window._cf_chl_opt={cvId: '3'};}());</script></body></html>`;

const ARTICLE_WITH_VENDOR_SCRIPTS = `<html><head><title>A long read</title><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script><script src="https://js.datadome.co/tags.js"></script></head><body><article><h1>A long read</h1>${"<p>Plenty of real article text in this paragraph, the kind a reader came for. </p>".repeat(40)}</article><script>var dd={host:'geo.captcha-delivery.com'}</script></body></html>`;

describe("bot walls", () => {
  it("recognises a DataDome captcha page", () => {
    expect(botWall(DATADOME)).toBe("DataDome");
  });

  it("recognises a Cloudflare interstitial", () => {
    expect(botWall(CLOUDFLARE)).toBe("Cloudflare");
  });

  it("never calls a page with an article's worth of text a wall, whatever scripts it loads", () => {
    expect(botWall(ARTICLE_WITH_VENDOR_SCRIPTS)).toBeNull();
  });

  it("leaves a short ordinary page alone", () => {
    expect(
      botWall("<html><head><title>Note</title></head><body><p>Short.</p></body></html>"),
    ).toBeNull();
  });
});
