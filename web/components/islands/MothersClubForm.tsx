// The form on /mothers-club (2026-12-22). Posts to the mothers-club function, which holds the 100-gift cap. A repeat
// claim gets the same thank-you as a new one, so the page never says who already has a Starter.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getAttribution } from "@/lib/attribution";
import { CLUB_COPY as C } from "../../lib/mothersClubCopy";

const URL_ = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mothers-club`;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const HEADERS = { apikey: KEY, "Content-Type": "application/json" };

const ink = { color: "hsl(var(--eden-bark))" };
const inputClass =
  "w-full px-4 py-3 bg-background border border-border font-body text-foreground focus:outline-none focus:border-eden-gold transition-colors";
const labelClass = "block font-body text-base mb-2";

export default function MothersClubForm() {
  const [view, setView] = useState<"form" | "done" | "full">("form");
  const [first, setFirst] = useState("");
  const [email, setEmail] = useState("");
  const [band, setBand] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const after = useRef<HTMLDivElement>(null);
  const sent = useRef(false); // she pressed the button, so the answer takes the focus

  // If this check fails the form stays: the claim itself is what holds the limit.
  useEffect(() => {
    fetch(URL_, { headers: { apikey: KEY } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.open === false) setView((v) => (v === "form" ? "full" : v)); })
      .catch(() => {});
  }, []);
  useEffect(() => { if (view !== "form" && sent.current) after.current?.focus(); }, [view]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    sent.current = true;
    try {
      const { utm_source, utm_medium, utm_campaign, utm_content } = getAttribution();
      const res = await fetch(URL_, {
        method: "POST", headers: HEADERS,
        body: JSON.stringify({ first_name: first, email, band, website, attribution: { utm_source, utm_medium, utm_campaign, utm_content } }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; full?: boolean; message?: string };
      if (res.ok && d.full) setView("full");
      else if (res.ok && d.ok) setView("done");
      else setError(d.message || C.error);
    } catch {
      setError(C.error);
    } finally {
      setBusy(false);
    }
  }

  if (view !== "form") {
    const full = view === "full";
    return (
      <div ref={after} tabIndex={-1} role="status" className="max-w-md mx-auto text-center py-6 outline-none font-body text-lg leading-relaxed space-y-4" style={ink}>
        <h2 className="font-serif text-2xl font-bold">{full ? C.fullTitle : C.doneTitle}</h2>
        {(full ? [C.full] : C.done).map((p) => <p key={p}>{p}</p>)}
        {full && (
          <Button asChild variant="eden" size="xl"><a href="/freebies" data-cta="mothers-club-full-free-week">{C.fullButton}</a></Button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="max-w-md mx-auto space-y-5" style={ink}>
      <div>
        <label htmlFor="mc-first" className={labelClass}>{C.first}</label>
        <input id="mc-first" type="text" autoComplete="given-name" required maxLength={60} value={first} onChange={(e) => setFirst(e.target.value)} className={inputClass} />
      </div>
      <div>
        <label htmlFor="mc-email" className={labelClass}>{C.email}</label>
        <input id="mc-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
      </div>
      <fieldset>
        <legend className={labelClass}>{C.bandAsk}</legend>
        {(["sprouts", "seedlings"] as const).map((b) => (
          <label key={b} className="flex items-center gap-3 py-2 font-body text-base cursor-pointer">
            <input type="radio" name="mc-band" value={b} required checked={band === b} onChange={() => setBand(b)} className="h-5 w-5 shrink-0" />
            {C[b]}
          </label>
        ))}
      </fieldset>
      {/* Honeypot: people never see it, bots fill it. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}>
        <label htmlFor="mc-website">Website</label>
        <input id="mc-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      <p className="font-body text-base leading-relaxed">{C.list}</p>
      {error && <p className="font-body text-base text-destructive" role="alert">{error}</p>}
      <Button type="submit" variant="eden" size="xl" className="w-full" disabled={busy} data-cta="mothers-club-claim">{busy ? C.sending : C.button}</Button>
      <p className="font-body text-sm text-center">{C.limit}</p>
    </form>
  );
}
