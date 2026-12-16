/*
 * Full screen with a landscape lock, for the Fit button.
 * Android Chrome can lock the screen to landscape after full screen is on.
 * iPhone Safari has neither full screen for a page nor orientation lock, so there
 * the call quietly does nothing and the game asks the player to turn the phone.
 */

type LockableOrientation = ScreenOrientation & { lock?: (o: 'landscape') => Promise<void> };

/** Enters full screen and asks for landscape. Resolves true only if the lock was accepted. */
export async function enterLandscapeFullscreen(): Promise<boolean> {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    // Refused by the browser: keep going, the page still fits the window.
  }
  try {
    const orientation = screen.orientation as LockableOrientation | undefined;
    if (orientation?.lock) {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Not allowed here (not full screen, desktop browser, or iPhone).
  }
  return false;
}

/** Leaves full screen and releases any orientation lock. */
export function exitFullscreenAndUnlock(): void {
  try {
    const orientation = screen.orientation as (ScreenOrientation & { unlock?: () => void }) | undefined;
    orientation?.unlock?.();
  } catch {
    // Nothing to release.
  }
  document.exitFullscreen?.().catch(() => {});
}

/** True on a touch phone or tablet held upright, where the game reads better turned sideways. */
export function isUprightTouchScreen(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse && window.innerHeight > window.innerWidth;
}
