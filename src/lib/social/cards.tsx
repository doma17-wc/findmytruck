/* eslint-disable @next/next/no-img-element */
/**
 * Instagram cards (1080 x 1350, 4:5) rendered by next/og (Satori).
 * Satori rules: every element with more than one child needs display:flex,
 * only flexbox layout, inline styles only.
 */

export const CARD_W = 1080;
export const CARD_H = 1350;

const C = {
  paper: "#FAF8F4",
  ink: "#191817",
  soft: "#4A4642",
  muted: "#8C867E",
  line: "#E3DDD2",
  brand: "#FF6A00",
  brand50: "#FFF3EB",
  live: "#16A34A",
};

export async function loadFonts() {
  const get = (file: string) =>
    fetch(new URL(`./fonts/${file}`, import.meta.url)).then((r) => r.arrayBuffer());
  const [b800, b700, i400, i700, m700] = await Promise.all([
    get("bricolage-grotesque-latin-800-normal.woff"),
    get("bricolage-grotesque-latin-700-normal.woff"),
    get("inter-latin-400-normal.woff"),
    get("inter-latin-700-normal.woff"),
    get("space-mono-latin-700-normal.woff"),
  ]);
  return [
    { name: "Bricolage", data: b800, weight: 800 as const, style: "normal" as const },
    { name: "Bricolage", data: b700, weight: 700 as const, style: "normal" as const },
    { name: "Inter", data: i400, weight: 400 as const, style: "normal" as const },
    { name: "Inter", data: i700, weight: 700 as const, style: "normal" as const },
    { name: "Mono", data: m700, weight: 700 as const, style: "normal" as const },
  ];
}

function Kicker({ text, color = C.brand }: { text: string; color?: string }) {
  return (
    <div style={{ display: "flex", fontFamily: "Mono", fontSize: 26, letterSpacing: 3, color, textTransform: "uppercase" }}>
      {text}
    </div>
  );
}

function Footer({ text }: { text: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        background: C.brand,
        color: "#fff",
        padding: "30px 64px",
        fontFamily: "Bricolage",
        fontWeight: 800,
        fontSize: 40,
      }}
    >
      <div style={{ display: "flex" }}>findmytruck.ch</div>
      <div style={{ display: "flex", fontFamily: "Inter", fontWeight: 700, fontSize: 28 }}>{text}</div>
    </div>
  );
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/* ---------------------------------------------------------------- today */

export interface TodayRow {
  name: string;
  location: string;
  time: string;
  cuisine: string | null;
}

export function TodayCard({
  city,
  dayLabel,
  rows,
  more,
}: {
  city: string;
  dayLabel: string;
  rows: TodayRow[];
  more: number;
}) {
  return (
    <div style={{ width: CARD_W, height: CARD_H, display: "flex", flexDirection: "column", background: C.paper, color: C.ink }}>
      <div style={{ display: "flex", flexDirection: "column", padding: "64px 64px 24px" }}>
        <Kicker text={`FindMyTruck · ${city}`} />
        <div style={{ display: "flex", fontFamily: "Bricolage", fontWeight: 800, fontSize: 96, lineHeight: 1, marginTop: 18 }}>
          Out today
        </div>
        <div style={{ display: "flex", fontFamily: "Bricolage", fontWeight: 700, fontSize: 48, color: C.brand, marginTop: 12 }}>
          {dayLabel}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "0 64px" }}>
        {rows.map((r, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: `2px solid ${C.line}`,
              padding: "20px 0",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", maxWidth: 680 }}>
              <div style={{ display: "flex", fontFamily: "Bricolage", fontWeight: 800, fontSize: 46, lineHeight: 1.05 }}>
                {clip(r.name, 26)}
              </div>
              <div style={{ display: "flex", fontFamily: "Inter", fontSize: 29, color: C.soft, marginTop: 8 }}>
                {clip(r.location, 40)}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <div style={{ display: "flex", fontFamily: "Mono", fontSize: 32, color: C.ink }}>{r.time}</div>
              {r.cuisine ? (
                <div
                  style={{
                    display: "flex",
                    marginTop: 10,
                    background: C.brand50,
                    color: C.brand,
                    fontFamily: "Inter",
                    fontWeight: 700,
                    fontSize: 24,
                    padding: "6px 14px",
                    borderRadius: 999,
                  }}
                >
                  {clip(r.cuisine, 18)}
                </div>
              ) : null}
            </div>
          </div>
        ))}
        {more > 0 ? (
          <div style={{ display: "flex", borderTop: `2px solid ${C.line}`, padding: "24px 0", fontFamily: "Inter", fontWeight: 700, fontSize: 32, color: C.brand }}>
            {`+ ${more} more on the live map`}
          </div>
        ) : null}
      </div>

      <Footer text="Live map · weekly tours" />
    </div>
  );
}

/* ---------------------------------------------------------------- truck */

export interface TruckCardData {
  name: string;
  photoUrl: string | null;
  tags: string[];
  menu: { name: string; price: number | null }[];
  tour: { days: string; place: string; time: string }[];
  slug: string;
}

export function TruckCard({ d }: { d: TruckCardData }) {
  const photoH = 700;
  return (
    <div style={{ width: CARD_W, height: CARD_H, display: "flex", flexDirection: "column", background: C.paper, color: C.ink }}>
      <div style={{ display: "flex", width: CARD_W, height: photoH, position: "relative", background: C.ink }}>
        {d.photoUrl ? (
          <img src={d.photoUrl} width={CARD_W} height={photoH} style={{ objectFit: "cover", width: CARD_W, height: photoH }} alt="" />
        ) : null}
        <div
          style={{
            position: "absolute",
            left: 48,
            top: 48,
            display: "flex",
            background: C.brand,
            color: "#fff",
            fontFamily: "Mono",
            fontSize: 26,
            letterSpacing: 3,
            padding: "10px 18px",
            borderRadius: 10,
          }}
        >
          TRUCK SPOTLIGHT
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, padding: "40px 64px 0" }}>
        <div style={{ display: "flex", fontFamily: "Bricolage", fontWeight: 800, fontSize: 80, lineHeight: 1 }}>{clip(d.name, 22)}</div>
        {d.tags.length ? (
          <div style={{ display: "flex", marginTop: 18 }}>
            {d.tags.slice(0, 3).map((t, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  marginRight: 12,
                  background: C.brand50,
                  color: C.brand,
                  fontFamily: "Inter",
                  fontWeight: 700,
                  fontSize: 26,
                  padding: "8px 16px",
                  borderRadius: 999,
                }}
              >
                {t}
              </div>
            ))}
          </div>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", marginTop: 26 }}>
          {d.menu.slice(0, 3).map((m, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontFamily: "Inter", fontSize: 30, padding: "8px 0" }}>
              <div style={{ display: "flex", color: C.ink }}>{clip(m.name, 38)}</div>
              <div style={{ display: "flex", fontFamily: "Mono", color: C.soft }}>{m.price != null ? `CHF ${m.price}` : ""}</div>
            </div>
          ))}
        </div>

        {d.tour.length ? (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 18, borderTop: `2px solid ${C.line}`, paddingTop: 18 }}>
            {d.tour.slice(0, 2).map((t, i) => (
              <div key={i} style={{ display: "flex", fontFamily: "Inter", fontSize: 27, color: C.soft, padding: "4px 0" }}>
                <div style={{ display: "flex", fontWeight: 700, color: C.ink, marginRight: 14 }}>{t.days}</div>
                {clip(`${t.place} · ${t.time}`, 46)}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <Footer text="Menu, tour & live status" />
    </div>
  );
}
