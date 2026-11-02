import { localCalendarDate, type CalendarDate } from "@/domain/calendar-date";
import type { PortfolioSnapshot } from "@/domain/portfolio";
import type { AppSettings } from "@/domain/settings";
import { getConnection } from "@/server/db/client";
import { getPortfolioSnapshot } from "./portfolio";
import { getSettings } from "./settings";

export interface PageData {
  snapshot: PortfolioSnapshot;
  settings: AppSettings;
  today: CalendarDate;
}

/** What most screens start from. "Today" is the user's own calendar day. */
export function getPageData(): PageData {
  const { db } = getConnection();
  return { snapshot: getPortfolioSnapshot(db), settings: getSettings(db), today: localCalendarDate(new Date()) };
}
