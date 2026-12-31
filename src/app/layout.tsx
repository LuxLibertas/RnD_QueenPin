import type { Metadata } from "next";
import localFont from "next/font/local";
import { localCalendarDate } from "@/domain/calendar-date";
import { autoBackupStatus } from "@/server/data-transfer/auto-backup";
import { getConnection } from "@/server/db/client";
import { isTrendSnapshotDue } from "@/server/queries/trends";
import { AutoBackupNotice } from "@/ui/AutoBackupNotice";
import { RefreshOnFocus } from "@/ui/RefreshOnFocus";
import { Sidebar } from "@/ui/Sidebar";
import { SnapshotOnOpen } from "@/ui/SnapshotOnOpen";
import "./globals.css";

// Every screen reads live data from the local database, so nothing is prerendered at build time.
export const dynamic = "force-dynamic";

const jost = localFont({
  src: [
    { path: "../fonts/jost-v20-latin-regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/jost-v20-latin-500.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-body",
  fallback: ["Segoe UI", "system-ui", "sans-serif"],
});

const cormorant = localFont({
  src: [{ path: "../fonts/cormorant-garamond-v21-latin-500.woff2", weight: "500", style: "normal" }],
  variable: "--font-display",
  fallback: ["Georgia", "serif"],
});

export const metadata: Metadata = {
  title: "R&D QueenPin",
  description: "One portfolio, multiple perspectives, shared resources.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // From memory, never the backup folder, so a slow or missing drive can't delay a page.
  const backupFailure = autoBackupStatus()?.failure ?? null;
  return (
    <html lang="en-GB" className={`${jost.variable} ${cormorant.variable}`}>
      <body>
        {isTrendSnapshotDue(getConnection().db, localCalendarDate(new Date())) ? <SnapshotOnOpen /> : null}
        <RefreshOnFocus />
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <div className="app-shell">
          <Sidebar />
          <main id="main" className="app-main">
            {backupFailure !== null ? <AutoBackupNotice failure={backupFailure} /> : null}
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
