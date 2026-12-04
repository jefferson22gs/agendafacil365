import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

// RPCs de 20261202001800 (fora dos tipos gerados). Validação de tipo, opções, obrigatoriedade e salão fica no banco.
type FieldType = "text" | "number" | "date" | "boolean" | "select";
interface Field { id: string; key: string; label: string; type: FieldType; options: string[]; required: boolean; position: number; segment_key: string | null }
interface Payload { fields: Field[]; values: Record<string, unknown>; segments: { key: string; label: string }[]; writable: boolean }
interface Draft { label: string; type: FieldType; options: string; required: boolean; segment: string }

const TYPE_LABEL: Record<FieldType, string> = { text: "Texto", number: "Número", date: "Data", boolean: "Sim ou não", select: "Lista de opções" };
const ALL = "__all__", UNSET = "__unset__";
const errorText = (m = "") =>
  /required_field/.test(m) ? "Preencha os campos obrigatórios." : /invalid_field_value/.test(m) ? "Algum valor não combina com o tipo do campo."
  : /invalid_options/.test(m) ? "Informe opções diferentes entre si, uma por linha." : /duplicate key/.test(m) ? "Já existe um campo com esse nome."
  : /invalid_segment/.test(m) ? "Escolha um segmento deste estabelecimento." : /module_disabled/.test(m) ? "O CRM não está ativo."
  : /forbidden|permission/.test(m) ? "Sem permissão." : /client_not_found/.test(m) ? "Cliente não encontrado."
  : /invalid_definition|check constraint/.test(m) ? "Revise o nome do campo." : "Não foi possível salvar. Tente de novo.";
const keyOf = (label: string) => label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 40);
const toText = (f: Field, v: unknown) => v == null ? (f.type === "boolean" ? UNSET : "")
  : f.type === "boolean" ? String(v) : f.type === "number" ? String(v).replace(".", ",") : String(v);
const toValue = (f: Field, s: string): unknown => {
  if (s === "" || s === UNSET) return null;
  if (f.type === "number") { const n = Number(s.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : s; } // banco recusa não numérico
  if (f.type === "boolean") return s === "true";
  return f.type === "text" ? s.trim() || null : s;
};

/** Informações adicionais do cliente: campos do salão (e dos segmentos dele), definidos só pelo dono. */
export function CustomFields({ salonId, client, isOwner }: { salonId: string; client: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const queryKey = ["crm-custom-fields", salonId, client];
  const q = useQuery({
    queryKey, enabled: !!salonId && !!client,
    queryFn: async () => {
      const r = await callRpc<Payload>(supabase, "crm_get_custom_fields", { p_salon: salonId, p_client: client });
      if (isMissingRpc(r.error)) return null; // migration ainda não aplicada: bloco some
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data;
    },
  });
  const fields = useMemo(() => q.data?.fields ?? [], [q.data]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => { setForm(Object.fromEntries(fields.map((f) => [f.id, toText(f, q.data?.values[f.id])]))); }, [fields, q.data]);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["crm-custom-fields", salonId] });

  const save = useMutation({
    mutationFn: async () => {
      const r = await callRpc(supabase, "crm_save_custom_fields", { p_salon: salonId, p_client: client,
        p_values: Object.fromEntries(fields.map((f) => [f.id, toValue(f, form[f.id] ?? "")])) });
      if (r.error) throw new Error(r.error.message ?? "");
    },
    onSuccess: () => { toast.success("Informações salvas."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const define = useMutation({
    mutationFn: async (d: Draft) => {
      const key = keyOf(d.label);
      if (!key) throw new Error("invalid_definition");
      const r = await callRpc(supabase, "crm_define_custom_field", { p_salon: salonId, p_key: key, p_label: d.label.trim(), p_type: d.type,
        p_options: d.type === "select" ? d.options.split("\n").map((o) => o.trim()).filter(Boolean) : [],
        p_required: d.required, p_position: fields.length, p_segment: d.segment === ALL ? null : d.segment });
      if (r.error) throw new Error(r.error.message ?? "");
    },
    onSuccess: () => { toast.success("Campo criado."); setDraft(null); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)),
  });

  if (!client || q.data === null) return null;
  const writable = !!q.data?.writable;
  const segLabel = (k: string | null) => q.data?.segments.find((s) => s.key === k)?.label;
  return (
    <section aria-labelledby="crm-cf-title" className="space-y-3 rounded-xl border p-4" data-tour="crm-custom-fields">
      <div className="flex items-center justify-between gap-2">
        <h3 id="crm-cf-title" className="flex items-center gap-2 font-semibold"><SlidersHorizontal className="h-4 w-4" aria-hidden />Informações adicionais</h3>
        {isOwner && writable && <Button size="sm" variant="outline" onClick={() => setDraft({ label: "", type: "text", options: "", required: false, segment: ALL })}>
          <Plus className="mr-1 h-4 w-4" aria-hidden />Novo campo</Button>}
      </div>
      {q.isLoading ? <p className="text-sm text-muted-foreground" role="status">Carregando…</p>
      : q.isError ? <p className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
      : fields.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum campo personalizado{isOwner ? ". Crie campos como “Como conheceu” ou “Preferência de contato”." : "."}</p>
      : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => {
              const id = `cf-${f.id}`, v = form[f.id] ?? "", set = (s: string) => setForm((p) => ({ ...p, [f.id]: s }));
              const label = <Label htmlFor={id}>{f.label}{f.required && <span aria-hidden className="text-destructive"> *</span>}
                {f.segment_key && <span className="ml-1 text-xs text-muted-foreground">({segLabel(f.segment_key) ?? "segmento"})</span>}</Label>;
              return (
                <div key={f.id} className="space-y-1">
                  {label}
                  {f.type === "select" || f.type === "boolean" ? (
                    <Select value={v || UNSET} onValueChange={set} disabled={!writable}>
                      <SelectTrigger id={id} aria-label={f.label} aria-required={f.required}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNSET}>Não informado</SelectItem>
                        {(f.type === "boolean" ? [["true", "Sim"], ["false", "Não"]] : f.options.map((o) => [o, o])).map(([val, txt]) => <SelectItem key={val} value={val}>{txt}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input id={id} value={v} onChange={(e) => set(e.target.value)} disabled={!writable} required={f.required} aria-required={f.required}
                      type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} maxLength={f.type === "text" ? 1000 : undefined} />
                  )}
                </div>
              );
            })}
          </div>
          {writable && <div className="flex justify-end"><Button type="submit" size="sm" disabled={save.isPending}>Salvar informações</Button></div>}
        </form>
      )}
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        {draft && <DialogContent>
          <DialogHeader><DialogTitle>Novo campo</DialogTitle><DialogDescription>O campo aparece na ficha de todos os clientes. Tipo e opções não mudam depois de criado.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="cf-label">Nome do campo</Label>
              <Input id="cf-label" value={draft.label} maxLength={80} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="cf-type">Tipo</Label>
              <Select value={draft.type} onValueChange={(v) => setDraft({ ...draft, type: v as FieldType })}>
                <SelectTrigger id="cf-type" aria-label="Tipo"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(TYPE_LABEL) as FieldType[]).map((t) => <SelectItem key={t} value={t}>{TYPE_LABEL[t]}</SelectItem>)}</SelectContent>
              </Select></div>
            {draft.type === "select" && <div className="space-y-1"><Label htmlFor="cf-options">Opções (uma por linha)</Label>
              <Textarea id="cf-options" rows={4} value={draft.options} onChange={(e) => setDraft({ ...draft, options: e.target.value })} /></div>}
            {(q.data?.segments.length ?? 0) > 0 && <div className="space-y-1"><Label htmlFor="cf-segment">Vale para</Label>
              <Select value={draft.segment} onValueChange={(v) => setDraft({ ...draft, segment: v })}>
                <SelectTrigger id="cf-segment" aria-label="Vale para"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ALL}>Todos os segmentos</SelectItem>
                  {q.data!.segments.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}</SelectContent>
              </Select></div>}
            <div className="flex items-center justify-between"><Label htmlFor="cf-required">Obrigatório ao salvar a ficha</Label>
              <Switch id="cf-required" checked={draft.required} onCheckedChange={(v) => setDraft({ ...draft, required: v })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>Cancelar</Button>
            <Button disabled={!keyOf(draft.label) || define.isPending} onClick={() => define.mutate(draft)}>Criar campo</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </section>
  );
}
