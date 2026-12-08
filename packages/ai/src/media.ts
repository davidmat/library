/**
 * Prompts and reply parsing for video and audio (docs/architecture.md, "Media"): a transcript from
 * the `watch` workload when the platform has none, and the visual pass.
 */
import { z } from "zod";
import { type Cue, type Models, parseJsonReply } from "./models.ts";
import type { Priority } from "./workloads.ts";

/** Generator labels of media renditions: workload alias and prompt version. */
export const WATCH_TRANSCRIPT_GENERATOR = "watch-transcript@1";
export const VISUAL_GENERATOR = "watch-visual@1";

export const TRANSCRIPT_PROMPT = `Transcribe everything that is said in this video, word for word, in the language it is spoken in. Do not summarise, translate or leave anything out.

Answer with JSON only:
{"language": "<BCP 47 code of the spoken language>", "segments": [{"start": <seconds>, "end": <seconds>, "text": "<what is said>"}]}

Each segment is one to three sentences, in order, with start and end times in seconds from the start of the video. If nothing is spoken, answer {"language": "und", "segments": []}.`;

export const VISUAL_PROMPT = `You are making notes on a video for a personal library, so that it can be searched and read later without watching. The spoken words are transcribed separately: describe what is shown.

Note, in order, each slide, chart, diagram, demo, whiteboard, code listing and piece of on-screen text that matters. Copy on-screen text and code exactly. Name products, people and places that are shown. Skip talking heads and decoration.

Answer with JSON only:
{"scenes": [{"start": <seconds>, "end": <seconds>, "text": "<what is shown>"}]}

If nothing worth noting is shown, answer {"scenes": []}.`;

const Segment = z.object({
  start: z.coerce.number().nonnegative(),
  end: z.coerce.number().nonnegative(),
  text: z.string(),
});

const TranscriptReply = z.object({
  language: z.string().optional(),
  segments: z.array(Segment),
});

const VisualReply = z.object({ scenes: z.array(Segment) });

/** Cleans timed pieces from a model: drops empty ones, orders them and fixes inverted times. */
function cleanCues(cues: Cue[]): Cue[] {
  return cues
    .map((c) => ({ start: c.start, end: Math.max(c.start, c.end), text: c.text.trim() }))
    .filter((c) => c.text)
    .sort((a, b) => a.start - b.start);
}

/** A transcript of a public YouTube video from the video model. */
export async function watchTranscript(
  models: Models,
  videoUrl: string,
  priority: Priority,
): Promise<{ cues: Cue[]; language: string | null }> {
  const reply = TranscriptReply.parse(
    parseJsonReply(
      await models.watch(videoUrl, TRANSCRIPT_PROMPT, priority, {
        json: true,
        low: true,
        maxTokens: 60_000,
      }),
    ),
  );
  const language = reply.language && reply.language !== "und" ? reply.language : null;
  return { cues: cleanCues(reply.segments), language };
}

/** The visual pass over a public YouTube video: what is shown, in timed scenes. */
export async function visualPass(
  models: Models,
  videoUrl: string,
  priority: Priority,
): Promise<Cue[]> {
  const reply = VisualReply.parse(
    parseJsonReply(
      await models.watch(videoUrl, VISUAL_PROMPT, priority, { json: true, maxTokens: 16_000 }),
    ),
  );
  return cleanCues(reply.scenes);
}
