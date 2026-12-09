/**
 * The Chat stream polls one cheap query and reads the whole message only when it changed
 * (decision 291), so a five-minute stream stays under D1's per-request query limit.
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { Cards } from "../src/cards";
import { Chat } from "../src/chat";
import { createUser } from "./helpers";

describe("a Chat message's version", () => {
  it("moves with its steps, text, status and cards, and stays put otherwise", async () => {
    const { id: userId } = await createUser();
    const chat = new Chat(env.DB, userId);
    const { answer } = await chat.send("owner", "What did I save on retries?");
    const versions = [await chat.version(answer.id)];
    expect(await chat.version(answer.id)).toBe(versions[0]);

    await chat.addSteps(answer.id, ["Searched the library"]);
    versions.push(await chat.version(answer.id));
    await new Cards(env.DB, userId).post({
      kind: "insight",
      body: "Two of your saves disagree on backoff.",
      chatMessageId: answer.id,
      origin: "chat",
    });
    versions.push(await chat.version(answer.id));
    await chat.finish(answer.id, "You saved one article on retries.");
    versions.push(await chat.version(answer.id));

    expect(new Set(versions).size).toBe(versions.length);
    expect(await chat.version("not-a-message")).toBeNull();
    // Another user's message has no version for this user.
    const other = await createUser("Someone else");
    expect(await new Chat(env.DB, other.id).version(answer.id)).toBeNull();
  });
});
