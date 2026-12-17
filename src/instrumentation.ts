/**
 * Runs once when the server starts. Automatic backups run in the server rather than from a page, so opening a page
 * never waits on the backup folder, and a backup is still taken while the app stays open for days (ADR 0013).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startAutoBackups } = await import("@/server/data-transfer/auto-backup");
  startAutoBackups();
}
