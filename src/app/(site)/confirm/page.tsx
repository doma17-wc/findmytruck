import Link from "next/link";
import { CalendarCheck2, CheckCircle2, BellOff, PauseCircle, AlertCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { currentWeekPlan, DAY_DE, hasAnyStop } from "@/lib/checkins";
import type { TruckSchedule } from "@/lib/types";
import { respondCheckinAction } from "./actions";

export const metadata = { title: "Tour bestätigen", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: { t?: string; done?: string; stop?: string };
}

interface CheckinRow {
  truck_id: string;
  truck_name: string;
  truck_slug: string;
  week_start: string;
  response: string | null;
  responded_at: string | null;
  is_current_week: boolean;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] items-start justify-center bg-neutral-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-neutral-100 bg-white p-6 shadow-card sm:p-8">
        {children}
      </div>
    </div>
  );
}

function Notice({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand">{icon}</div>
      <h1 className="mt-4 text-xl font-extrabold text-neutral-900">{title}</h1>
      <p className="mt-2 text-sm text-neutral-600">{text}</p>
    </div>
  );
}

export default async function ConfirmPage({ searchParams }: PageProps) {
  const token = (searchParams.t ?? "").trim();
  const { data } = token ? await supabase.rpc("checkin_get", { p_token: token }) : { data: null };
  const row = ((data ?? []) as CheckinRow[])[0];

  if (!row) {
    return (
      <Shell>
        <Notice
          icon={<AlertCircle className="h-7 w-7" />}
          title="Link ungültig / invalid link"
          text="Melde dich im Dashboard an, um deine Tour zu prüfen. Sign in to your dashboard to check your tour."
        />
        <div className="mt-6 text-center">
          <Link href="/dashboard" className="inline-block rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white">
            Dashboard
          </Link>
        </div>
      </Shell>
    );
  }

  const dashboardHref = `/dashboard?truck=${row.truck_id}`;
  const done = searchParams.done;

  if (done === "stop") {
    return (
      <Shell>
        <Notice
          icon={<BellOff className="h-7 w-7" />}
          title="Abgemeldet / unsubscribed"
          text={`Du bekommst keine Wochen-Mails mehr für ${row.truck_name}. You won't get weekly e-mails for ${row.truck_name} anymore.`}
        />
      </Shell>
    );
  }

  if (done === "yes" || done === "off") {
    return (
      <Shell>
        <Notice
          icon={done === "yes" ? <CheckCircle2 className="h-7 w-7" /> : <PauseCircle className="h-7 w-7" />}
          title={done === "yes" ? "Danke! Bestätigt. / Thanks, confirmed." : "Alles klar. / Got it."}
          text={
            done === "yes"
              ? "Deine Tour ist für diese Woche bestätigt. Bis nächsten Montag. Your tour is confirmed for this week."
              : "Diese Woche zeigen wir dich nicht in unseren Social-Media-Posts. Passe deine Tour im Dashboard an, wenn du nicht unterwegs bist."
          }
        />
        <div className="mt-6 flex justify-center gap-2">
          <Link href={`/trucks/${row.truck_slug}`} className="rounded-full border border-line px-4 py-2 text-sm font-bold text-neutral-800">
            Profil ansehen
          </Link>
          <Link href={dashboardHref} className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white">
            Dashboard
          </Link>
        </div>
      </Shell>
    );
  }

  if (searchParams.stop === "1") {
    return (
      <Shell>
        <Notice
          icon={<BellOff className="h-7 w-7" />}
          title="Wochen-Mails abmelden?"
          text={`Keine Erinnerungen mehr für ${row.truck_name}. Stop weekly reminders for ${row.truck_name}?`}
        />
        <form action={respondCheckinAction} className="mt-6 text-center">
          <input type="hidden" name="t" value={token} />
          <input type="hidden" name="a" value="stop" />
          <button className="rounded-full bg-neutral-900 px-5 py-2.5 text-sm font-bold text-white">Abmelden / Unsubscribe</button>
        </form>
      </Shell>
    );
  }

  const { data: sched } = await supabase.from("truck_schedules").select("*").eq("truck_id", row.truck_id);
  const week = currentWeekPlan((sched ?? []) as TruckSchedule[]);
  const anyStop = hasAnyStop(week);
  const late = !row.is_current_week || done === "late";

  return (
    <Shell>
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand">
        <CalendarCheck2 className="h-6 w-6" />
      </div>
      <h1 className="mt-4 text-2xl font-bold text-neutral-900">{row.truck_name}</h1>
      <p className="mt-1 text-sm text-neutral-600">Deine Tour diese Woche · your tour this week</p>

      {row.response === "confirmed" && row.is_current_week && (
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4" /> Schon bestätigt / already confirmed
        </div>
      )}
      {late && (
        <div className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-700">
          Dieser Link ist von einer früheren Woche. Hier ist deine aktuelle Tour. This link is from an earlier week.
        </div>
      )}

      <ul className="mt-5 divide-y divide-neutral-100">
        {week.map((d) => (
          <li key={d.dayIndex} className="flex gap-3 py-2.5 text-sm">
            <span className="w-28 flex-shrink-0 text-neutral-500">
              {DAY_DE[d.dayIndex]} {d.dateLabel}
            </span>
            <span className="text-neutral-900">
              {d.stops.length ? (
                d.stops.map((s, i) => (
                  <span key={i} className="block">
                    {s.location} · {s.start}–{s.end}
                  </span>
                ))
              ) : (
                <span className="text-neutral-400">frei / off</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      {!late && anyStop ? (
        <form action={respondCheckinAction} className="mt-6 space-y-2">
          <input type="hidden" name="t" value={token} />
          <button name="a" value="yes" className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white">
            Stimmt so / All correct
          </button>
          <Link href={dashboardHref} className="block w-full rounded-xl border border-line py-3 text-center text-sm font-bold text-neutral-800">
            Ändern / Edit
          </Link>
          <button name="a" value="off" className="w-full py-2 text-xs font-semibold text-neutral-500">
            Diese Woche nicht unterwegs / not out this week
          </button>
        </form>
      ) : (
        <Link href={dashboardHref} className="mt-6 block w-full rounded-xl bg-brand py-3 text-center text-sm font-bold text-white">
          Tour eintragen / Add your tour
        </Link>
      )}
    </Shell>
  );
}
