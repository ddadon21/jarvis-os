/** Runs once when the Jarvis server starts (Node.js runtime only). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJarvisWatchers } = await import("./lib/jarvis-watchers");
    startJarvisWatchers();
  }
}
