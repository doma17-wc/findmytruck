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

/** ---------- Feature 5: weekly owner check-in ("is your tour right?") ---------- */

interface OwnerCheckinInput {
  to: string;
  kind: "weekly" | "nudge";
  truckName: string;
  confirmUrl: string;
  dashboardUrl: string;
  profileUrl: string;
  unsubscribeUrl: string;
  /** Rows of this week: "Montag 21.10." → "Helvetiaplatz · 11:30–14:00" */
  week: { dayDe: string; dayEn: string; date: string; stops: string[] }[];
}

export async function notifyOwnerCheckin(input: OwnerCheckinInput): Promise<{ ok: boolean }> {
  const nudge = input.kind === "nudge";
  const anyStop = input.week.some((d) => d.stops.length > 0);

  const subject = nudge
    ? `${input.truckName}: kurz bestätigen? / quick confirm?`
    : `${input.truckName}: deine Tour diese Woche / your tour this week`;

  const dayRows = input.week
    .map((d) => {
      const stops = d.stops.length
        ? d.stops.map((s) => esc(s)).join("<br>")
        : `<span style="color:#B5AEA4;">frei / off</span>`;
      return `<tr>
        <td style="padding:7px 12px 7px 0;color:#8C867E;font-size:13px;vertical-align:top;white-space:nowrap;">${esc(
          d.dayDe
        )} ${esc(d.date)}</td>
        <td style="padding:7px 0;color:#191817;font-size:14px;">${stops}</td>
      </tr>`;
    })
    .join("");

  const introDe = nudge
    ? "Kurze Erinnerung: Stimmt deine Tour für diese Woche? Ein Klick genügt."
    : anyStop
      ? "Das zeigen wir diese Woche auf FindMyTruck. Stimmt alles? Ein Klick genügt."
      : "Für diese Woche ist bei dir noch keine Tour eingetragen. Trag sie ein, damit dich Gäste finden.";
  const introEn = nudge
    ? "Quick reminder: is your tour for this week right? One click is enough."
    : anyStop
      ? "This is what FindMyTruck shows this week. All correct? One click is enough."
      : "There is no tour for this week yet. Add it so guests can find you.";

  const button = (href: string, label: string, primary: boolean) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;background:${
      primary ? "#FF6A00" : "#FFFFFF"
    };color:${primary ? "#FFFFFF" : "#191817"};border:1px solid ${
      primary ? "#FF6A00" : "#E3DDD2"
    };font-size:14px;font-weight:700;text-decoration:none;padding:11px 18px;border-radius:10px;">${esc(
      label
    )}</a>`;

  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:540px;color:#191817;">
    <p style="font-size:13px;color:#8C867E;margin:0 0 6px;">FindMyTruck</p>
    <h2 style="font-size:20px;margin:0 0 10px;">${esc(input.truckName)}</h2>
    <p style="font-size:14px;color:#4A4642;margin:0 0 4px;">${esc(introDe)}</p>
    <p style="font-size:13px;color:#8C867E;margin:0 0 16px;">${esc(introEn)}</p>
    <table style="border-collapse:collapse;width:100%;margin:0 0 18px;">${dayRows}</table>
    <div>
      ${
        anyStop
          ? button(input.confirmUrl, "Stimmt so / All correct", true) +
            button(input.dashboardUrl, "Ändern / Edit", false)
          : button(input.dashboardUrl, "Tour eintragen / Add tour", true)
      }
    </div>
    <p style="font-size:13px;color:#4A4642;margin:14px 0 0;">
      Dein Profil / your profile: <a href="${esc(input.profileUrl)}" style="color:#FF6A00;">${esc(
        input.profileUrl.replace(/^https?:\/\//, "")
      )}</a><br>
      Gratis QR-Code für deinen Truck im Dashboard. / Free QR code for your truck in the dashboard.
    </p>
    <p style="font-size:12px;color:#8C867E;margin:22px 0 0;">
      Du bekommst diese Mail, weil ${esc(input.truckName)} auf FindMyTruck registriert ist. Max. 2 Mails pro Woche.
      <a href="${esc(input.unsubscribeUrl)}" style="color:#8C867E;">Abmelden / unsubscribe</a>.
    </p>
  </div>`;

  const text = [
    `FindMyTruck · ${input.truckName}`,
    "",
    introDe,
    introEn,
    "",
    ...input.week.map((d) => `${d.dayDe} ${d.date}: ${d.stops.length ? d.stops.join(" | ") : "frei / off"}`),
    "",
    anyStop ? `Stimmt so / All correct: ${input.confirmUrl}` : "",
    `Ändern / Edit: ${input.dashboardUrl}`,
    `Profil: ${input.profileUrl}`,
    "",
    `Abmelden / unsubscribe: ${input.unsubscribeUrl}`,
  ]
    .filter((l) => l !== null)
    .join("\n");

  return sendEmail({
    to: input.to,
    subject,
    html,
    text,
    replyTo: NOTIFY_TO,
  });
}

/** ---------- Feature 6: one personal invite to an unclaimed truck ---------- */

export async function sendClaimInvite(input: {
  to: string;
  truckName: string;
  profileUrl: string;
  claimUrl: string;
}): Promise<{ ok: boolean }> {
  const n = esc(input.truckName);
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:540px;color:#191817;font-size:14px;line-height:1.55;">
    <p>Grüezi ${n}-Team</p>
    <p>Wir sind FindMyTruck, eine kostenlose Plattform, auf der Gäste in Zürich und Umgebung sehen, welcher Food Truck wann wo steht.</p>
    <p>Euer Truck ist bereits mit einem einfachen Profil auf der Karte: <a href="${esc(input.profileUrl)}" style="color:#FF6A00;">${esc(
      input.profileUrl.replace(/^https?:\/\//, "")
    )}</a></p>
    <p>Wenn ihr das Profil übernehmt, könnt ihr selbst Tourplan, Menü, Preise und Fotos pflegen, ihr bekommt einen gratis QR-Code für den Truck und erscheint in unseren Instagram-Posts. Keine Kosten, keine Kommission.</p>
    <p style="margin:20px 0;">
      <a href="${esc(input.claimUrl)}" style="display:inline-block;background:#FF6A00;color:#fff;font-weight:700;text-decoration:none;padding:11px 18px;border-radius:10px;">Profil übernehmen</a>
    </p>
    <p style="color:#4A4642;font-size:13px;">English: your truck already has a basic profile on FindMyTruck, a free map of food trucks in Switzerland. Claim it to manage your tour, menu and photos yourself, get a free QR code and be featured on our Instagram. No fees, no commission.</p>
    <p>Liebe Grüsse<br>FindMyTruck</p>
    <p style="font-size:12px;color:#8C867E;margin-top:22px;">Das ist eine einmalige Nachricht. Wenn ihr nicht auf FindMyTruck sein wollt, antwortet einfach mit "entfernen" und wir löschen das Profil.</p>
  </div>`;
  const text = [
    `Grüezi ${input.truckName}-Team`,
    "",
    "Wir sind FindMyTruck, eine kostenlose Plattform, auf der Gäste sehen, welcher Food Truck wann wo steht.",
    `Euer Truck hat bereits ein Profil: ${input.profileUrl}`,
    "Übernehmt es, um Tourplan, Menü und Fotos selbst zu pflegen. Gratis QR-Code, Instagram-Posts, keine Kosten, keine Kommission.",
    `Profil übernehmen: ${input.claimUrl}`,
    "",
    "Einmalige Nachricht. Antwortet mit \"entfernen\" und wir löschen das Profil.",
  ].join("\n");
  return sendEmail({ to: input.to, subject: `${input.truckName} auf FindMyTruck`, html, text, replyTo: NOTIFY_TO });
}
