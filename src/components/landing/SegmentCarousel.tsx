import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useEmblaCarousel from "embla-carousel-react";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentIcon } from "@/features/segments/SegmentIcon";
import { SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { PUBLIC_SEGMENT_PAGES, segmentImage, segmentPhoto, type SegmentPage } from "@/features/marketing/segmentPages";
import { browserSessionStorage, sessionOrder } from "@/features/marketing/carouselOrder";

/** Troca automática (ms) e duração da transição do Embla (~500 ms). Movimento reduzido: sem troca automática e sem animação. */
export const AUTOPLAY_MS = 5000;
/** Depois de navegar (setas, seletor, arrastar), espera um pouco e volta a passar sozinho. */
export const RESUME_MS = 8000;
const EMBLA_DURATION = 30;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

function CardImage({ page, eager }: { page: SegmentPage; eager: boolean }) {
  // Foto WebP responsiva → se faltar, ilustração vetorial → se faltar, fundo da marca + ícone.
  const [stage, setStage] = useState<"photo" | "art" | "none">("photo");
  const seg = SEGMENT_BY_KEY[page.segment];
  const photo = segmentPhoto(page);
  // Imagem decorativa (o nome do segmento está logo abaixo, em texto): alt vazio.
  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden bg-brand-navy">
      {stage === "none" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(closest-side,hsl(var(--primary)/0.45),transparent)]" data-testid="slide-fallback">
          <SegmentIcon name={seg.icon} className="h-12 w-12 text-white/90" />
        </div>
      ) : (
        <img key={stage} alt="" width={1200} height={750} decoding="async" loading={eager ? "eager" : "lazy"}
          {...(stage === "photo" ? { src: photo.src, srcSet: photo.srcSet, sizes: "(min-width: 1024px) 360px, (min-width: 768px) 46vw, 88vw" } : { src: segmentImage(page) })}
          onError={() => setStage((s) => (s === "photo" ? "art" : "none"))}
          className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100" draggable={false} />
      )}
    </div>
  );
}

/**
 * Carrossel de segmentos da landing: cards compactos (1 no celular, 2 no tablet, 3 no desktop). Ordem sorteada uma vez
 * por sessão; troca a cada 7 s em laço contínuo; pausa com mouse/foco por teclado, aba oculta ou fora da tela
 * (temporário) e com navegação manual, arraste ou botão Pausar (persistente até Reproduzir). Cards fora de vista ficam
 * `inert` (sem Tab em links invisíveis). Anúncio para leitor de tela só na navegação manual.
 */
export function SegmentCarousel() {
  const pages = useMemo(() => {
    const order = sessionOrder(PUBLIC_SEGMENT_PAGES.map((p) => p.slug), browserSessionStorage());
    const bySlug = new Map(PUBLIC_SEGMENT_PAGES.map((p) => [p.slug, p]));
    return order.map((s) => bySlug.get(s)!).filter(Boolean);
  }, []);
  const [reduced] = useState(reducedMotion);
  const [emblaRef, api] = useEmblaCarousel({ loop: true, align: "start", duration: EMBLA_DURATION });
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState<number[]>([0]);
  // Passa sozinho sempre (pedido do dono). Só o botão Pausar para de vez; navegar dá uma pausa curta e retoma.
  const [userPaused, setUserPaused] = useState(false);
  const [manualAt, setManualAt] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inView, setInView] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [announce, setAnnounce] = useState("");
  const rootRef = useRef<HTMLElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const total = pages.length;
  const running = !userPaused && !hovered && !focused && inView && tabVisible;

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setIndex(api.selectedScrollSnap());
    // Cards inteiramente visíveis (atualizado ao parar de rolar e ao redimensionar).
    const onSettle = () => { const v = api.slidesInView(); if (v.length) setVisible(v); };
    // Arrastar com o dedo/mouse conta como navegação manual: para a troca automática até a pessoa pedir.
    const onPointer = () => setManualAt(Date.now());
    onSelect(); onSettle();
    api.on("select", onSelect).on("reInit", onSelect).on("settle", onSettle).on("reInit", onSettle).on("pointerDown", onPointer);
    return () => { api.off("select", onSelect).off("reInit", onSelect).off("settle", onSettle).off("reInit", onSettle).off("pointerDown", onPointer); };
  }, [api]);

  // Um único temporizador por posição; recriado só quando muda a posição ou o estado de reprodução.
  useEffect(() => {
    if (!api || !running || total < 2) return;
    const wait = Math.max(AUTOPLAY_MS, manualAt + RESUME_MS - Date.now());
    const t = window.setTimeout(() => api.scrollNext(), wait);
    return () => window.clearTimeout(t);
  }, [api, running, index, total, manualAt]);

  useEffect(() => {
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    const el = rootRef.current;
    const io = el && "IntersectionObserver" in window ? new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.35 }) : null;
    if (el && io) io.observe(el); else setInView(true);
    return () => { document.removeEventListener("visibilitychange", onVis); io?.disconnect(); };
  }, []);

  // Cards fora de vista: fora da ordem de Tab e da árvore de acessibilidade.
  useEffect(() => {
    const shown = new Set(visible.length ? visible : [index]);
    slideRefs.current.forEach((el, i) => {
      if (!el) return;
      el.inert = !shown.has(i);
      el.setAttribute("aria-hidden", String(!shown.has(i)));
    });
  }, [visible, index, pages]);

  const go = useCallback((to: number | "prev" | "next") => {
    if (!api) return;
    setManualAt(Date.now());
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
            return (
              <div key={page.slug} ref={(el) => { slideRefs.current[i] = el; }} role="group" aria-roledescription="slide"
                aria-label={`${i + 1} de ${total}: ${seg.label}`} data-slug={page.slug} data-current={i === index ? "true" : undefined}
                className="min-w-0 shrink-0 grow-0 basis-[88%] pl-4 sm:basis-1/2 lg:basis-1/3">
                <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-lg">
                  <CardImage page={page} eager={i < 3} />
                  <div className="flex flex-1 flex-col p-5">
                    <p className="flex items-center gap-2 text-sm font-semibold text-primary">
                      <SegmentIcon name={seg.icon} className="h-4 w-4 shrink-0" />{seg.label}
                    </p>
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{page.lead}</p>
                    <div className="mt-auto flex flex-col gap-2 pt-5">
                      <Button asChild variant="brand" className="h-11 w-full">
                        <Link to={`/${page.slug}`}>Conhecer solução<span className="sr-only"> para {seg.label}</span><ArrowRight aria-hidden /></Link>
                      </Button>
                      <Link to={`/register?segmento=${encodeURIComponent(seg.key)}`}
                        className="inline-flex min-h-11 items-center justify-center rounded-lg text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        Começar neste segmento<span className="sr-only">: {seg.label}</span>
                      </Link>
                    </div>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={() => go("prev")} aria-label="Segmento anterior">
            <ChevronLeft aria-hidden />
          </Button>
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={() => go("next")} aria-label="Próximo segmento">
            <ChevronRight aria-hidden />
          </Button>
          <Button type="button" variant="ghost" className="h-11 rounded-full px-4" onClick={togglePlay} aria-pressed={userPaused}
            aria-label={userPaused ? "Reproduzir passagem automática" : "Pausar passagem automática"}>
            {userPaused ? <Play aria-hidden /> : <Pause aria-hidden />}
            <span className="hidden sm:inline">{userPaused ? "Reproduzir" : "Pausar"}</span>
          </Button>
          <span className="ml-1 text-sm tabular-nums text-muted-foreground" data-testid="carousel-counter">{index + 1} de {total}</span>
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-foreground">Qual é o seu negócio?</span>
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
