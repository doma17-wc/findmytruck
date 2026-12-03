"use client";

import { useFormState, useFormStatus } from "react-dom";
import { CheckCircle2 } from "lucide-react";
import { submitCateringRequest, type CateringFormState } from "@/app/(site)/catering/actions";

const inputClass =
  "w-full rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[15px] transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-xl bg-brand py-3 text-base font-bold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
    >
      {pending ? "Wird gesendet…" : "Anfrage senden"}
    </button>
  );
}

export default function CateringRequestForm({
  truckSlug,
  truckName,
}: {
  truckSlug?: string | null;
  truckName?: string | null;
}) {
  const [state, formAction] = useFormState<CateringFormState, FormData>(submitCateringRequest, {});

  if (state.ok) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-green-100 bg-green-50 px-4 py-4 text-sm text-green-700">
        <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0" />
        <div>
          <p className="font-semibold">Danke, deine Anfrage ist angekommen.</p>
          <p className="mt-0.5 text-green-600">
            {state.forwarded
              ? `Wir haben sie an ${state.forwarded === 1 ? "den Foodtruck" : `${state.forwarded} Foodtrucks`} weitergeleitet. Die Antwort kommt direkt per E-Mail.`
              : "Wir suchen passende Foodtrucks und melden uns innerhalb von 2 Arbeitstagen."}
          </p>
        </div>
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <form action={formAction} className="space-y-3">
      {truckName && (
        <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700">
          Anfrage an {truckName}
        </p>
      )}
      {state.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{state.error}</p>}
      {truckSlug && <input type="hidden" name="truck" value={truckSlug} />}

      <div className="grid gap-3 sm:grid-cols-2">
        <input name="name" placeholder="Name" required maxLength={120} autoComplete="name" className={inputClass} />
        <input name="company_name" placeholder="Firma (optional)" maxLength={120} autoComplete="organization" className={inputClass} />
        <input type="email" name="email" placeholder="E-Mail" required autoComplete="email" className={inputClass} />
        <input type="tel" name="phone" placeholder="Telefon (optional)" maxLength={40} autoComplete="tel" className={inputClass} />
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-neutral-500">Datum</span>
          <input type="date" name="event_date" min={today} className={inputClass} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-neutral-500">Anzahl Gäste</span>
          <input type="number" name="guests" min={1} max={20000} placeholder="z.B. 80" className={inputClass} />
        </label>
      </div>
      <input name="location" placeholder="Ort des Anlasses (z.B. Zürich West)" required maxLength={160} className={inputClass} />
      <textarea
        name="message"
        placeholder="Was für ein Anlass? Wünsche zu Essen, Zeiten, Budget…"
        rows={4}
        maxLength={3000}
        className={`${inputClass} resize-y`}
      />

      <div aria-hidden="true" className="hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <SubmitButton />
      <p className="text-center text-xs text-neutral-500">
        Kostenlos und unverbindlich. Wir geben deine Angaben nur an die Foodtrucks weiter, die deine Anfrage erhalten.
      </p>
    </form>
  );
}
