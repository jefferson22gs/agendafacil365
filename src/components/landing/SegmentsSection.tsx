import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Clock, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FAMILIES, SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { MODULE_BY_KEY } from "@/features/segments/modules";
import { SegmentIcon } from "@/features/segments/SegmentIcon";
import { FEATURE_LABEL, SEGMENT_PAGES, featureState } from "@/features/marketing/segmentPages";
import { cn } from "@/lib/utils";

/** "Escolha seu segmento": cada segmento mostra rotina e módulos próprios, com estado honesto de cada recurso. */
export const SegmentsSection = () => {
  const [family, setFamily] = useState(FAMILIES[2].key);
  const pages = SEGMENT_PAGES.filter((p) => SEGMENT_BY_KEY[p.segment]?.family === family);
  const [slug, setSlug] = useState(pages[0]?.slug ?? "");
  const page = pages.find((p) => p.slug === slug) ?? pages[0];
  const seg = page ? SEGMENT_BY_KEY[page.segment] : undefined;
  return (
    <section id="segmentos" aria-labelledby="segments-title" className="scroll-mt-20 bg-surface-1 py-16 md:py-24">
      <div className="container px-4">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Plataforma multissegmentos</p>
          <h2 id="segments-title" className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">Escolha seu segmento</h2>
          <p className="mt-4 text-lg text-muted-foreground">Um único sistema que muda menu, termos e módulos conforme a sua atividade — e soma segmentos quando você atende mais de um.</p>
        </div>

        <div role="group" aria-label="Famílias de segmentos" className="mb-6 flex flex-wrap justify-center gap-2">
          {FAMILIES.map((f) => (
            <button key={f.key} type="button" aria-pressed={family === f.key}
              onClick={() => { setFamily(f.key); setSlug(SEGMENT_PAGES.find((p) => SEGMENT_BY_KEY[p.segment]?.family === f.key)?.slug ?? ""); }}
              className={cn("h-11 rounded-full px-5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                family === f.key ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card text-muted-foreground hover:text-foreground")}>
              {f.label}
            </button>
          ))}
        </div>

        <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[18rem_1fr]">
          <ul className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible" aria-label="Segmentos">
            {pages.map((p) => {
              const s = SEGMENT_BY_KEY[p.segment];
              return (
                <li key={p.slug} className="shrink-0">
                  <button type="button" aria-pressed={p.slug === page?.slug} onClick={() => setSlug(p.slug)}
                    className={cn("flex min-h-11 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      p.slug === page?.slug ? "border-primary bg-card text-foreground shadow-sm" : "border-transparent text-muted-foreground hover:bg-card")}>
                    <SegmentIcon name={s.icon} className="h-5 w-5 shrink-0 text-primary" />{s.label}
                  </button>
                </li>
              );
            })}
          </ul>

          {page && seg && (
            <article className="rounded-3xl border border-border bg-card p-6 shadow-sm md:p-8" aria-live="polite">
              <div className="flex items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10"><SegmentIcon name={seg.icon} className="h-6 w-6 text-primary" /></span>
                <div><h3 className="text-2xl font-semibold text-foreground">{seg.label}</h3><p className="mt-1 text-muted-foreground">{page.lead}</p></div>
              </div>
              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Rotina</h4>
                  <ol className="mt-3 space-y-2">{page.routine.map((r, i) => (
                    <li key={r} className="flex gap-3 text-sm text-foreground"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{i + 1}</span>{r}</li>
                  ))}</ol>
                </div>
                <div>
                  <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Módulos</h4>
                  <ul className="mt-3 space-y-2">{page.benefits.map((b) => {
                    const st = featureState(b.module);
                    const Icon = st === "available" ? Check : st === "review" ? ShieldCheck : Clock;
                    return (
                      <li key={b.module} className="flex items-center gap-2 text-sm">
                        <Icon className={cn("h-4 w-4 shrink-0", st === "available" ? "text-primary" : "text-muted-foreground")} aria-hidden />
                        <span className="text-foreground">{MODULE_BY_KEY[b.module]?.label}</span>
                        {st !== "available" && <span className="text-xs text-muted-foreground">({FEATURE_LABEL[st]})</span>}
                      </li>
                    );
                  })}</ul>
                </div>
              </div>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild variant="brand" className="h-11"><Link to={`/${page.slug}`}>Conhecer a solução<ArrowRight aria-hidden /></Link></Button>
                <Button asChild variant="outline" className="h-11"><Link to={`/register?segmento=${seg.key}`}>Começar grátis</Link></Button>
              </div>
            </article>
          )}
        </div>
      </div>
    </section>
  );
};
