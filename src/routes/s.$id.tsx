import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BuyButton } from "@/components/buy-button";
import { CopyButton } from "@/components/copy-button";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { chooseCopy } from "@/lib/copy-learner";
import { COPY_VARIANTS } from "@/lib/copy-variants";
import { READY_COWS } from "@/lib/ready-cows";
import { useBarn } from "@/lib/store";
import { shopHref } from "@/lib/till";
import { money } from "@/lib/utils";

export const Route = createFileRoute("/s/$id")({ component: StallPage });

/** Roblox Build Kits: their stall pages link back to the kits storefront (public/kits.html). */
const BUILD_KIT_IDS = new Set(["ready-safe-build-kit", "ready-teen-build-kit", "ready-teen-build-kit-open", "ready-safe-build-kit-open"]);

function StallPage() {
  const { id } = Route.useParams();
  const cows = useBarn((s) => s.cows);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Copy learner: only kits with approved versions ask which one to show; others are unchanged.
  const hasVersions = (COPY_VARIANTS[id]?.length ?? 0) > 0;
  const [copy, setCopy] = useState<{ headline: string; subhead: string } | null>(null);
  const [trialId, setTrialId] = useState<string | null>(null);
  const [copyReady, setCopyReady] = useState(!hasVersions);
  useEffect(() => {
    if (!hasVersions) return;
    let live = true;
    const key = `copy-trial:${id}`;
    let prev: string | undefined;
    try {
      const stored = window.localStorage.getItem(key) ?? "";
      if (/^[0-9a-f-]{36}$/i.test(stored)) prev = stored;
    } catch {
      // storage blocked: this visit just gets a fresh trial
    }
    chooseCopy({ data: { kitId: id, ...(prev ? { trialId: prev } : {}) } })
      .then((res) => {
        if (!live || !res.ok) return;
        setTrialId(res.trialId);
        setCopy(res.copy);
        try {
          window.localStorage.setItem(key, res.trialId);
        } catch {
          // ignore
        }
      })
      .catch(() => {})
      .finally(() => {
        if (live) setCopyReady(true);
      });
    return () => {
      live = false;
    };
  }, [id, hasVersions]);

  const cow = READY_COWS.find((c) => c.id === id) ?? (mounted ? cows.find((c) => c.id === id) : undefined);

  if (!cow) {
    return (
      <Shell>
        <main className="mx-auto w-full max-w-lg px-4 py-20 sm:px-6">
          <h1 className="font-display text-4xl tracking-tight">Empty stall</h1>
          <p className="mt-3 text-muted">That product is not listed.</p>
          <Button asChild className="mt-8">
            <Link to="/shop">Back to shop</Link>
          </Button>
        </main>
      </Shell>
    );
  }

  const page = cow.salesPage;
  const hideUntilChosen = copyReady ? undefined : ({ visibility: "hidden" } as const);

  return (
    <Shell>
      <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
        {cow.heroImage === null ? null : (
          <img
            src={cow.heroImage ?? "/portrait-cow.jpg"}
            alt={cow.heroImage ? "" : "Highland cow"}
            className="mb-8 h-48 w-full rounded-2xl object-cover object-[center_18%] shadow-[var(--shadow-border)] sm:h-72"
          />
        )}
        <p className="font-mono text-xs tracking-[0.2em] text-subtle uppercase">For sale</p>
        <h1 className="mt-2 font-display text-4xl tracking-tight sm:text-5xl" style={hideUntilChosen}>
          {copy?.headline ?? page.headline}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted" style={hideUntilChosen}>
          {copy?.subhead ?? page.subhead}
        </p>
        <p className="mt-6 font-mono text-3xl tabular-nums">{money(cow.price)}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {mounted ? <BuyButton cow={cow} trialId={trialId} className="w-full sm:w-auto" /> : null}
          {mounted ? <CopyButton text={shopHref(cow.id)} label="Copy link" className="w-full sm:w-auto" /> : null}
        </div>
        <div className="mt-10 flex flex-col gap-5 text-base leading-relaxed">
          <p>{page.problem}</p>
          <p>{page.mechanism}</p>
          <div>
            <p className="text-sm font-medium text-muted">What you get</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {page.whatYouGet.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <p className="text-sm text-muted">For: {page.forWhom}</p>
          <p className="text-sm text-muted">Not for: {page.notFor}</p>
          <p>{page.guarantee}</p>
          <p className="font-medium">{page.cta}</p>
          {BUILD_KIT_IDS.has(cow.id) ? (
            <p className="text-sm text-muted">
              Not sure which kit?{" "}
              <a className="underline underline-offset-4 hover:text-fg" href="/kits.html#compare">
                Compare the Safe and Teen Build Kits
              </a>
              .
            </p>
          ) : null}
        </div>
      </main>
    </Shell>
  );
}
