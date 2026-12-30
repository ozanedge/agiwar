// Keep scheduling outside Pixi. An exception in any ticker listener otherwise
// prevents Pixi from requesting its next frame, even as snapshots keep arriving.
export function startFrames(
  update: (time: number) => void,
  trouble: (error: unknown, consecutive: number) => void,
  schedule: (fn: FrameRequestCallback) => number = requestAnimationFrame
) {
  let errors = 0;
  function frame(time: number) {
    schedule(frame);
    try {
      update(time);
      errors = 0;
    } catch (error) {
      trouble(error, ++errors);
    }
  }
  schedule(frame);
}
