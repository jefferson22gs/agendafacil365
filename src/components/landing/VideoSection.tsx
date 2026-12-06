// Vídeos da landing. Sem autoplay e sem download antecipado (preload="none"): só carregam ao tocar em play.
//  * Destaque: resumo de 1 minuto (vertical 1080x1920, H.264 + áudio AAC, ~14 MB), enviado pelo dono em demo_videos/.
//  * Completo: apresentação de 2 minutos com telas reais da demonstração (versão aprovada e publicada).
// Dois <video> no completo em vez de <source media>: navegadores antigos ignoram `media` e baixariam o formato errado.
const SHORT_LABEL = "Vídeo de 1 minuto: o que o Agenda Fácil 365 faz pelo seu negócio";
const FULL_LABEL = "Vídeo de apresentação do Agenda Fácil 365";

const checks = ["Agendamento pelo link, 24 horas", "Confirmação e lembretes no WhatsApp", "Retorno automático de procedimentos", "App e página com a sua marca"];

export const VideoSection = () => (
  <section id="video" className="scroll-mt-20 bg-background py-16 md:py-24" aria-labelledby="video-title">
    <div className="container px-4">
      <div className="mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-[minmax(0,1fr)_20rem] lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
        <div className="text-center md:text-left">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Em 1 minuto</p>
          <h2 id="video-title" className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            Veja o que o Agenda Fácil 365 faz pelo seu negócio
          </h2>
          <p className="mt-4 text-lg text-muted-foreground">
            Da agenda de papel ao agendamento pelo link: lembretes, clientes, retornos e o app com a sua marca.
          </p>
          <ul className="mx-auto mt-6 inline-grid gap-3 text-left md:mx-0">
            {checks.map((c) => (
              <li key={c} className="flex items-center gap-3 text-foreground">
                <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">✓</span>
                {c}
              </li>
            ))}
          </ul>
        </div>

        <figure className="mx-auto w-full max-w-[20rem] lg:max-w-[22rem]">
          <div className="overflow-hidden rounded-[2rem] border border-border bg-black p-1.5 shadow-2xl ring-1 ring-black/5">
            <video
              className="block aspect-[9/16] w-full rounded-[1.6rem] bg-black"
              controls
              playsInline
              preload="none"
              poster="/video/resumo-60s-poster.webp"
              aria-label={SHORT_LABEL}
              data-testid="video-resumo"
            >
              <source src="/video/resumo-60s-1080x1920.mp4" type="video/mp4" />
            </video>
          </div>
          <figcaption className="mt-3 text-center text-sm text-muted-foreground">1 minuto, com som</figcaption>
        </figure>
      </div>

      <details className="group mx-auto mt-12 max-w-5xl">
        <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center rounded-lg px-4 text-sm font-semibold text-primary hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Ver a apresentação completa (2 minutos)</span>
          <span className="hidden group-open:inline">Ocultar apresentação completa</span>
        </summary>
        <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-black shadow-lg">
          <video
            className="block aspect-[9/16] max-h-[80dvh] w-full md:hidden"
            controls
            playsInline
            preload="none"
            poster="/video/apresentacao-1080x1920.jpg"
            aria-label={FULL_LABEL}
          >
            <source src="/video/apresentacao-1080x1920.mp4" type="video/mp4" />
          </video>
          <video
            className="hidden aspect-video w-full md:block"
            controls
            playsInline
            preload="none"
            poster="/video/apresentacao-1920x1080.jpg"
            aria-label={FULL_LABEL}
          >
            <source src="/video/apresentacao-1920x1080.mp4" type="video/mp4" />
          </video>
        </div>
        <p className="mt-3 text-center text-sm text-muted-foreground">Telas reais da demonstração, com dados fictícios.</p>
      </details>
    </div>
  </section>
);
