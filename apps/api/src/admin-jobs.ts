/**
 * The admin page's background jobs (decision 370): each step of the cron trigger with its last
 * run, and "Run now". Mounted under `/admin`, so only admins reach it.
 */
import { JobName } from "@library/schema";
import { Hono } from "hono";
import type { AppEnv } from "./auth";
import { jobStates, startJob } from "./jobs";

export const adminJobs = new Hono<AppEnv>();

adminJobs.get("/", async (c) => c.json({ jobs: await jobStates(c.env.DB) }));

/**
 * Queues a run now. 409 with the unfinished run while one asked for here has not finished; 503
 * when the queue refuses it.
 */
adminJobs.post("/:job/run", async (c) => {
  const job = JobName.safeParse(c.req.param("job"));
  if (!job.success) return c.json({ error: "no such job" }, 404);
  const started = await startJob(c.env, job.data, c.var.userId);
  if ("busy" in started)
    return c.json({ error: "a run is already under way", run: started.busy }, 409);
  // The queue refused it: the run is recorded as failed, and the admin is told now.
  if (started.run.status === "failed")
    return c.json({ error: `The run ${started.run.error ?? "could not be queued"}.` }, 503);
  return c.json(started.run, 202);
});
