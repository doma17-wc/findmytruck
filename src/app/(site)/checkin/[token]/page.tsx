import Link from "next/link";
import { CalendarCheck2, CheckCircle2, Clock, PauseCircle } from "lucide-react";
import { getServiceSupabase } from "@/lib/supabase/admin";
import { occursOn } from "@/lib/geo";
import type { TruckSchedule } from "@/lib/types";
import { addDays, zurichWeekStart } from "@/lib/weekOff";
import { respondToCheckin } from "../actions";

export const metadata = { title: "Wochen-Check", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

interface PageProps {
  params: { token: string };
  searchParams: { a?: string; done?: string };
}

function Shell({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand">{icon}</div>
      <h1 className="mt-4 text-center text-xl font-extrabold text-neutral-900">{title}</h1>
      <div className="mt-4">{children}</div>
    </div>
  );
}

export default async function CheckinPage({ params, searchParams }: PageProps) {
  const db = getServiceSupabase();
  const token = params.token;
  const checkin =
    db && UUID_RE.test(token)
      ? (
          await db
            .from("schedule_checkins")
            .select("id, truck_id, week_start, responded_at, response, trucks(name, slug)")
            .eq("token", token)
            .maybeSingle()
        ).data
      : null;

  if (!checkin) {
    return (
      <Shell icon={<Clock className="h-7 w-7" />} title="Link ungültig">
        <p className="text-center text-sm text-neutral-600">
          Dieser Link funktioniert nicht mehr. Eure Zeiten könnt ihr jederzeit im Dashboard ändern.
        </p>
        <div className="mt-6 text-center">
          <Link href="/dashboard" className="inline-block rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white">
            Zum Dashboard
          </Link>
        </div>
      </Shell>
    );
  }

  const truck = checkin.trucks as unknown as { name: string; slug: string } | null;
  const week = checkin.week_start as string;
  const current = week === zurichWeekStart();
  const done = searchParams.done ?? (checkin.responded_at ? (checkin.response === "paused" ? "pause" : "confirm") : null);

  if (done === "confirm" || done === "pause") {
    return (
      <Shell
        icon={done === "pause" ? <PauseCircle className="h-7 w-7" /> : <CheckCircle2 className="h-7 w-7" />}
        title={done === "pause" ? "Pause eingetragen" : "Danke, bestätigt!"}
      >
        <p className="text-center text-sm text-neutral-600">
          {done === "pause"
            ? `${truck?.name ?? "Euer Truck"} erscheint diese Woche nicht auf der Karte. Ab Montag ${new Intl.DateTimeFormat("de-CH", { day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(`${addDays(week, 7)}T12:00:00Z`))} seid ihr automatisch wieder sichtbar.`
            : `${truck?.name ?? "Euer Truck"} ist für diese Woche bestätigt. Bis nächsten Montag!`}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          {truck?.slug && (
            <Link href={`/trucks/${truck.slug}`} className="rounded-full border border-neutral-200 px-4 py-2 text-sm font-bold text-neutral-800">
              Profil ansehen
            </Link>
          )}
          <Link href="/dashboard" className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white">
            Dashboard
          </Link>
        </div>
      </Shell>
    );
  }

  if (!current) {
    return (
      <Shell icon={<Clock className="h-7 w-7" />} title="Diese Woche ist vorbei">
        <p className="text-center text-sm text-neutral-600">
          Der Link galt für eine frühere Woche. Am Montag kommt die nächste Mail.
        </p>
      </Shell>
    );
  }

  const { data: rows } = await db!
    .from("truck_schedules")
    .select("*")
    .eq("truck_id", checkin.truck_id)
    .is("specific_date", null);
  const lines = ((rows ?? []) as TruckSchedule[])
    .filter((s) => {
      const [y, m, d] = addDays(week, s.day_of_week).split("-").map(Number);
      return occursOn(s, new Date(y, m - 1, d));
    })
    .sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time))
    .map((s) => `${DAY_DE[s.day_of_week]} ${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)} · ${s.location_name}`);

  const preselect = searchParams.a === "pause" ? "pause" : searchParams.a === "confirm" ? "confirm" : null;

  return (
    <Shell icon={<CalendarCheck2 className="h-7 w-7" />} title={truck?.name ?? "Wochen-Check"}>
      <p className="text-center text-sm text-neutral-600">Stimmen eure Zeiten diese Woche?</p>
      <div className="mt-5 rounded-2xl border border-neutral-200 bg-white p-4">
        {lines.length ? (
          <ul className="space-y-1.5 text-[14px] text-neutral-800">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">Noch keine Tour gespeichert.</p>
        )}
      </div>
      <form action={respondToCheckin} className="mt-5 space-y-2">
        <input type="hidden" name="token" value={token} />
        <button
          name="answer"
          value="confirm"
          className={`w-full rounded-xl px-4 py-3 text-sm font-bold ${
            preselect === "pause" ? "border border-neutral-200 text-neutral-800" : "bg-brand text-white"
          }`}
        >
          ✓ Stimmt so
        </button>
        <button
          name="answer"
          value="pause"
          className={`w-full rounded-xl px-4 py-3 text-sm font-bold ${
            preselect === "pause" ? "bg-brand text-white" : "border border-neutral-200 text-neutral-800"
          }`}
        >
          Diese Woche Pause
        </button>
        <Link href="/dashboard" className="block w-full rounded-xl px-4 py-3 text-center text-sm font-bold text-neutral-600">
          Zeiten ändern im Dashboard
        </Link>
      </form>
    </Shell>
  );
}
