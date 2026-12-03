import "server-only";
import { Resend } from "resend";

/**
 * Central email helper. All mail goes out through Resend from the verified
 * findmytruck.ch domain. The API key lives only in server env — never import
 * this module from a Client Component.
 */

export const EMAIL_FROM = "FindMyTruck <info@findmytruck.ch>";
export const NOTIFY_TO = "info@findmytruck.ch";

let client: Resend | null = null;

function getClient(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!client) client = new Resend(key);
  return client;
}

interface SendArgs {
  to?: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

/**
 * Send an email. Never throws — on missing key or a Resend error it logs and
 * returns { ok: false } so callers can stay non-blocking.
 */
export async function sendEmail(args: SendArgs): Promise<{ ok: boolean }> {
  const resend = getClient();
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY not set — skipped "${args.subject}"`);
    return { ok: false };
  }

  try {
    const { error } = await resend.emails.send({
      from: EMAIL_FROM,
      to: args.to ?? NOTIFY_TO,
      subject: args.subject,
      html: args.html,
      text: args.text,
      replyTo: args.replyTo,
    });
    if (error) {
      console.error("[email] Resend returned an error:", error);
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    console.error("[email] send threw:", err);
    return { ok: false };
  }
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(label: string, value: string): string {
  return `<tr>
    <td style="padding:6px 12px 6px 0;color:#8C867E;font-size:13px;vertical-align:top;white-space:nowrap;">${esc(
      label
    )}</td>
    <td style="padding:6px 0;color:#191817;font-size:14px;">${value}</td>
  </tr>`;
}

/** ---------- Feature 1: truck joined (new registration OR claim) ---------- */

interface TruckJoinedInput {
  kind: "registration" | "claim";
  truckName: string;
  slug: string | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  phone?: string | null;
}

export async function notifyTruckJoined(input: TruckJoinedInput): Promise<void> {
  const isClaim = input.kind === "claim";
  const subject = isClaim
    ? `New claim: ${input.truckName}`
    : `🚚 New truck: ${input.truckName}`;

  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://findmytruck.ch";
  const profileUrl = input.slug ? `${site}/trucks/${input.slug}` : null;
  const now = new Date().toISOString();

  const rows = [
    row("Truck", esc(input.truckName)),
    row("Type", isClaim ? "Claim of an existing profile" : "Brand-new registration"),
    row("Owner", input.ownerName ? esc(input.ownerName) : "—"),
    row(
      "Email",
      input.ownerEmail
        ? `<a href="mailto:${esc(input.ownerEmail)}" style="color:#FF6A00;">${esc(
            input.ownerEmail
          )}</a>`
        : "—"
    ),
    row("Phone", input.phone ? esc(input.phone) : "—"),
    row("Slug", input.slug ? esc(input.slug) : "—"),
    row(
      "Profile",
      profileUrl
        ? `<a href="${esc(profileUrl)}" style="color:#FF6A00;">${esc(profileUrl)}</a>`
        : "—"
    ),
    row("Timestamp", esc(now)),
  ].join("");

  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;">
    <h2 style="font-size:18px;color:#191817;margin:0 0 4px;">${
      isClaim ? "Profile claim submitted" : "New truck registered"
    }</h2>
    <p style="font-size:13px;color:#8C867E;margin:0 0 16px;">FindMyTruck notification</p>
    <table style="border-collapse:collapse;width:100%;">${rows}</table>
  </div>`;

  const text = [
    isClaim ? "Profile claim submitted" : "New truck registered",
    `Truck: ${input.truckName}`,
    `Type: ${isClaim ? "Claim of an existing profile" : "Brand-new registration"}`,
    `Owner: ${input.ownerName ?? "—"}`,
    `Email: ${input.ownerEmail ?? "—"}`,
    `Phone: ${input.phone ?? "—"}`,
    `Slug: ${input.slug ?? "—"}`,
    `Profile: ${profileUrl ?? "—"}`,
    `Timestamp: ${now}`,
  ].join("\n");

  await sendEmail({ subject, html, text });
}

/** ---------- Feature 2: contact form ---------- */

interface ContactInput {
  name?: string | null;
  email: string;
  type?: string | null;
  message: string;
}

export async function sendContactMessage(input: ContactInput): Promise<{ ok: boolean }> {
  const label = input.name?.trim() || input.email;
  const now = new Date().toISOString();

  const rows = [
    row("Name", input.name?.trim() ? esc(input.name.trim()) : "—"),
    row(
      "Email",
      `<a href="mailto:${esc(input.email)}" style="color:#FF6A00;">${esc(input.email)}</a>`
    ),
    row("Type", input.type?.trim() ? esc(input.type.trim()) : "—"),
    row("Timestamp", esc(now)),
  ].join("");

  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;">
    <h2 style="font-size:18px;color:#191817;margin:0 0 4px;">Contact form message</h2>
    <p style="font-size:13px;color:#8C867E;margin:0 0 16px;">Reply directly to this email to reach ${esc(
      label
    )}.</p>
    <table style="border-collapse:collapse;width:100%;">${rows}</table>
    <div style="margin-top:16px;padding:12px 14px;background:#FAF8F4;border:1px solid #E3DDD2;border-radius:8px;">
      <div style="font-size:12px;color:#8C867E;margin-bottom:6px;">Message</div>
      <div style="font-size:14px;color:#191817;white-space:pre-wrap;">${esc(input.message.trim())}</div>
    </div>
  </div>`;

  const text = [
    "Contact form message",
    `Name: ${input.name?.trim() || "—"}`,
    `Email: ${input.email}`,
    `Type: ${input.type?.trim() || "—"}`,
    `Timestamp: ${now}`,
    "",
    "Message:",
    input.message.trim(),
  ].join("\n");

  return sendEmail({
    subject: `📩 Contact form: ${label}`,
    html,
    text,
    replyTo: input.email,
  });
}

/** ---------- Feature 3: truck invited to collaborate on an event ---------- */

interface EventInvitationInput {
  to: string;
  invitedTruckName: string;
  hostTruckName: string;
  eventName: string;
  eventDate: string; // human-readable range
  eventLocation: string;
}

export async function notifyEventInvitation(input: EventInvitationInput): Promise<void> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://findmytruck.ch";
  const dashboardUrl = `${site}/dashboard`;

  const rows = [
    row("Event", esc(input.eventName)),
    row("Invited by", esc(input.hostTruckName)),
    row("When", esc(input.eventDate)),
    row("Where", esc(input.eventLocation)),
  ].join("");

  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;">
    <h2 style="font-size:18px;color:#191817;margin:0 0 4px;">You're invited to an event 🎉</h2>
    <p style="font-size:14px;color:#4A4642;margin:0 0 16px;">
      <strong>${esc(input.hostTruckName)}</strong> invited <strong>${esc(
        input.invitedTruckName
      )}</strong> to join their event on FindMyTruck.
    </p>
    <table style="border-collapse:collapse;width:100%;">${rows}</table>
    <p style="margin:20px 0 0;">
      <a href="${esc(dashboardUrl)}" style="display:inline-block;background:#FF6A00;color:#fff;
        font-size:14px;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:10px;">
        Review the invitation
      </a>
    </p>
    <p style="font-size:12px;color:#8C867E;margin:12px 0 0;">
      Open your dashboard → Events → Invitations to accept or decline.
    </p>
  </div>`;

  const text = [
    "You're invited to an event on FindMyTruck",
    `${input.hostTruckName} invited ${input.invitedTruckName} to join their event.`,
    "",
    `Event: ${input.eventName}`,
    `When: ${input.eventDate}`,
    `Where: ${input.eventLocation}`,
    "",
    `Accept or decline from your dashboard: ${dashboardUrl}`,
  ].join("\n");

  await sendEmail({
    to: input.to,
    subject: `🎉 ${input.hostTruckName} invited you to "${input.eventName}"`,
    html,
    text,
  });
}

/** ---------- Feature 4: a followed truck just went live (boost) ---------- */

interface FollowerTruckLiveInput {
  to: string;
  truckName: string;
  location: string | null;
  truckUrl: string;
  unsubscribeUrl: string;
}

export async function notifyFollowerTruckLive(input: FollowerTruckLiveInput): Promise<void> {
  const near = input.location ? ` near ${input.location}` : "";
  const subject = `🚚 ${input.truckName} is live now${near}`;

  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;">
    <h2 style="font-size:18px;color:#191817;margin:0 0 4px;">${esc(input.truckName)} is serving now</h2>
    <p style="font-size:14px;color:#4A4642;margin:0 0 16px;">
      A truck you follow on FindMyTruck just went live${esc(near)}. Catch them while they're parked.
    </p>
    <p style="margin:0 0 20px;">
      <a href="${esc(input.truckUrl)}" style="display:inline-block;background:#FF6A00;color:#fff;
        font-size:14px;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:10px;">
        See where they are
      </a>
    </p>
    <p style="font-size:12px;color:#8C867E;margin:0;">
      You're getting this because you follow ${esc(input.truckName)}.
      <a href="${esc(input.unsubscribeUrl)}" style="color:#8C867E;">Turn these e-mails off</a>.
    </p>
  </div>`;

  const text = [
    `${input.truckName} is live now${near}.`,
    "",
    `See where they are: ${input.truckUrl}`,
    "",
    `Turn these e-mails off: ${input.unsubscribeUrl}`,
  ].join("\n");

  await sendEmail({ to: input.to, subject, html, text });
}

/** ---------- Shared layout for owner / customer facing mails ---------- */

const SITE_URL = () => process.env.NEXT_PUBLIC_SITE_URL ?? "https://findmytruck.ch";

function button(href: string, label: string, primary = true): string {
  return `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;background:${
    primary ? "#FF6A00" : "#ffffff"
  };color:${primary ? "#ffffff" : "#191817"};border:1px solid ${
    primary ? "#FF6A00" : "#E3DDD2"
  };font-size:14px;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px;">${esc(
    label
  )}</a>`;
}

function layout(inner: string, footer: string): string {
  return `<div style="background:#FAF8F4;padding:24px 12px;">
  <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #E3DDD2;border-radius:16px;padding:24px;">
    <p style="margin:0 0 18px;font-size:15px;font-weight:800;color:#FF6A00;">FindMyTruck</p>
    ${inner}
  </div>
  <p style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#8C867E;text-align:center;">${footer}</p>
</div>`;
}

/** ---------- Feature 5: weekly schedule check-in for truck owners ---------- */

export interface CheckinTruckBlock {
  truckName: string;
  token: string;
  /** e.g. ["Mo 11:00–14:00 · Hardbrücke", …]; empty = no tour saved */
  lines: string[];
}

export function weeklyCheckinEmail(input: {
  trucks: CheckinTruckBlock[];
  weekLabel: string;
  unsubscribeUrl: string;
  reminder: boolean;
  showCateringTip: boolean;
}): { subject: string; html: string; text: string } {
  const site = SITE_URL();
  const many = input.trucks.length > 1;
  const subject = input.reminder
    ? `Kurze Erinnerung: Stimmen eure Zeiten diese Woche?`
    : many
    ? `Eure Woche auf FindMyTruck (${input.weekLabel}): kurz bestätigen?`
    : `${input.trucks[0].truckName}: Stimmt eure Woche (${input.weekLabel})?`;

  const blocks = input.trucks
    .map((t) => {
      const base = `${site}/checkin/${t.token}`;
      const tour =
        t.lines.length > 0
          ? `<ul style="margin:8px 0 12px;padding-left:18px;color:#191817;font-size:14px;line-height:1.6;">${t.lines
              .map((l) => `<li>${esc(l)}</li>`)
              .join("")}</ul>`
          : `<p style="margin:8px 0 12px;font-size:14px;color:#8C867E;">Noch keine Tour gespeichert. / No tour saved yet.</p>`;
      return `<div style="border-top:1px solid #E3DDD2;padding-top:14px;margin-top:14px;">
        <p style="margin:0;font-size:16px;font-weight:800;color:#191817;">${esc(t.truckName)}</p>
        ${tour}
        ${button(`${base}?a=confirm`, "✓ Stimmt so")}
        ${button(`${base}?a=pause`, "Diese Woche Pause", false)}
        ${button(`${site}/dashboard`, "Ändern", false)}
      </div>`;
    })
    .join("");

  const intro = input.reminder
    ? `<p style="margin:0 0 6px;font-size:15px;color:#191817;">Hallo! Kurze Erinnerung: Bitte bestätigt eure Zeiten für diese Woche. Ein Klick genügt, kein Login nötig.</p>
       <p style="margin:0;font-size:13px;color:#8C867E;">Quick reminder: please confirm this week's times. One click, no login.</p>`
    : `<p style="margin:0 0 6px;font-size:15px;color:#191817;">Hallo! Damit eure Gäste euch diese Woche finden: Stimmen eure Zeiten? Ein Klick genügt, kein Login nötig.</p>
       <p style="margin:0;font-size:13px;color:#8C867E;">So customers find you this week: are your times right? One click, no login.</p>`;

  const cateringTip = input.showCateringTip
    ? `<div style="margin-top:18px;padding:12px 14px;background:#FFF4EC;border-radius:10px;font-size:13px;color:#4A4642;line-height:1.5;">
        <strong>Neu: Catering-Anfragen.</strong> Firmen und Private fragen auf FindMyTruck nach Foodtrucks für Anlässe. Aktiviert Catering in eurem Dashboard, dann leiten wir passende Anfragen direkt an euch weiter. Kostenlos, ohne Kommission.
       </div>`
    : "";

  const html = layout(
    `${intro}${blocks}${cateringTip}
     <p style="margin:18px 0 0;font-size:13px;color:#8C867E;">Wenn ihr 3 Wochen nicht bestätigt, zeigen wir bei eurem Profil den Hinweis „Zeiten nicht bestätigt“.</p>`,
    `Ihr bekommt diese Mail, weil ihr ein Profil auf findmytruck.ch habt. <a href="${esc(
      input.unsubscribeUrl
    )}" style="color:#8C867E;">Wöchentliche Mail abbestellen / Unsubscribe</a>`
  );

  const text = [
    input.reminder
      ? "Kurze Erinnerung: Bitte bestätigt eure Zeiten für diese Woche."
      : "Stimmen eure Zeiten diese Woche? Ein Klick genügt.",
    "",
    ...input.trucks.flatMap((t) => [
      t.truckName,
      ...(t.lines.length ? t.lines.map((l) => `  ${l}`) : ["  (noch keine Tour gespeichert)"]),
      `  Stimmt so: ${site}/checkin/${t.token}?a=confirm`,
      `  Diese Woche Pause: ${site}/checkin/${t.token}?a=pause`,
      `  Ändern: ${site}/dashboard`,
      "",
    ]),
    `Abbestellen: ${input.unsubscribeUrl}`,
  ].join("\n");

  return { subject, html, text };
}

/** ---------- Feature 6: catering requests ---------- */

export interface CateringRequestMail {
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
  eventDate?: string | null;
  guests?: number | null;
  location: string;
  message?: string | null;
}

function cateringRows(r: CateringRequestMail): string {
  return [
    row("Name", esc(r.name)),
    row("Firma", r.company ? esc(r.company) : "—"),
    row("E-Mail", `<a href="mailto:${esc(r.email)}" style="color:#FF6A00;">${esc(r.email)}</a>`),
    row("Telefon", r.phone ? esc(r.phone) : "—"),
    row("Datum", r.eventDate ? esc(r.eventDate) : "—"),
    row("Gäste", r.guests ? esc(String(r.guests)) : "—"),
    row("Ort", esc(r.location)),
  ].join("");
}

function cateringText(r: CateringRequestMail): string {
  return [
    `Name: ${r.name}`,
    `Firma: ${r.company || "—"}`,
    `E-Mail: ${r.email}`,
    `Telefon: ${r.phone || "—"}`,
    `Datum: ${r.eventDate || "—"}`,
    `Gäste: ${r.guests ?? "—"}`,
    `Ort: ${r.location}`,
    "",
    r.message?.trim() || "",
  ].join("\n");
}

/** Lead forwarded to one truck. Reply goes straight to the customer. */
export async function sendCateringLeadToTruck(
  to: string,
  truckName: string,
  r: CateringRequestMail
): Promise<{ ok: boolean }> {
  const html = layout(
    `<h2 style="font-size:18px;color:#191817;margin:0 0 6px;">Neue Catering-Anfrage für ${esc(truckName)}</h2>
     <p style="font-size:14px;color:#4A4642;margin:0 0 14px;">Antwortet einfach auf diese Mail, sie geht direkt an ${esc(
       r.name
     )}. FindMyTruck verlangt keine Kommission.</p>
     <table style="border-collapse:collapse;width:100%;">${cateringRows(r)}</table>
     ${
       r.message?.trim()
         ? `<div style="margin-top:14px;padding:12px 14px;background:#FAF8F4;border:1px solid #E3DDD2;border-radius:8px;font-size:14px;color:#191817;white-space:pre-wrap;">${esc(
             r.message.trim()
           )}</div>`
         : ""
     }`,
    `Ihr bekommt diese Anfrage, weil ihr auf findmytruck.ch Catering anbietet. Catering ausschalten: Dashboard → Catering.`
  );
  return sendEmail({
    to,
    subject: `🍽️ Catering-Anfrage: ${r.guests ? `${r.guests} Gäste, ` : ""}${r.location}${
      r.eventDate ? `, ${r.eventDate}` : ""
    }`,
    html,
    text: `Neue Catering-Anfrage für ${truckName}\nAntwortet einfach auf diese Mail.\n\n${cateringText(r)}`,
    replyTo: r.email,
  });
}

/** Copy for the platform inbox, with where it went. */
export async function sendCateringRequestToAdmin(
  r: CateringRequestMail,
  forwardedTo: string[]
): Promise<void> {
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;">
    <h2 style="font-size:18px;color:#191817;margin:0 0 4px;">Catering request</h2>
    <p style="font-size:13px;color:#8C867E;margin:0 0 16px;">Forwarded to: ${
      forwardedTo.length ? esc(forwardedTo.join(", ")) : "<strong>nobody, no matching truck. Reply yourself.</strong>"
    }</p>
    <table style="border-collapse:collapse;width:100%;">${cateringRows(r)}</table>
    <div style="margin-top:16px;padding:12px 14px;background:#FAF8F4;border:1px solid #E3DDD2;border-radius:8px;font-size:14px;color:#191817;white-space:pre-wrap;">${esc(
      r.message?.trim() || "—"
    )}</div>
  </div>`;
  await sendEmail({
    subject: `🍽️ Catering request: ${r.name}${forwardedTo.length ? "" : " (not forwarded)"}`,
    html,
    text: `Forwarded to: ${forwardedTo.join(", ") || "nobody"}\n\n${cateringText(r)}`,
    replyTo: r.email,
  });
}

/** Receipt for the person who asked. */
export async function sendCateringReceipt(r: CateringRequestMail, truckCount: number): Promise<void> {
  const html = layout(
    `<h2 style="font-size:18px;color:#191817;margin:0 0 6px;">Danke, ${esc(r.name)}!</h2>
     <p style="font-size:14px;color:#4A4642;margin:0 0 14px;line-height:1.5;">${
       truckCount > 0
         ? `Wir haben deine Anfrage an ${truckCount === 1 ? "den Foodtruck" : `${truckCount} passende Foodtrucks`} weitergeleitet. Die Antwort kommt direkt von ${
             truckCount === 1 ? "ihm" : "ihnen"
           }, meist innerhalb von 1–2 Tagen.`
         : `Wir suchen passende Foodtrucks für deinen Anlass und melden uns innerhalb von 2 Arbeitstagen.`
     }</p>
     <table style="border-collapse:collapse;width:100%;">${cateringRows(r)}</table>`,
    `Du bekommst diese Bestätigung, weil du auf findmytruck.ch eine Catering-Anfrage gesendet hast.`
  );
  await sendEmail({
    to: r.email,
    subject: "Deine Catering-Anfrage bei FindMyTruck",
    html,
    text: `Danke, ${r.name}! Deine Anfrage ist angekommen.\n\n${cateringText(r)}`,
  });
}

/** ---------- Feature 7: weekly platform report for the operator ---------- */

export async function sendWeeklyReport(lines: [string, string][], notes: string[]): Promise<void> {
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;">
    <h2 style="font-size:18px;color:#191817;margin:0 0 4px;">FindMyTruck · weekly report</h2>
    <p style="font-size:13px;color:#8C867E;margin:0 0 16px;">Last 7 days</p>
    <table style="border-collapse:collapse;width:100%;">${lines.map(([k, v]) => row(k, esc(v))).join("")}</table>
    ${
      notes.length
        ? `<ul style="margin:16px 0 0;padding-left:18px;font-size:14px;color:#191817;line-height:1.6;">${notes
            .map((n) => `<li>${esc(n)}</li>`)
            .join("")}</ul>`
        : ""
    }
  </div>`;
  await sendEmail({
    subject: "📊 FindMyTruck weekly report",
    html,
    text: [...lines.map(([k, v]) => `${k}: ${v}`), "", ...notes].join("\n"),
  });
}
