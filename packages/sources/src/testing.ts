/**
 * A trivial connector, for tests only: each check yields the next numbered entry under the
 * address. It exists to prove that a new kind of source needs nothing outside this package
 * (docs/roadmap.md, milestone 7): tests register it and use it through the API and the web app.
 */
import type { Connector } from "./connector";

export interface CounterCursor {
  /** The number of the last entry made. */
  last: number;
}

export const counterConnector: Connector<number, CounterCursor> = {
  kind: "counter",
  label: "Counter",
  description: "Makes one numbered entry per check. For tests.",
  fields: [
    { name: "base", label: "Base address", type: "url", required: true },
    { name: "label", label: "Label", type: "text", required: false, placeholder: "Entry" },
  ],
  // An account-level setting, to prove a connector's Membership section needs no code elsewhere.
  accountFields: [{ name: "prefix", label: "Title prefix", type: "text", required: false }],
  prepare(settings) {
    return {
      address: (settings.base ?? "").replace(/\/*$/, "/"),
      settings: { label: settings.label ?? "Entry" },
    };
  },
  async check(source) {
    return {
      unchanged: false,
      raw: [(source.cursor?.last ?? 0) + 1],
      title: `Counter at ${source.address}`,
      siteUrl: null,
      marker: {},
    };
  },
  map(n, source) {
    return {
      key: String(n),
      url: `${source.address}${n}`,
      title: `${source.account?.prefix ?? ""}${source.settings.label ?? "Entry"} ${n}`,
      author: null,
      publishedAt: null,
      summary: `Number ${n}.`,
      content: null,
    };
  },
  cursor(previous, _checked, entries) {
    return { last: Math.max(previous?.last ?? 0, ...entries.map((e) => Number(e.key))) };
  },
};
