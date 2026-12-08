import { agentRuntime } from "../agent/runtime";

/**
 * Hands a comment to the Librarian at once (decision 216). A run that cannot start now (the
 * budget) leaves the comment open; the owner sees it unanswered and the next reply tries again.
 */
export async function askAboutComment(env: Env, userId: string, commentId: string): Promise<void> {
  await agentRuntime(env)
    .run(userId, { kind: "comment", commentId }, `comment:${commentId}:${Date.now()}`)
    .catch((error) => console.error("Comment run failed", commentId, error));
}
