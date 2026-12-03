"use server";

import { headers } from "next/headers";
import { getServiceSupabase } from "@/lib/supabase/admin";
import {
  sendCateringLeadToTruck,
  sendCateringReceipt,
  sendCateringRequestToAdmin,
  type CateringRequestMail,
} from "@/lib/email";

export interface CateringFormState {
  ok?: boolean;
  forwarded?: number;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WINDOW_MS = 60 * 60 * 1000;
const hits = new Map<string, number[]>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > 3;
}

const clip = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);

/**
 * Catering request: saved, sent to the chosen truck (or to every truck that
 * offers catering), copied to info@findmytruck.ch, and confirmed to the sender.
 * Free for trucks and customers, no commission.
 */
export async function submitCateringRequest(
  _prev: CateringFormState,
  formData: FormData
): Promise<CateringFormState> {
  if (clip(formData.get("website"), 200) !== "") return { ok: true, forwarded: 0 }; // honeypot

  const req: CateringRequestMail = {
    name: clip(formData.get("name"), 120),
    email: clip(formData.get("email"), 200),
    phone: clip(formData.get("phone"), 40) || null,
    company: clip(formData.get("company_name"), 120) || null,
    eventDate: clip(formData.get("event_date"), 10) || null,
    guests: Number(formData.get("guests")) || null,
    location: clip(formData.get("location"), 160),
    message: clip(formData.get("message"), 3000) || null,
  };
  const truckSlug = clip(formData.get("truck"), 120) || null;

  if (!req.name) return { error: "Bitte gib deinen Namen an." };
  if (!EMAIL_RE.test(req.email)) return { error: "Bitte gib eine gültige E-Mail-Adresse an." };
  if (!req.location) return { error: "Wo findet der Anlass statt?" };
  if (req.eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(req.eventDate)) req.eventDate = null;
  if (req.eventDate && req.eventDate < new Date().toISOString().slice(0, 10)) {
    return { error: "Das Datum liegt in der Vergangenheit." };
  }
  if (req.guests != null && (req.guests < 1 || req.guests > 20000)) req.guests = null;

  const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(`${ip}|${req.email.toLowerCase()}`)) {
    return { error: "Zu viele Anfragen. Bitte versuche es später nochmals." };
  }

  const db = getServiceSupabase();
  if (!db) return { error: "Anfragen sind gerade nicht möglich. Schreib uns an info@findmytruck.ch." };

  const { count } = await db
    .from("catering_requests")
    .select("id", { count: "exact", head: true })
    .ilike("email", req.email)
    .gte("created_at", new Date(Date.now() - 86400000).toISOString());
  if ((count ?? 0) >= 5) return { error: "Du hast heute schon mehrere Anfragen gesendet. Wir melden uns." };

  // Who gets it: the chosen truck, or every active truck that offers catering.
  let query = db
    .from("trucks")
    .select("id, name, slug, catering_contact_email, owner_email, is_active, paused, catering_available")
    .eq("is_active", true)
    .eq("paused", false);
  query = truckSlug ? query.eq("slug", truckSlug) : query.eq("catering_available", true);
  const { data: trucks } = await query;

  const targets = (trucks ?? []).filter((t) => (truckSlug ? true : t.catering_available));
  const ownerEmails = new Map<string, string>();
  if (targets.length) {
    const { data: links } = await db
      .from("truck_owners")
      .select("truck_id, user_id")
      .in("truck_id", targets.map((t) => t.id));
    for (const l of links ?? []) {
      if (ownerEmails.has(l.truck_id)) continue;
      const { data } = await db.auth.admin.getUserById(l.user_id);
      if (data.user?.email) ownerEmails.set(l.truck_id, data.user.email);
    }
  }

  const { data: saved, error } = await db
    .from("catering_requests")
    .insert({
      name: req.name,
      email: req.email,
      phone: req.phone,
      company: req.company,
      event_date: req.eventDate,
      guests: req.guests,
      location: req.location,
      message: req.message,
      truck_id: truckSlug && targets[0] ? targets[0].id : null,
    })
    .select("id")
    .single();
  if (error || !saved) return { error: "Das hat nicht geklappt. Bitte versuche es nochmals." };

  const forwardedTo: string[] = [];
  for (const t of targets.slice(0, 15)) {
    const to = t.catering_contact_email?.trim() || ownerEmails.get(t.id) || t.owner_email?.trim();
    if (!to || !EMAIL_RE.test(to)) continue;
    const { ok } = await sendCateringLeadToTruck(to, t.name, req);
    if (ok) forwardedTo.push(t.name);
    await new Promise((r) => setTimeout(r, 550));
  }

  await db
    .from("catering_requests")
    .update({ forwarded_to: forwardedTo.length, status: forwardedTo.length ? "forwarded" : "new" })
    .eq("id", saved.id);

  await sendCateringRequestToAdmin(req, forwardedTo);
  await sendCateringReceipt(req, forwardedTo.length);
  return { ok: true, forwarded: forwardedTo.length };
}
