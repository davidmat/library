import { z } from "zod";

/** Response of `GET /health`. Shared by the API and every client. */
export const Health = z.object({
  status: z.literal("ok"),
  /** Git commit the running build was made from, or "local" in development. */
  commit: z.string().min(1),
  /** Deployment environment name: local, staging or production. */
  environment: z.enum(["local", "staging", "production"]),
});

export type Health = z.infer<typeof Health>;
export * from "./admin";
export * from "./assistant";
export * from "./content";
export * from "./knowledge";
export * from "./librarian";
export * from "./library";
export * from "./periodicals";
export * from "./publicist";
export * from "./urls";
