/**
 * Bot walls: the page a site's bot protection serves instead of the article (a captcha, a
 * "checking your browser" interstitial, an access-denied page). Saving one as the item gives an
 * item called "nytimes.com" with a captcha for content, so the pipeline refuses it (decision 352).
 *
 * Only short pages count: the same vendors put their scripts on real pages too, so a page with
 * an article's worth of text is never a wall, whatever scripts it loads.
 */

/** Visible text above this many characters is a real page, never a wall. */
const MAX_WALL_TEXT = 1_500;

const WALLS: { vendor: string; pattern: RegExp }[] = [
  { vendor: "DataDome", pattern: /captcha-delivery\.com|title="DataDome/i },
  {
    vendor: "Cloudflare",
    pattern:
      /<title>\s*(?:Just a moment\.\.\.|Attention Required! \| Cloudflare)\s*<\/title>|window\._cf_chl_opt|cf-browser-verification/i,
  },
  {
    vendor: "HUMAN (PerimeterX)",
    pattern: /px-captcha|_pxAppId[\s\S]*captcha|Press &amp; Hold|Press & Hold/i,
  },
  { vendor: "Imperva", pattern: /_Incapsula_Resource|Incapsula incident ID/i },
  { vendor: "AWS WAF", pattern: /awsWafCookieDomainList|AwsWafIntegration/i },
  {
    vendor: "Akamai",
    pattern: /<title>\s*Access Denied\s*<\/title>[\s\S]*errors\.edgesuite\.net/i,
  },
  { vendor: "Vercel", pattern: /<title>\s*Vercel Security Checkpoint\s*<\/title>/i },
];

function visibleText(html: string): string {
  return html
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The bot-protection vendor whose wall this page is, or null for a real page. */
export function botWall(html: string): string | null {
  if (visibleText(html).length > MAX_WALL_TEXT) return null;
  return WALLS.find((wall) => wall.pattern.test(html))?.vendor ?? null;
}
