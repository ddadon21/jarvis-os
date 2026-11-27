/**
 * Like window.setInterval, but skips ticks while the tab is hidden, so open
 * background tabs do not keep loading the local JARVIS server. Returns the
 * interval id, so existing window.clearInterval(timer) cleanup still works.
 */
export function everyVisible(callback: () => unknown, ms: number): number {
  return window.setInterval(() => {
    if (typeof document !== "undefined" && document.hidden) return;
    callback();
  }, ms);
}
