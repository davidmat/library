import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ChatText } from "./ChatText";

afterEach(cleanup);

it("lays out a Chat answer's light Markdown as elements, never as HTML", () => {
  const { container } = render(
    <ChatText
      text={
        "You saved **one** item.\n\n**What it covers**\n- **Definition:** small `services`\n- *Teams* own them\n\n1. First\n2. Second\n\n<img src=x onerror=alert(1)>"
      }
    />,
  );
  expect(container.querySelector("p strong")?.textContent).toBe("one");
  expect([...container.querySelectorAll("ul > li")].map((li) => li.textContent)).toEqual([
    "Definition: small services",
    "Teams own them",
  ]);
  expect(container.querySelector("ul li code")?.textContent).toBe("services");
  expect(container.querySelector("ul li em")?.textContent).toBe("Teams");
  expect(container.querySelectorAll("ol > li")).toHaveLength(2);
  expect(container.querySelector("img")).toBeNull();
  expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  expect(container.textContent).not.toContain("**");
});

it("keeps underscores inside words, and still reads _emphasis_ (PR 106 review)", () => {
  const { container } = render(<ChatText text="Open my_file_name.ts, then read _this_ part." />);
  expect(container.textContent).toBe("Open my_file_name.ts, then read this part.");
  expect([...container.querySelectorAll("em")].map((em) => em.textContent)).toEqual(["this"]);
});
