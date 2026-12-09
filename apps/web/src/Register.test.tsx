// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { Register } from "./Register";

afterEach(cleanup);

describe("Register", () => {
  it("tells the shell the visitor is signed in once the account exists", async () => {
    const register = vi.fn(async () => undefined);
    const onDone = vi.fn();
    const signedIn = vi.fn();
    window.addEventListener("library:signed-in", signedIn);
    render(<Register api={{ register } as unknown as Api} hash="#invite=abc" onDone={onDone} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "David" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create passkey" }));
    });
    window.removeEventListener("library:signed-in", signedIn);
    expect(register).toHaveBeenCalledWith("abc", "David");
    expect(signedIn).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalled();
  });
});
