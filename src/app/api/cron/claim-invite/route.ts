import { NextResponse, type NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { sendClaimInvite } from "@/lib/email";

/**
 * Sends ONE queued claim invite. Called only by the database function
 * fmt_send_claim_invite (pg_net), which inserts the invite row first. The
 * secret is checked in the database; each invite can be taken exactly once.
 */
export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://findmytruck.ch";

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret") ?? "";
  let inviteId = "";
  try {
    inviteId = String((await req.json())?.inviteId ?? "");
  } catch {
    /* empty */
  }
  if (!inviteId) return NextResponse.json({ ok: false, error: "missing inviteId" }, { status: 400 });

  const { data, error } = await supabase.rpc("claim_invite_take", { p_secret: secret, p_invite_id: inviteId });
  if (error) {
    const forbidden = /forbidden/i.test(error.message);
    return NextResponse.json({ ok: false, error: forbidden ? "forbidden" : error.message }, { status: forbidden ? 401 : 500 });
  }
  const row = ((data ?? []) as { email: string; truck_name: string; truck_slug: string }[])[0];
  if (!row) return NextResponse.json({ ok: false, error: "already sent or claimed" }, { status: 409 });

  const res = await sendClaimInvite({
    to: row.email,
    truckName: row.truck_name,
    profileUrl: `${SITE_URL}/trucks/${row.truck_slug}`,
    claimUrl: `${SITE_URL}/claim/${row.truck_slug}`,
  });
  return NextResponse.json({ ok: res.ok });
}
