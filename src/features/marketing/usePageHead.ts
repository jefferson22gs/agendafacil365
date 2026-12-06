import { useEffect } from "react";

export interface PageHead { title: string; description: string; canonical: string; image?: string; jsonLd?: object[] }

/** Title, description, canonical, Open Graph e JSON-LD da página; tudo restaurado ao sair (SPA). */
export function usePageHead(head: PageHead) {
  const key = JSON.stringify(head);
  useEffect(() => {
    const restore: (() => void)[] = [];
    const set = (selector: string, make: () => HTMLElement, attr: string, value: string) => {
      let el = document.head.querySelector<HTMLElement>(selector);
      const created = !el, prev = el?.getAttribute(attr) ?? null;
      if (!el) { el = make(); document.head.appendChild(el); }
      el.setAttribute(attr, value);
      restore.push(() => { if (created) el!.remove(); else if (prev === null) el!.removeAttribute(attr); else el!.setAttribute(attr, prev); });
    };
    const meta = (attr: "name" | "property", v: string) => () => { const m = document.createElement("meta"); m.setAttribute(attr, v); return m; };
    const prevTitle = document.title;
    document.title = head.title;
    restore.push(() => { document.title = prevTitle; });
    set('meta[name="description"]', meta("name", "description"), "content", head.description);
    set('link[rel="canonical"]', () => Object.assign(document.createElement("link"), { rel: "canonical" }), "href", head.canonical);
    set('meta[property="og:title"]', meta("property", "og:title"), "content", head.title);
    set('meta[property="og:description"]', meta("property", "og:description"), "content", head.description);
    if (head.image) {
      set('meta[property="og:image"]', meta("property", "og:image"), "content", head.image);
      set('meta[name="twitter:image"]', meta("name", "twitter:image"), "content", head.image);
    }
    set('meta[property="og:url"]', meta("property", "og:url"), "content", head.canonical);
    set('meta[name="twitter:title"]', meta("name", "twitter:title"), "content", head.title);
    set('meta[name="twitter:description"]', meta("name", "twitter:description"), "content", head.description);
    for (const data of head.jsonLd ?? []) {
      const s = document.createElement("script");
      s.type = "application/ld+json";
      s.dataset.page = "segment";
      s.textContent = JSON.stringify(data);
      document.head.appendChild(s);
      restore.push(() => s.remove());
    }
    return () => restore.reverse().forEach((r) => r());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
