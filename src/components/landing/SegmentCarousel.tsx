import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useEmblaCarousel from "embla-carousel-react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentIcon } from "@/features/segments/SegmentIcon";
import { SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { MODULE_BY_KEY } from "@/features/segments/modules";
import { PUBLIC_SEGMENT_PAGES, availableHighlights, segmentImage, segmentPhoto, type SegmentPage } from "@/features/marketing/segmentPages";
import { browserSessionStorage, sessionOrder } from "@/features/marketing/carouselOrder";
import { cn } from "@/lib/utils";

/** Troca automática (ms) e duração da transição do Embla (~500 ms). Movimento reduzido: sem troca automática e sem animação. */
export const AUTOPLAY_MS = 7000;
const EMBLA_DURATION = 30;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

function SlideImage({ page, eager }: { page: SegmentPage; eager: boolean }) {
  // Foto WebP responsiva → se faltar, ilustração vetorial → se faltar, fundo da marca + ícone.
  const [stage, setStage] = useState<"photo" | "art" | "none">("photo");
  const seg = SEGMENT_BY_KEY[page.segment];
  const photo = segmentPhoto(page);
  // Imagem decorativa (nome e descrição estão no texto ao lado): alt vazio.
  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-brand-navy md:aspect-[4/5] lg:aspect-auto lg:h-full lg:min-h-[20rem]">
      {stage === "none" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(closest-side,hsl(var(--primary)/0.45),transparent)]" data-testid="slide-fallback">
          <SegmentIcon name={seg.icon} className="h-16 w-16 text-white/90" />
        </div>
      ) : (
        <img key={stage} alt="" width={1200} height={750} decoding="async" loading={eager ? "eager" : "lazy"}
          {...(stage === "photo" ? { src: photo.src, srcSet: photo.srcSet, sizes: "(min-width: 1024px) 520px, (min-width: 768px) 340px, 92vw" } : { src: segmentImage(page) })}
          {...(eager ? { fetchpriority: "high" } : {})}
          onError={() => setStage((s) => (s === "photo" ? "art" : "none"))} className="absolute inset-0 h-full w-full object-cover object-center" draggable={false} />
      )}
    </div>
  );
}

/**
 * Carrossel de segmentos da landing. Ordem sorteada uma vez por sessão; troca a cada 7 s; pausa com mouse/foco,
 * aba oculta ou fora da tela (temporário) e com navegação manual ou botão Pausar (persistente até Reproduzir).
 * Slides fora de vista ficam `inert` (sem Tab em links invisíveis). Anúncio para leitor de tela só na navegação manual.
 */
export function SegmentCarousel() {
  const pages = useMemo(() => {
    const order = sessionOrder(PUBLIC_SEGMENT_PAGES.map((p) => p.slug), browserSessionStorage());
    const bySlug = new Map(PUBLIC_SEGMENT_PAGES.map((p) => [p.slug, p]));
    return order.map((s) => bySlug.get(s)!).filter(Boolean);
  }, []);
  const [reduced] = useState(reducedMotion);
  const [emblaRef, api] = useEmblaCarousel({ loop: true, align: "start", duration: EMBLA_DURATION, containScroll: false });
  const [index, setIndex] = useState(0);
  const [userPaused, setUserPaused] = useState(reduced);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inView, setInView] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [announce, setAnnounce] = useState("");
  const rootRef = useRef<HTMLElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const total = pages.length;
  const running = !userPaused && !hovered && !focused && inView && tabVisible && !reduced;

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setIndex(api.selectedScrollSnap());
    // Arrastar com o dedo/mouse conta como navegação manual: para a troca automática até a pessoa pedir.
    const onPointer = () => setUserPaused(true);
    onSelect();
    api.on("select", onSelect).on("reInit", onSelect).on("pointerDown", onPointer);
    return () => { api.off("select", onSelect).off("reInit", onSelect).off("pointerDown", onPointer); };
  }, [api]);

  // Um único temporizador por slide exibido; recriado só quando muda o slide ou o estado de reprodução.
  useEffect(() => {
    if (!api || !running || total < 2) return;
    const t = window.setTimeout(() => api.scrollNext(), AUTOPLAY_MS);
    return () => window.clearTimeout(t);
  }, [api, running, index, total]);

  useEffect(() => {
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    const el = rootRef.current;
    const io = el && "IntersectionObserver" in window ? new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.35 }) : null;
    if (el && io) io.observe(el); else setInView(true);
    return () => { document.removeEventListener("visibilitychange", onVis); io?.disconnect(); };
  }, []);

  // Slides fora de vista: fora da ordem de Tab e da árvore de acessibilidade.
  useEffect(() => {
    slideRefs.current.forEach((el, i) => {
      if (!el) return;
      el.inert = i !== index;
      el.setAttribute("aria-hidden", String(i !== index));
    });
  }, [index, pages]);

  const go = useCallback((to: number | "prev" | "next") => {
    if (!api) return;
    setUserPaused(true);
    if (to === "prev") api.scrollPrev(reduced);
    else if (to === "next") api.scrollNext(reduced);
    else api.scrollTo(to, reduced);
    const next = to === "prev" ? (index - 1 + total) % total : to === "next" ? (index + 1) % total : to;
    setAnnounce(`${SEGMENT_BY_KEY[pages[next].segment].label}, ${next + 1} de ${total}`);
  }, [api, reduced, index, total, pages]);

  const togglePlay = () => { setUserPaused((p) => !p); setAnnounce(""); };

  return (
    <section ref={rootRef} aria-roledescription="carrossel" aria-labelledby="segment-carousel-title" data-testid="segment-carousel"
      // Hover só com mouse real (toque gera eventos de mouse que ficariam "presos" e travariam a passagem no celular).
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHovered(true); }} onPointerLeave={() => setHovered(false)}
      // Foco só pausa na navegação por teclado (:focus-visible); um toque no botão não deixa o carrossel parado.
      onFocus={(e) => { if ((e.target as HTMLElement).matches?.(":focus-visible")) setFocused(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      onKeyDown={(e) => {
        // Setas só quando o foco está nos controles do carrossel (nunca captura teclas da página).
        if (!(e.target instanceof HTMLButtonElement)) return;
        if (e.key === "ArrowLeft") { e.preventDefault(); go("prev"); }
        if (e.key === "ArrowRight") { e.preventDefault(); go("next"); }
      }}
      className="relative">
      <h3 id="segment-carousel-title" className="sr-only">Segmentos atendidos</h3>

      <div ref={emblaRef} className="overflow-hidden touch-pan-y">
        <div className="-ml-4 flex">
          {pages.map((page, i) => {
            const seg = SEGMENT_BY_KEY[page.segment];
            const highlights = availableHighlights(page);
            return (
              <div key={page.slug} ref={(el) => { slideRefs.current[i] = el; }} role="group" aria-roledescription="slide"
                aria-label={`${i + 1} de ${total}: ${seg.label}`} data-slug={page.slug}
                className="min-w-0 shrink-0 grow-0 basis-full pl-4 md:basis-[88%] lg:basis-[84%]">
                <article className={cn("grid h-full gap-5 rounded-3xl border border-border bg-card p-4 shadow-sm transition-opacity duration-500 motion-reduce:transition-none sm:p-5 md:grid-cols-[0.9fr_1fr] md:gap-6 md:p-6 lg:grid-cols-[1.05fr_1fr] lg:gap-8",
                  i !== index && "opacity-60")}>
                  <SlideImage page={page} eager={i === 0} />
                  <div className="flex min-w-0 flex-col py-1 md:py-4">
                    <p className="flex items-center gap-2 text-sm font-semibold text-primary">
                      <SegmentIcon name={seg.icon} className="h-4 w-4" />{seg.label}
                    </p>
                    <h4 className="mt-2 font-display text-2xl font-bold tracking-tight text-foreground md:text-3xl">{page.title}</h4>
                    <p className="mt-3 text-base text-muted-foreground">{page.lead}</p>
                    <ul className="mt-5 space-y-3">
                      {highlights.map((h) => (
                        <li key={h.module} className="flex gap-3 text-sm">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                          <span><strong className="font-semibold text-foreground">{MODULE_BY_KEY[h.module].label}</strong>
                            <span className="text-muted-foreground"> — {h.text}</span></span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-auto flex flex-col gap-3 pt-6 sm:flex-row md:flex-col lg:flex-row lg:flex-wrap">
                      <Button asChild variant="brand" className="h-12 sm:h-11">
                        <Link to={`/${page.slug}`}>Conhecer solução<span className="sr-only"> para {seg.label}</span><ArrowRight aria-hidden /></Link>
                      </Button>
                      <Button asChild variant="outline" className="h-12 sm:h-11">
                        <Link to={`/register?segmento=${encodeURIComponent(seg.key)}`}>Começar neste segmento<span className="sr-only">: {seg.label}</span></Link>
                      </Button>
                    </div>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={() => go("prev")} aria-label="Segmento anterior">
            <ChevronLeft aria-hidden />
          </Button>
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={() => go("next")} aria-label="Próximo segmento">
            <ChevronRight aria-hidden />
          </Button>
          <Button type="button" variant="ghost" className="h-11 rounded-full px-4" onClick={togglePlay} aria-pressed={userPaused}
            aria-label={userPaused ? "Reproduzir passagem automática" : "Pausar passagem automática"} disabled={reduced}>
            {userPaused ? <Play aria-hidden /> : <Pause aria-hidden />}
            <span className="hidden sm:inline">{userPaused ? "Reproduzir" : "Pausar"}</span>
          </Button>
          <span className="ml-1 text-sm tabular-nums text-muted-foreground" data-testid="carousel-counter">{index + 1} de {total}</span>
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>Ir para</span>
          <select className="h-11 max-w-[14rem] rounded-full border border-border bg-card px-4 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={pages[index]?.slug ?? ""} onChange={(e) => go(pages.findIndex((p) => p.slug === e.target.value))}>
            {[...pages].sort((a, b) => SEGMENT_BY_KEY[a.segment].label.localeCompare(SEGMENT_BY_KEY[b.segment].label, "pt-BR")).map((p) => (
              <option key={p.slug} value={p.slug}>{SEGMENT_BY_KEY[p.segment].label}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
    </section>
  );
}
