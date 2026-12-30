// Shared by the Pixi battlefield and the Canvas tactical view. Use bounded
// source-over colours so crossing beams cannot add up to a white patch.
export let lowFlash = false;

export function setupLighting(button: HTMLButtonElement) {
  const system = window.matchMedia("(prefers-reduced-motion: reduce)");
  const key = "agiwar.lowFlash";
  let choice: string | null = null;
  try { choice = window.localStorage.getItem(key); } catch { /* private browsing */ }
  function sync() {
    lowFlash = choice === null ? system.matches : choice === "true";
    button.setAttribute("aria-pressed", String(lowFlash));
    button.title = "Low flash (F) · " + (lowFlash ? "On" : "Off");
  }
  system.addEventListener("change", sync);
  button.onclick = () => {
    choice = String(!lowFlash);
    try { window.localStorage.setItem(key, choice); } catch { /* keep this session's choice */ }
    sync();
  };
  sync();
}

export function lightLevel(night: number) {
  return (lowFlash ? .53 : .94) * (1 - .24 * night);
}

// One soft attack and release per shot, including when replaying slow frames.
export function beamEnvelope(progress: number) {
  const v = Math.max(0, Math.min(1, progress / .21, (1 - progress) / .62));
  return v * v * (3 - 2 * v);
}

export function beamCore(kind: string) {
  if (kind === "rail") return 0x9dc2e8;
  if (kind === "tesla") return 0x77d1d9;
  return 0xf79468;
}
