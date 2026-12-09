/**
 * A picture of one element as the browser tab shows it, for a video the page cannot read (a
 * YouTube player in its frame). YouTube gives a server-side browser only the start of a video, so
 * a moment's frame comes from the owner's own tab: the browser asks them to let the page see this
 * tab, and the picture is cut to the element (Region Capture). Null where the browser cannot do
 * that (Chromium only today), or when the owner says no.
 */

interface CropTargetStatic {
  fromElement(element: Element): Promise<unknown>;
}
type CroppableTrack = MediaStreamTrack & { cropTo(target: unknown): Promise<void> };

/** How long the tab's cut picture may take to arrive. */
const FRAME_MS = 4000;
/** New pictures to see after the page is ready, and how long to wait for them. */
const FRESH_FRAMES = 2;
const FRESH_MS = 600;

export function canTakeTabFrame(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getDisplayMedia === "function" &&
    "CropTarget" in globalThis
  );
}

export async function tabFrame(
  element: Element,
  /** Runs once the owner has said yes, before the picture is taken (to put the video back). */
  ready?: () => Promise<void>,
): Promise<{ mediaType: "image/jpeg"; data: string } | null> {
  if (!canTakeTabFrame()) return null;
  let stream: MediaStream | null = null;
  const video = document.createElement("video");
  try {
    const target = await (
      globalThis as unknown as { CropTarget: CropTargetStatic }
    ).CropTarget.fromElement(element);
    stream = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: { displaySurface: "browser" },
      // Only this tab is offered, so the picture cannot come from anything else on the computer.
      preferCurrentTab: true,
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
      monitorTypeSurfaces: "exclude",
    } as DisplayMediaStreamOptions);
    const track = stream.getVideoTracks()[0] as CroppableTrack | undefined;
    // Cutting to the element only works on this tab's own picture: anything else is refused.
    if (!track || typeof track.cropTo !== "function") return null;
    await track.cropTo(target);
    video.muted = true;
    video.srcObject = stream;
    // play() settles only once a picture arrives, and a tab that does not change may send none:
    // the wait for the cut picture below is what gives up.
    video.play().catch(() => {});
    await ready?.();
    const box = element.getBoundingClientRect();
    // Pictures from before the cut are of the whole tab: wait for one in the element's shape.
    const cut = () =>
      video.videoWidth > 0 &&
      Math.abs(video.videoWidth / video.videoHeight - box.width / box.height) < 0.05;
    const until = Date.now() + FRAME_MS;
    while (!cut()) {
      if (Date.now() > until) return null;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // The picture in hand may be from before `ready` (the video elsewhere, or still loading): take
    // one that arrives now. A tab that does not change sends none, so the wait is short.
    await new Promise<void>((resolve) => {
      let frames = 0;
      const next = () => {
        if (++frames >= FRESH_FRAMES) resolve();
        else video.requestVideoFrameCallback(next);
      };
      video.requestVideoFrameCallback(next);
      setTimeout(resolve, FRESH_MS);
    });
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    const url = canvas.toDataURL("image/jpeg", 0.85);
    return { mediaType: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
  } catch {
    // The owner said no, or the browser refused: the moment is kept without a picture.
    return null;
  } finally {
    for (const track of stream?.getTracks() ?? []) track.stop();
    video.srcObject = null;
  }
}
