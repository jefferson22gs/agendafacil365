import { Link, useParams } from "react-router-dom";
import { ArrowRight, Check, Clock, ShieldCheck } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { SegmentIcon } from "@/features/segments/SegmentIcon";
import { SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { MODULE_BY_KEY } from "@/features/segments/modules";
import { FEATURE_LABEL, SEGMENT_PAGES, SEGMENT_PAGE_BY_SLUG, SITE_URL, featureState, segmentPhoto } from "@/features/marketing/segmentPages";
import { usePageHead } from "@/features/marketing/usePageHead";
import { DEMO_URL } from "@/config/demo";
import NotFound from "./NotFound";

const STATE_STYLE = {
  available: "border-primary/30 bg-primary/5 text-primary",
  soon: "border-border bg-muted text-muted-foreground",
  review: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
} as const;

/** Página comercial de um segmento (/odontologia, /petshop...). Promete só o que o catálogo de módulos diz. */
export default function SegmentLanding({ slug: fixed }: { slug?: string }) {
  const params = useParams();
  const page = SEGMENT_PAGE_BY_SLUG[fixed ?? params.slug ?? ""];
  const segment = page ? SEGMENT_BY_KEY[page.segment] : undefined;
  const canonical = `${SITE_URL}/${page?.slug ?? ""}`;
  usePageHead({
    title: page?.seoTitle ?? "Página não encontrada | Agenda Fácil 365",
    description: page?.seoDescription ?? "",
    canonical,
    image: page ? `${SITE_URL}${segmentPhoto(page).src}` : undefined,
    jsonLd: page ? [
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: page.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Agenda Fácil 365", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: page.title, item: canonical },
      ] },
    ] : [],
  });
  if (!page || !segment) return <NotFound />;
  const related = SEGMENT_PAGES.filter((p) => p.slug !== page.slug && SEGMENT_BY_KEY[p.segment]?.family === segment.family).slice(0, 4);

  return (
    <div className="min-h-screen overflow-x-hidden bg-background">
      <Navbar />
      <main>
        <section className="relative isolate overflow-hidden pb-16 pt-28 md:pb-20 md:pt-36" aria-labelledby="seg-title">
          <div aria-hidden="true" className="absolute -top-40 left-1/2 -z-10 h-[28rem] w-[56rem] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,hsl(var(--primary)/0.14),transparent)]" />
          <div className="container max-w-5xl px-4">
            <nav aria-label="Você está em" className="mb-6 text-sm text-muted-foreground">
              <Link to="/" className="hover:text-foreground">Início</Link> <span aria-hidden>/</span> <Link to="/#segmentos" className="hover:text-foreground">Segmentos</Link>
            </nav>
            <span className="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
              <SegmentIcon name={segment.icon} className="h-7 w-7 text-primary" />
            </span>
            <h1 id="seg-title" className="font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl">{page.title}</h1>
            <p className="mt-5 max-w-2xl text-lg text-muted-foreground md:text-xl">{page.lead}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild variant="brand" size="xl" className="group">
                <Link to={`/register?segmento=${segment.key}`}>Começar grátis por 30 dias<ArrowRight className="transition-transform group-hover:translate-x-1" aria-hidden /></Link>
              </Button>
              <Button asChild variant="outline" size="xl"><a href={`${DEMO_URL}?segmento=${encodeURIComponent(segment.key)}`}>Ver demonstração</a></Button>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">Sem cartão de crédito · Cancele quando quiser</p>
            <div className="mt-10 aspect-[16/10] overflow-hidden rounded-3xl bg-brand-navy shadow-xl ring-1 ring-border">
              <img src={segmentPhoto(page).src} srcSet={segmentPhoto(page).srcSet} sizes="(min-width: 1024px) 1024px, 92vw"
                alt="" width={1200} height={750} decoding="async" {...{ fetchpriority: "high" }} className="h-full w-full object-cover"
                onError={(e) => { e.currentTarget.style.display = "none"; }} />
            </div>
          </div>
        </section>

        <section className="bg-surface-1 py-16 md:py-20" aria-labelledby="seg-routine">
          <div className="container max-w-5xl px-4">
            <h2 id="seg-routine" className="font-display text-2xl font-bold text-foreground md:text-3xl">A rotina, do agendamento ao retorno</h2>
            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {page.routine.map((step, i) => (
                <li key={step} className="rounded-2xl border border-border bg-card p-5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                  <p className="mt-3 text-sm font-medium text-foreground">{step}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="py-16 md:py-20" aria-labelledby="seg-features">
          <div className="container max-w-5xl px-4">
            <h2 id="seg-features" className="font-display text-2xl font-bold text-foreground md:text-3xl">Funcionalidades para {segment.label.toLowerCase()}</h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">Indicamos o que já está disponível e o que ainda está em desenvolvimento ou validação — sem promessa além do que entregamos.</p>
            <ul className="mt-8 grid gap-4 md:grid-cols-2">
              {page.benefits.map((b) => {
                const st = featureState(b.module);
                return (
                  <li key={b.module} className="flex gap-4 rounded-2xl border border-border bg-card p-5">
                    {st === "available" ? <Check className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden />
                      : st === "review" ? <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
                      : <Clock className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
                    <div>
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                        {MODULE_BY_KEY[b.module]?.label ?? b.module}
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_STYLE[st]}`}>{FEATURE_LABEL[st]}</span>
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">{b.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section className="bg-surface-1 py-16 md:py-20" aria-labelledby="seg-faq">
          <div className="container max-w-3xl px-4">
            <h2 id="seg-faq" className="font-display text-2xl font-bold text-foreground md:text-3xl">Perguntas frequentes</h2>
            <Accordion type="single" collapsible className="mt-8 space-y-3">
              {page.faq.map((f) => (
                <AccordionItem key={f.q} value={f.q} className="rounded-2xl border border-border bg-card px-6">
                  <AccordionTrigger className="min-h-11 text-left text-base font-medium hover:no-underline">{f.q}</AccordionTrigger>
                  <AccordionContent className="text-base text-muted-foreground">{f.a}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        {related.length > 0 && (
          <section className="py-16" aria-labelledby="seg-related">
            <div className="container max-w-5xl px-4">
              <h2 id="seg-related" className="text-xl font-semibold text-foreground">Segmentos relacionados</h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {related.map((r) => (
                  <li key={r.slug}><Link to={`/${r.slug}`} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm hover:bg-secondary">{SEGMENT_BY_KEY[r.segment]?.label}</Link></li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
