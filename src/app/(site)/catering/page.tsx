import type { Metadata } from "next";
import { ConciergeBell } from "lucide-react";
import { getCateringTrucks, getTruckBySlug } from "@/lib/data";
import { OG_LOCALE_DEFAULTS } from "@/lib/seo";
import CateringGrid from "@/components/catering/CateringGrid";
import CateringRequestForm from "@/components/catering/CateringRequestForm";

export const dynamic = "force-dynamic";

const TITLE = "Foodtruck Catering Schweiz – Foodtruck mieten";
const DESCRIPTION =
  "Foodtruck mieten für Firmenanlass, Hochzeit oder private Feier: Foodtrucks aus der ganzen Schweiz für dein Catering, direkter Kontakt ohne Buchungsgebühr oder Mittelsmann.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "https://findmytruck.ch/catering" },
  openGraph: {
    ...OG_LOCALE_DEFAULTS,
    title: TITLE,
    description: DESCRIPTION,
    url: "https://findmytruck.ch/catering",
    type: "website",
  },
};

export default async function CateringPage({ searchParams }: { searchParams: { truck?: string } }) {
  const [trucks, chosen] = await Promise.all([
    getCateringTrucks(),
    searchParams.truck ? getTruckBySlug(searchParams.truck) : Promise.resolve(null),
  ]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Foodtruck Catering Schweiz",
    inLanguage: "de-CH",
    itemListElement: trucks.map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: `https://findmytruck.ch/trucks/${t.slug}`,
      name: t.name,
    })),
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand text-white">
          <ConciergeBell className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-neutral-900 sm:text-3xl">
            Catering
          </h1>
          <p className="text-[15px] text-neutral-600">
            Foodtrucks für private &amp; geschäftliche Anlässe, direkter Kontakt, ohne Kommission
          </p>
        </div>
      </div>

      <section id="anfrage" className="mt-8 scroll-mt-24 rounded-2xl border border-neutral-100 bg-white p-5 shadow-card sm:p-6">
        <h2 className="text-lg font-extrabold text-neutral-900">
          {chosen ? `Catering-Anfrage an ${chosen.name}` : "Foodtruck für deinen Anlass anfragen"}
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          {chosen
            ? "Deine Anfrage geht direkt an den Truck. Die Antwort kommt per E-Mail."
            : "Ein Formular, mehrere Foodtrucks: Wir leiten deine Anfrage an passende Trucks weiter. Die Antworten kommen direkt per E-Mail."}
        </p>
        <div className="mt-4">
          <CateringRequestForm truckSlug={chosen?.slug ?? null} truckName={chosen?.name ?? null} />
        </div>
      </section>

      <h2 className="mt-10 text-lg font-extrabold text-neutral-900">Foodtrucks mit Catering</h2>

      {trucks.length === 0 ? (
        <div className="mt-12 rounded-2xl border border-dashed border-neutral-200 py-16 text-center">
          <p className="text-4xl">🍽️</p>
          <p className="mt-3 text-sm text-neutral-500">Aktuell bietet kein Truck Catering an.</p>
        </div>
      ) : (
        <CateringGrid trucks={trucks} />
      )}
    </div>
  );
}
