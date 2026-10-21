"use server";

import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase";

/** Buttons on /confirm post here. Plain form posts, so they work without JS and
 *  mail scanners that pre-open links can never confirm anything by accident. */
export async function respondCheckinAction(formData: FormData) {
  const token = String(formData.get("t") ?? "").trim();
  const action = String(formData.get("a") ?? "");
  if (!token) redirect("/");

  if (action === "stop") {
    await supabase.rpc("checkin_unsubscribe", { p_token: token });
    redirect(`/confirm?t=${encodeURIComponent(token)}&done=stop`);
  }

  const response = action === "off" ? "off_this_week" : "confirmed";
  const { data } = await supabase.rpc("checkin_respond", { p_token: token, p_response: response });
  redirect(`/confirm?t=${encodeURIComponent(token)}&done=${data === true ? action : "late"}`);
}
