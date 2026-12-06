import { Link } from "react-router-dom";
import { FAMILIES, SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { SegmentIcon } from "@/features/segments/SegmentIcon";
import { PUBLIC_SEGMENT_PAGES } from "@/features/marketing/segmentPages";
import { SegmentCarousel } from "./SegmentCarousel";

/**
 * Ponto único de apresentação dos segmentos: carrossel (rotina + recursos disponíveis hoje) e, logo abaixo, a lista
 * completa com links diretos — ninguém precisa esperar a rotação para achar o próprio segmento.
 */
export const SegmentsSection = () => (
  <section id="segmentos" aria-labelledby="segments-title" className="scroll-mt-20 bg-surface-1 py-16 md:py-24">
    <div className="container px-4">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Plataforma multissegmentos</p>
        <h2 id="segments-title" className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
          O seu segmento. A sua rotina. Tudo conectado.
        </h2>
        <p className="mt-4 text-lg text-muted-foreground">
          O painel muda menu, termos e módulos conforme a sua atividade — e soma segmentos quando você atende mais de um.
          Abaixo, só o que já está disponível hoje em cada um.
        </p>
      </div>

      <div className="mx-auto max-w-6xl">
        <SegmentCarousel />
      </div>

      <nav aria-labelledby="all-segments-title" className="mx-auto mt-14 max-w-6xl" data-testid="all-segments">
        <h3 id="all-segments-title" className="text-center text-lg font-semibold text-foreground">Ver todos os segmentos</h3>
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
          {FAMILIES.map((f) => {
            const items = PUBLIC_SEGMENT_PAGES.filter((p) => SEGMENT_BY_KEY[p.segment]?.family === f.key);
            if (!items.length) return null;
            return (
              <div key={f.key}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{f.label}</h4>
                <ul className="mt-2 space-y-1">
                  {items.map((p) => (
                    <li key={p.slug}>
                      <Link to={`/${p.slug}`} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-foreground transition-colors hover:bg-card hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <SegmentIcon name={SEGMENT_BY_KEY[p.segment].icon} className="h-4 w-4 shrink-0 text-primary" />
                        {SEGMENT_BY_KEY[p.segment].label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>
    </div>
  </section>
);
