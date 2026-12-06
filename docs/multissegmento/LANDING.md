# Landing — segmentos

## Carrossel de segmentos (`src/components/landing/SegmentCarousel.tsx`)
- **Fonte única:** `src/features/marketing/segmentPages.ts`. O carrossel usa `PUBLIC_SEGMENT_PAGES` (página própria + ao menos 2
  destaques disponíveis hoje) e `availableHighlights` (até 3 módulos `available`/`beta`; planejado e restrito nunca entram).
  Hoje são 24 slides: todos os segmentos do catálogo menos "Outros", que não tem página.
- **CTAs:** "Conhecer solução" → `/<slug>`; "Começar neste segmento" → `/register?segmento=<chave do catálogo>` (não o slug).
  O cadastro só guarda a pré-seleção no navegador; nada vai ao banco antes de o dono aplicar o assistente.
- **Ordem:** sorteada uma vez por sessão (`carouselOrder.ts`, `sessionStorage`); sem armazenamento, ordem do catálogo.
- **Reprodução:** troca a cada 7 s, transição ~500 ms. Pausa temporária: mouse em cima, foco por teclado, aba oculta,
  carrossel fora da tela. Pausa persistente (até "Reproduzir"): botão Pausar, setas, seletor "Ir para" ou arrastar.
  `prefers-reduced-motion`: sem passagem automática e sem animação.
- **Acessibilidade:** região com título, slides `role="group"` com "N de 24"; slides fora de vista ficam `inert` (sem Tab);
  anúncio só na navegação manual; setas do teclado apenas quando o foco está nos controles. Lista "Ver todos os segmentos"
  com links diretos logo abaixo.
- **Imagens:** ilustrações próprias em `public/segments/<slug>.svg` (~4 KB cada), geradas por `scripts/gen-segment-art.cjs`
  com o ícone Lucide do segmento (lucide-react, licença ISC). Não são capturas de tela nem prova de funcionalidade.
  Carregamento `lazy`: na abertura entram 3 a 5 das 24. Falha de imagem mostra fundo da marca + ícone.
- **Testes:** `tests/segments/segment-carousel.test.cjs` (elegibilidade, destaques, CTAs, ordem, ilustrações) e
  `tests/e2e/segments/landing.spec.ts` (sequência completa, ordem estável, pausa, movimento reduzido, imagem ausente, cadastro).
- **Ao mudar segmentos/páginas:** `node scripts/gen-segment-art.cjs` e `node scripts/gen-sitemap.cjs` (os testes conferem).
- **Capturas:** `node scripts/landing-shots.cjs <url> <pasta>` (360/390/768/1280/1440 px; relata overflow e erros de console).
