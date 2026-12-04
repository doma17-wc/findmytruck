import { NextResponse } from "next/server";
import { getAppSetting } from "@/lib/settings";
import {
  refreshStaleFlags,
  runDailyMaintenance,
  sendCheckinReminders,
  sendOperatorReport,
  sendWeeklyCheckins,
} from "@/lib/weeklyCheckin";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Vercel Cron entry point (see vercel.json). Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; anything else is rejected.
 *
 *   /api/cron/weekly    Monday: stale flags, check-in mails, operator report
 *   /api/cron/reminder  Thursday: one reminder to owners who did not answer
 *   /api/cron/daily     clear finished week-offs, keep the database awake
 *
 * Owner mails can be switched off with app_settings key "weekly_checkin_paused" = true.
 */
export async function GET(req: Request, { params }: { params: { job: string } }) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const paused = await getAppSetting<boolean>("weekly_checkin_paused", false);

    switch (params.job) {
      case "weekly": {
        const stale = await refreshStaleFlags();
        const sent = paused ? { owners: 0, trucks: 0, failed: 0 } : await sendWeeklyCheckins();
        await sendOperatorReport(new Date(), sent, stale);
        console.log("[cron:weekly]", JSON.stringify({ paused, stale, sent }));
        return NextResponse.json({ ok: true, paused, stale, sent });
      }
      case "reminder": {
        const sent = paused ? { owners: 0, trucks: 0 } : await sendCheckinReminders();
        console.log("[cron:reminder]", JSON.stringify({ paused, sent }));
        return NextResponse.json({ ok: true, paused, sent });
      }
      case "daily": {
        const result = await runDailyMaintenance();
        console.log("[cron:daily]", JSON.stringify(result));
        return NextResponse.json({ ok: true, ...result });
      }
      default:
        return NextResponse.json({ error: "unknown job" }, { status: 404 });
    }
  } catch (err) {
    console.error(`[cron:${params.job}]`, err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
