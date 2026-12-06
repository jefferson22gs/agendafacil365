import { Link } from "react-router-dom";
import { FAMILIES, SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { SegmentIcon } from "@/features/segments/SegmentIcon";
import { PUBLIC_SEGMENT_PAGES } from "@/features/marketing/segmentPages";
import { SegmentCarousel } from "./SegmentCarousel";

/**
 * Segmentos atendidos, logo após o vídeo: carrossel de cards compactos e, sob demanda, a lista completa com links
 * diretos (ninguém precisa esperar a rotação para achar o próprio segmento).
 */
export const SegmentsSection = () => (
  <section id="segmentos" aria-labelledby="segments-title" className="scroll-mt-20 bg-surface-1 py-16 md:py-24">
    <div className="container px-4">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <h2 id="segments-title" className="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
          Seu negócio tem um jeito de atender. Sua agenda acompanha.
        </h2>
        <p className="mt-4 text-lg text-muted-foreground">
          Explore os segmentos atendidos pelo Agenda Fácil 365 e descubra uma rotina feita para o seu serviço.
        </p>
      </div>

      <div className="mx-auto max-w-6xl">
        <SegmentCarousel />
      </div>

      <details className="group mx-auto mt-8 max-w-6xl">
        <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center rounded-lg px-4 text-sm font-semibold text-primary hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Ver todos os {PUBLIC_SEGMENT_PAGES.length} segmentos</span>
          <span className="hidden group-open:inline">Ocultar lista de segmentos</span>
        </summary>
        <nav aria-label="Todos os segmentos" data-testid="all-segments" className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 rounded-2xl border border-border bg-card p-5 lg:grid-cols-4">
          {FAMILIES.map((f) => {
            const items = PUBLIC_SEGMENT_PAGES.filter((p) => SEGMENT_BY_KEY[p.segment]?.family === f.key);
            if (!items.length) return null;
            return (
              <div key={f.key}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{f.label}</h3>
                <ul className="mt-2 space-y-1">
                  {items.map((p) => (
                    <li key={p.slug}>
                      <Link to={`/${p.slug}`} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-foreground transition-colors hover:bg-surface-1 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <SegmentIcon name={SEGMENT_BY_KEY[p.segment].icon} className="h-4 w-4 shrink-0 text-primary" />
                        {SEGMENT_BY_KEY[p.segment].label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
      </details>
    </div>
  </section>
);
