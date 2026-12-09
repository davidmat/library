import { formatTime } from "@library/reader";
import type { Item, ItemMedia, MediaPlayer } from "@library/schema";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Api } from "./api";

/** Plays an item's media from a time: the item page calls it for passages and highlights. */
export interface MediaHandle {
  seek(seconds: number): void;
  /** Where playback is now, in seconds. */
  position(): number;
  /**
   * The frame on screen as a PNG, when the player lets the page draw it (a file the API serves);
   * null for YouTube, whose frames the server makes instead.
   */
  frame(): Promise<{ mediaType: "image/png"; data: string } | null>;
}

/** How often the media panel refreshes while a transcript or visual pass is under way. */
export const MEDIA_POLL_MS = 3000;

/** YouTube's embedded player, seeked through its postMessage interface (no script to load). */
function YouTubePlayer({
  videoId,
  frameRef,
  startAt,
}: {
  videoId: string;
  frameRef: React.RefObject<HTMLIFrameElement | null>;
  startAt: number | null;
}) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <div style={{ position: "relative", paddingTop: "56.25%" }}>
      <iframe
        ref={frameRef}
        title="Video player"
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?enablejsapi=1&origin=${encodeURIComponent(origin)}${startAt !== null ? `&start=${Math.floor(startAt)}` : ""}`}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
      />
    </div>
  );
}

function FilePlayer({
  player,
  mediaRef,
}: {
  player: Extract<MediaPlayer, { kind: "audio" | "video" }>;
  mediaRef: React.RefObject<HTMLMediaElement | null>;
}) {
  // The API's copy needs the session cookie, which media elements send only when asked to.
  const credentials = player.src.startsWith("http") ? "use-credentials" : undefined;
  return player.kind === "audio" ? (
    // biome-ignore lint/a11y/useMediaCaption: the transcript is shown beside the player
    <audio
      ref={mediaRef as React.RefObject<HTMLAudioElement>}
      controls
      preload="metadata"
      crossOrigin={credentials}
      src={player.src}
      style={{ width: "100%" }}
      aria-label="Audio player"
    />
  ) : (
    // biome-ignore lint/a11y/useMediaCaption: the transcript is shown beside the player
    <video
      ref={mediaRef as React.RefObject<HTMLVideoElement>}
      controls
      preload="metadata"
      crossOrigin={credentials}
      src={player.src}
      style={{ width: "100%" }}
      aria-label="Video player"
    />
  );
}

/**
 * The player of a video or audio item, the transcript's state and the visual pass. The transcript
 * itself is in the item's content, in the reading view below.
 */
export const MediaPanel = forwardRef<
  MediaHandle,
  {
    api: Api;
    item: Item;
    onTranscript?: () => void;
    /** Where playback is, in seconds, and how long the media is: the item's progress. */
    onPosition?: (seconds: number, duration: number) => void;
    /** Opens the player at this second (a video moment's link, `?t=`). */
    startAt?: number | null;
    /** Captures the moment on screen (videos only; decision 217). */
    onCaptureMoment?: () => void;
  }
>(function MediaPanel(
  { api, item, onTranscript, onPosition, startAt = null, onCaptureMoment },
  ref,
) {
  const [media, setMedia] = useState<ItemMedia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  /** The last position YouTube's player reported. */
  const youtubePosition = useRef(startAt ?? 0);

  const load = useCallback(async () => {
    try {
      setMedia(await api.media(item.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, item.id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh while work is under way; reload the content once a transcript arrives.
  const pending = media?.transcript.status === "pending" || media?.visual.status === "pending";
  const transcriptDone = media?.transcript.status === "done";
  const sawPending = useRef(false);
  useEffect(() => {
    if (media?.transcript.status === "pending") sawPending.current = true;
    if (transcriptDone && sawPending.current) {
      sawPending.current = false;
      onTranscript?.();
    }
  }, [media?.transcript.status, transcriptDone, onTranscript]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void load(), MEDIA_POLL_MS);
    return () => clearInterval(timer);
  }, [pending, load]);

  const player = media?.player ?? null;

  // Report the playback position: from the media element, or from YouTube's player, which posts
  // its state once it is told someone is listening.
  useEffect(() => {
    if (!onPosition || !player) return;
    if (player.kind !== "youtube") {
      const element = mediaRef.current;
      if (!element) return;
      const report = () => onPosition(element.currentTime, element.duration);
      element.addEventListener("timeupdate", report);
      element.addEventListener("pause", report);
      return () => {
        element.removeEventListener("timeupdate", report);
        element.removeEventListener("pause", report);
      };
    }
    let duration = 0;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow || typeof event.data !== "string")
        return;
      try {
        const message = JSON.parse(event.data) as {
          event?: string;
          info?: { currentTime?: number; duration?: number };
        };
        if (message.event !== "infoDelivery" || !message.info) return;
        if (typeof message.info.duration === "number") duration = message.info.duration;
        if (typeof message.info.currentTime === "number") {
          youtubePosition.current = message.info.currentTime;
          onPosition(message.info.currentTime, duration);
        }
      } catch {
        // Not a message from the player.
      }
    };
    const listen = () =>
      frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening" }), "*");
    const frame = frameRef.current;
    frame?.addEventListener("load", listen);
    window.addEventListener("message", onMessage);
    return () => {
      frame?.removeEventListener("load", listen);
      window.removeEventListener("message", onMessage);
    };
  }, [onPosition, player]);

  const seek = useCallback(
    (seconds: number) => {
      if (player?.kind === "youtube") {
        const target = frameRef.current?.contentWindow;
        const send = (func: string, args: unknown[]) =>
          target?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
        send("seekTo", [seconds, true]);
        send("playVideo", []);
        frameRef.current?.scrollIntoView?.({ block: "nearest" });
      } else if (mediaRef.current) {
        mediaRef.current.currentTime = seconds;
        void mediaRef.current.play?.()?.catch(() => {});
        mediaRef.current.scrollIntoView?.({ block: "nearest" });
      }
    },
    [player],
  );
  // A file opened at a time starts there once its metadata is in.
  useEffect(() => {
    const element = mediaRef.current;
    if (!element || startAt === null || player?.kind === "youtube") return;
    const start = () => {
      element.currentTime = startAt;
    };
    if (element.readyState >= 1) start();
    else element.addEventListener("loadedmetadata", start, { once: true });
    return () => element.removeEventListener("loadedmetadata", start);
  }, [player, startAt]);

  const position = useCallback(
    () =>
      player?.kind === "youtube" ? youtubePosition.current : (mediaRef.current?.currentTime ?? 0),
    [player],
  );
  const frame = useCallback(async () => {
    const video = mediaRef.current;
    if (player?.kind !== "video" || !(video instanceof HTMLVideoElement) || !video.videoWidth)
      return null;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d")?.drawImage(video, 0, 0);
      // Throws when the video came from elsewhere without permission to read it.
      const url = canvas.toDataURL("image/png");
      return { mediaType: "image/png" as const, data: url.slice(url.indexOf(",") + 1) };
    } catch {
      return null;
    }
  }, [player]);
  useImperativeHandle(ref, () => ({ seek, position, frame }), [seek, position, frame]);

  async function ask(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!media) return error ? <p role="alert">{error}</p> : null;
  const { transcript, visual } = media;
  return (
    <section aria-label="Media" style={{ margin: "1rem 0" }}>
      {player?.kind === "youtube" && (
        <YouTubePlayer videoId={player.videoId} frameRef={frameRef} startAt={startAt} />
      )}
      {player && player.kind !== "youtube" && <FilePlayer player={player} mediaRef={mediaRef} />}
      {player && player.kind !== "audio" && onCaptureMoment ? (
        <p className="capture-actions">
          <button type="button" onClick={onCaptureMoment}>
            Capture this moment
          </button>
        </p>
      ) : null}
      <p data-testid="transcript-status">
        {transcript.status === "done"
          ? `Transcript ${transcript.source === "captions" ? "from the platform's captions" : "made by a model"}. Click a passage to play from there.`
          : transcript.status === "pending"
            ? "Making the transcript…"
            : transcript.status === "failed"
              ? `No transcript: ${transcript.error ?? "it could not be made"}.`
              : "No transcript yet."}{" "}
        {(transcript.status === "failed" || transcript.status === "none") && (
          <button type="button" onClick={() => void ask(() => api.requestTranscript(item.id))}>
            Get transcript
          </button>
        )}
      </p>
      {player?.kind === "youtube" && (
        <div>
          <h2>What the video shows</h2>
          {visual.status === "done" ? (
            visual.scenes.length ? (
              <ul aria-label="Visual notes" style={{ paddingLeft: "1.2rem" }}>
                {visual.scenes.map((scene) => (
                  <li key={`${scene.start}-${scene.text.slice(0, 20)}`}>
                    <button
                      type="button"
                      aria-label={`Play from ${formatTime(scene.start)}`}
                      onClick={() => seek(scene.start)}
                    >
                      {formatTime(scene.start)}
                    </button>{" "}
                    {scene.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p>The visual pass found nothing beyond what is said.</p>
            )
          ) : visual.status === "pending" ? (
            <p>Watching the video…</p>
          ) : (
            <p>
              {visual.status === "failed" ? `The visual pass failed: ${visual.error ?? ""} ` : ""}
              <button type="button" onClick={() => void ask(() => api.requestVisualPass(item.id))}>
                Run visual pass
              </button>
            </p>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
});
