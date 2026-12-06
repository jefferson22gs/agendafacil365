import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { MODULE_BY_KEY } from "./modules";

/**
 * Super Admin → Gestão de segmentos e módulos. Toda alteração passa pelas RPCs sa_* (20261202002500), que exigem
 * super admin e motivo e gravam histórico imutável. A tela só lê catálogo e configuração; nunca dados de clientes.
 */
interface SegmentRow { key: string; label: string; description: string; family: string; icon: string; is_active: boolean; sort_order: number; regulated: boolean; version: number }
interface ModuleRow { key: string; label: string; description: string; status: string; is_core: boolean; sensitive: boolean; plans: string[] | null; version: number }
interface TenantConfig {
  primary_segment: string | null; secondary_segments: string[]; active_modules: string[]; plan: string | null;
  overrides: { key: string; enabled: boolean; platform: boolean }[]; template_versions: Record<string, number>;
  history: { action: string; segment_key: string | null; module_key: string | null; reason: string; actor_role: string; created_at: string }[];
}
export interface GovernanceSalon { id: string; name: string }

const STATUS: Record<string, string> = { available: "Disponível", beta: "Beta", planned: "Planejado", restricted: "Restrito (revisão regulatória)" };
const ERRORS: Record<string, string> = {
  forbidden: "Apenas o Super Admin pode alterar.", reason_required: "Informe o motivo (5 a 300 caracteres).",
  invalid_segment: "Segmento inválido ou inativo.", too_many_segments: "No máximo 5 segmentos secundários.",
  module_unavailable: "Módulo ainda não liberado para uso (planejado ou restrito).", module_blocked_by_segment: "Promoções ficam desligadas em atividade de saúde.",
  invalid_module: "Módulo inválido.", segment_in_use: "Segmento em uso por empresas: não pode ser desativado.",
  regulatory_review_required: "Módulo clínico: estado só muda após revisão regulatória.", module_not_implemented: "Módulo sem telas implementadas não pode ficar disponível.",
  dependency_cycle: "Dependência circular.", invalid_key: "Identificador: letras minúsculas, números e _.", invalid_label: "Nome com 2 a 80 caracteres.",
};
const errorText = (e: Error) => ERRORS[Object.keys(ERRORS).find((k) => e.message.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function useCatalog() {
  return useQuery({
    queryKey: ["sa-catalog"],
    queryFn: async () => {
      const [s, m, sm] = await Promise.all([
        supabase.from("business_segments" as never).select("key,label,description,family,icon,is_active,sort_order,regulated,version").order("sort_order"),
        supabase.from("business_modules" as never).select("key,label,description,status,is_core,sensitive,plans,version").order("key"),
        supabase.from("segment_modules" as never).select("segment_key,module_key"),
      ]);
      if (s.error || m.error || sm.error) throw new Error("catalog");
      const bySegment: Record<string, string[]> = {};
      for (const r of (sm.data ?? []) as { segment_key: string; module_key: string }[]) (bySegment[r.segment_key] ??= []).push(r.module_key);
      return { segments: (s.data ?? []) as SegmentRow[], modules: (m.data ?? []) as ModuleRow[], bySegment };
    },
  });
}

function ReasonField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Motivo da alteração</Label>
      <Input id={id} maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Ex.: pedido do cliente por e-mail em 06/12" />
    </div>
  );
}

/** Ficha da empresa: segmentos, módulos e histórico. */
function TenantPanel({ salon, segments, modules }: { salon: GovernanceSalon; segments: SegmentRow[]; modules: ModuleRow[] }) {
  const qc = useQueryClient();
  const key = ["sa-tenant", salon.id];
  const q = useQuery({ queryKey: key, queryFn: () => rpc<TenantConfig>("sa_tenant_config", { p_salon: salon.id }) });
  const [primary, setPrimary] = useState<string>("");
  const [secondary, setSecondary] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const cfg = q.data;
  const curPrimary = primary || cfg?.primary_segment || "";
  const curSecondary = secondary ?? cfg?.secondary_segments ?? [];
  const refresh = () => { setReason(""); void qc.invalidateQueries({ queryKey: key }); };

  const preview = useQuery({
    queryKey: ["sa-preview", salon.id, curPrimary, curSecondary.join(",")],
    enabled: !!curPrimary && (curPrimary !== cfg?.primary_segment || curSecondary.join(",") !== (cfg?.secondary_segments ?? []).join(",")),
    queryFn: () => rpc<{ turn_on: string[]; turn_off: string[] }>("sa_preview_tenant_segments", { p_salon: salon.id, p_primary: curPrimary, p_secondary: curSecondary }),
  });
  const saveSegments = useMutation({
    mutationFn: () => rpc("sa_set_tenant_segments", { p_salon: salon.id, p_primary: curPrimary, p_secondary: curSecondary, p_reason: reason }),
    onSuccess: () => { toast.success("Segmentos atualizados. A empresa vê as mudanças no próximo acesso."); setPrimary(""); setSecondary(null); refresh(); },
    onError: (e: Error) => toast.error(errorText(e)),
  });
  const setModule = useMutation({
    mutationFn: (v: { module: string; enabled: boolean | null }) => rpc("sa_set_tenant_module", { p_salon: salon.id, p_module: v.module, p_enabled: v.enabled, p_reason: reason }),
    onSuccess: () => { toast.success("Módulo atualizado."); refresh(); },
    onError: (e: Error) => toast.error(errorText(e)),
  });

  if (q.isLoading) return <p role="status">Carregando configuração…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">{errorText(q.error as Error)}</p>;
  if (!cfg) return null;
  const label = (k: string) => segments.find((s) => s.key === k)?.label ?? k;
  const modLabel = (k: string) => modules.find((m) => m.key === k)?.label ?? MODULE_BY_KEY[k]?.label ?? k;
  const reasonOk = reason.trim().length >= 5;
  const override = (k: string) => cfg.overrides.find((o) => o.key === k);
  const optional = modules.filter((m) => !m.is_core);

  return (
    <div className="space-y-6" data-tour="sa-tenant-panel">
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="outline">Plano: {cfg.plan ?? "sem assinatura"}</Badge>
        <Badge variant={cfg.primary_segment ? "default" : "secondary"}>{cfg.primary_segment ? `Principal: ${label(cfg.primary_segment)}` : "Modo legado (sem segmento)"}</Badge>
        {cfg.secondary_segments.map((s) => <Badge key={s} variant="secondary">{label(s)}</Badge>)}
      </div>

      <section aria-labelledby="sa-seg-title" className="space-y-3 rounded-xl border p-4">
        <h4 id="sa-seg-title" className="font-semibold">Segmentos da empresa</h4>
        <div className="space-y-1 max-w-sm">
          <Label htmlFor="sa-primary">Segmento principal</Label>
          <select id="sa-primary" className="block w-full rounded-md border bg-background px-3 py-2 text-sm" value={curPrimary}
            onChange={(e) => { setPrimary(e.target.value); setSecondary(curSecondary.filter((s) => s !== e.target.value)); }}>
            <option value="">Escolha…</option>
            {segments.filter((s) => s.is_active).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Segmentos adicionais (até 5)</legend>
          <div className="grid gap-1 sm:grid-cols-3">
            {segments.filter((s) => s.is_active && s.key !== curPrimary).map((s) => {
              const on = curSecondary.includes(s.key);
              return (
                <label key={s.key} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={on} disabled={!on && curSecondary.length >= 5}
                    onChange={() => setSecondary(on ? curSecondary.filter((x) => x !== s.key) : [...curSecondary, s.key])} />
                  {s.label}{s.regulated && <span className="text-xs text-muted-foreground">(saúde)</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
        {preview.data && (
          <div className="rounded-lg bg-muted p-3 text-sm" aria-live="polite">
            <p><strong>Liga:</strong> {preview.data.turn_on.map(modLabel).join(", ") || "nada"}</p>
            <p><strong>Desliga (só novas operações; histórico fica):</strong> {preview.data.turn_off.map(modLabel).join(", ") || "nada"}</p>
          </div>
        )}
        <ReasonField id="sa-reason-seg" value={reason} onChange={setReason} />
        <Button disabled={!curPrimary || !reasonOk || saveSegments.isPending} onClick={() => saveSegments.mutate()}>Salvar segmentos</Button>
      </section>

      <section aria-labelledby="sa-mod-title" className="space-y-3 rounded-xl border p-4">
        <h4 id="sa-mod-title" className="font-semibold">Módulos</h4>
        <p className="text-sm text-muted-foreground">Liberar ou suspender exige o motivo acima. Suspender bloqueia novas operações; registros antigos continuam visíveis para a empresa.</p>
        <ul className="divide-y text-sm">
          {optional.map((m) => {
            const active = cfg.active_modules.includes(m.key), o = override(m.key);
            const usable = m.status === "available" || m.status === "beta";
            return (
              <li key={m.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong>{m.label}</strong> <Badge variant={active ? "default" : "outline"}>{active ? "Ativo" : "Inativo"}</Badge>{" "}
                  {!usable && <Badge variant="secondary">{STATUS[m.status]}</Badge>}
                  {o && <span className="text-xs text-muted-foreground"> · {o.enabled ? (o.platform ? "liberado pela plataforma" : "ligado pela empresa") : "suspenso"}</span>}
                </span>
                <span className="flex gap-2">
                  {usable && !active && <Button size="sm" variant="outline" disabled={!reasonOk || setModule.isPending} onClick={() => setModule.mutate({ module: m.key, enabled: true })}>Liberar</Button>}
                  {active && <Button size="sm" variant="outline" disabled={!reasonOk || setModule.isPending} onClick={() => setModule.mutate({ module: m.key, enabled: false })}>Suspender</Button>}
                  {o && <Button size="sm" variant="ghost" disabled={!reasonOk || setModule.isPending} onClick={() => setModule.mutate({ module: m.key, enabled: null })}>Padrão do segmento</Button>}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <details className="rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold">Histórico de alterações ({cfg.history.length})</summary>
        {cfg.history.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhuma alteração registrada.</p> : (
          <ol className="mt-2 divide-y text-sm" aria-label="Histórico de configuração">
            {cfg.history.map((h, i) => (
              <li key={`${h.created_at}-${i}`} className="py-2 break-words">
                <time dateTime={h.created_at}>{new Date(h.created_at).toLocaleString("pt-BR")}</time> · {h.actor_role === "super_admin" ? "Super Admin" : "Empresa"} ·{" "}
                {h.action === "set_segments" ? `Segmentos (principal: ${label(h.segment_key ?? "")})` : `Módulo ${modLabel(h.module_key ?? "")}`} — {h.reason}
              </li>
            ))}
          </ol>
        )}
      </details>
    </div>
  );
}

/** Edição de um segmento do catálogo (cria quando a chave é nova). */
function SegmentEditor({ seg, modules, current, onDone }: { seg?: SegmentRow; modules: ModuleRow[]; current: string[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ key: seg?.key ?? "", label: seg?.label ?? "", description: seg?.description ?? "", icon: seg?.icon ?? "Briefcase",
    family: seg?.family ?? "business", is_active: seg?.is_active ?? true, sort_order: seg?.sort_order ?? 100 });
  const [mods, setMods] = useState<string[]>(current);
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () => rpc("sa_upsert_segment", { p_key: f.key.trim(), p_label: f.label, p_description: f.description, p_icon: f.icon, p_family: f.family,
      p_is_active: f.is_active, p_sort_order: f.sort_order, p_modules: mods, p_config: null, p_reason: reason }),
    onSuccess: () => { toast.success("Segmento salvo. Empresas existentes mantêm a configuração que já receberam."); void qc.invalidateQueries({ queryKey: ["sa-catalog"] }); onDone(); },
    onError: (e: Error) => toast.error(errorText(e)),
  });
  return (
    <form className="space-y-3 rounded-xl border p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label={seg ? `Editar ${seg.label}` : "Novo segmento"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="seg-key">Identificador</Label><Input id="seg-key" value={f.key} disabled={!!seg} onChange={(e) => setF({ ...f, key: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="seg-label">Nome</Label><Input id="seg-label" value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="seg-family">Categoria</Label>
          <select id="seg-family" className="block w-full rounded-md border bg-background px-3 py-2 text-sm" value={f.family} onChange={(e) => setF({ ...f, family: e.target.value })}>
            {["dental", "health", "beauty", "pet", "fitness", "auto", "business"].map((x) => <option key={x} value={x}>{x}</option>)}
          </select></div>
        <div className="space-y-1"><Label htmlFor="seg-icon">Ícone (Lucide)</Label><Input id="seg-icon" value={f.icon} maxLength={40} onChange={(e) => setF({ ...f, icon: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="seg-order">Ordem</Label><Input id="seg-order" type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></div>
        <label className="flex items-center gap-2 text-sm self-end"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />Ativo no cadastro</label>
      </div>
      <div className="space-y-1"><Label htmlFor="seg-desc">Descrição</Label><Textarea id="seg-desc" maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <fieldset><legend className="text-sm font-medium">Módulos sugeridos</legend>
        <div className="grid gap-1 sm:grid-cols-3">{modules.filter((m) => !m.is_core).map((m) => (
          <label key={m.key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={mods.includes(m.key)} onChange={() => setMods(mods.includes(m.key) ? mods.filter((x) => x !== m.key) : [...mods, m.key])} />
            {m.label}{m.status !== "available" && m.status !== "beta" && <span className="text-xs text-muted-foreground">({STATUS[m.status]})</span>}
          </label>))}</div>
      </fieldset>
      <ReasonField id="seg-reason" value={reason} onChange={setReason} />
      <div className="flex gap-2">
        <Button type="submit" disabled={reason.trim().length < 5 || save.isPending}>Salvar segmento</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button>
      </div>
    </form>
  );
}

/** Uso e disponibilidade de um módulo. */
function ModuleCard({ m }: { m: ModuleRow }) {
  const [open, setOpen] = useState(false);
  const usage = useQuery({ queryKey: ["sa-module-usage", m.key], enabled: open, queryFn: () => rpc<GovernanceSalon[]>("sa_module_usage", { p_module: m.key }) });
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{m.label}</strong><Badge variant="outline">{STATUS[m.status]}</Badge>
        {m.is_core && <Badge variant="secondary">Núcleo</Badge>}{m.sensitive && <Badge variant="destructive">Dado sensível</Badge>}
        <span className="text-xs text-muted-foreground">Planos: {m.plans?.length ? m.plans.join(", ") : "todos"} · v{m.version}</span>
        <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>Empresas que usam</Button>
      </div>
      <p className="text-muted-foreground">{m.description}</p>
      {open && (usage.isLoading ? <p role="status">Carregando…</p> : <p>{(usage.data ?? []).map((s) => s.name).join(", ") || "Nenhuma empresa."}</p>)}
    </li>
  );
}

export function SegmentGovernance({ salons }: { salons: GovernanceSalon[] }) {
  const cat = useCatalog();
  const [salonId, setSalonId] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const filtered = useMemo(() => salons.filter((s) => s.name.toLowerCase().includes(search.toLowerCase())).slice(0, 50), [salons, search]);
  if (cat.isLoading) return <p role="status">Carregando catálogo…</p>;
  if (cat.isError || !cat.data) return <p role="alert" className="text-sm text-destructive">Catálogo indisponível. A migration de segmentos precisa estar aplicada.</p>;
  const { segments, modules, bySegment } = cat.data;
  const salon = salons.find((s) => s.id === salonId);
  return (
    <div className="space-y-4" data-tour="sa-governance">
      <div><h3 className="text-lg font-semibold">Gestão de segmentos e módulos</h3>
        <p className="text-sm text-muted-foreground">Toda alteração exige motivo e fica no histórico. Nada é apagado: cadastros, atendimentos e pagamentos permanecem. O Super Admin não acessa registros clínicos por aqui.</p></div>
      <Tabs defaultValue="empresas">
        <TabsList><TabsTrigger value="empresas">Empresas</TabsTrigger><TabsTrigger value="segmentos">Segmentos</TabsTrigger><TabsTrigger value="modulos">Módulos</TabsTrigger></TabsList>
        <TabsContent value="empresas" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 max-w-2xl">
            <div className="space-y-1"><Label htmlFor="sa-salon-search">Buscar empresa</Label><Input id="sa-salon-search" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="sa-salon">Empresa</Label>
              <select id="sa-salon" className="block w-full rounded-md border bg-background px-3 py-2 text-sm" value={salonId} onChange={(e) => setSalonId(e.target.value)}>
                <option value="">Escolha…</option>{filtered.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></div>
          </div>
          {salon ? <TenantPanel key={salon.id} salon={salon} segments={segments} modules={modules} /> : <p className="text-sm text-muted-foreground">Escolha uma empresa para ver segmentos, módulos e histórico.</p>}
        </TabsContent>
        <TabsContent value="segmentos" className="space-y-3">
          {editing === "__new" ? <SegmentEditor modules={modules} current={[]} onDone={() => setEditing(null)} />
            : <Button variant="outline" onClick={() => setEditing("__new")}>Novo segmento</Button>}
          <ul className="divide-y">
            {segments.map((s) => (
              <li key={s.key} className="py-2">
                {editing === s.key ? <SegmentEditor seg={s} modules={modules} current={bySegment[s.key] ?? []} onDone={() => setEditing(null)} /> : (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <strong>{s.label}</strong>{!s.is_active && <Badge variant="secondary">Inativo</Badge>}{s.regulated && <Badge variant="outline">Saúde</Badge>}
                    <span className="text-xs text-muted-foreground">v{s.version} · {(bySegment[s.key] ?? []).length} módulos</span>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s.key)}>Editar</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="modulos">
          <p className="text-sm text-muted-foreground">Módulos clínicos (restritos) só mudam de estado após revisão regulatória. Módulo sem telas implementadas fica "planejado".</p>
          <ul className="divide-y">{modules.map((m) => <ModuleCard key={m.key} m={m} />)}</ul>
        </TabsContent>
      </Tabs>
    </div>
  );
}


