import { afterEach, describe, expect, it, vi } from "vitest";
import { leaves } from "../src/index";
import { ALL_BLOCKS } from "./fixtures";
import { mount } from "./helpers";

afterEach(() => vi.restoreAllMocks());

/** jsdom has no layout: lay leaves out 100px apart, scrolled down by `scrolled` pixels. */
function layout(root: HTMLElement, scrolled: number) {
  leaves(root).forEach((leaf, i) => {
    leaf.getBoundingClientRect = () =>
      ({ top: i * 100 - scrolled, bottom: i * 100 + 20 - scrolled }) as DOMRect;
  });
}

describe("reading position", () => {
  it("is the text-model offset of the first content in view", () => {
    const view = mount(ALL_BLOCKS);
    layout(view.root, 0);
    expect(view.offsetAtTop()).toBe(0);
    layout(view.root, 450);
    const sixth = leaves(view.root)[5] as HTMLElement;
    expect(view.offsetAtTop()).toBe(Number(sixth.dataset.o));
  });

  it("is the end of the content once scrolled past it, not the beginning", () => {
    const view = mount(ALL_BLOCKS);
    layout(view.root, 100_000);
    expect(view.offsetAtTop()).toBeGreaterThan(0);
    const last = leaves(view.root).at(-1) as HTMLElement;
    expect(view.offsetAtTop()).toBeGreaterThan(Number(last.dataset.o));
  });

  it("falls inside a tall leaf such as a long code block, in proportion", () => {
    const view = mount(ALL_BLOCKS);
    const all = leaves(view.root);
    const tall = all.find((leaf) => leaf.tagName === "CODE") as HTMLElement;
    all.forEach((leaf) => {
      leaf.getBoundingClientRect = () =>
        (leaf === tall
          ? { top: -500, bottom: 500, height: 1000 }
          : { top: -2000, bottom: -1900, height: 100 }) as DOMRect;
    });
    const start = Number(tall.dataset.o);
    const offset = view.offsetAtTop();
    expect(offset).toBeGreaterThan(start);
    expect(offset).toBeLessThan(start + (tall.textContent?.length ?? 0));
  });

  it("is restored by scrolling the content at that offset into view", () => {
    const view = mount(ALL_BLOCKS);
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    const target = leaves(view.root).find(
      (leaf) => leaf.textContent === "Second item",
    ) as HTMLElement;
    const offset = Number(target.dataset.o) + 3; // inside it
    expect(view.scrollToOffset(offset)).toBe(true);
    expect(scrolled).toEqual([target]);
  });
});
