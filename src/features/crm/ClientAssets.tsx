import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Car, PawPrint, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

type Kind = "pets" | "veiculos";
interface Asset { id: string; kind: Kind; label: string; detail: string }
interface Assets { pets: boolean; veiculos: boolean; assets: Asset[] }

const KIND: Record<Kind, { title: string; empty: string; label: string; detail: string; icon: typeof PawPrint }> = {
  pets: { title: "Animais", empty: "Nenhum animal cadastrado.", label: "Nome do animal", detail: "Espécie ou raça", icon: PawPrint },
  veiculos: { title: "Veículos", empty: "Nenhum veículo cadastrado.", label: "Modelo", detail: "Placa", icon: Car },
};
const errorText = (m = "") =>
  /forbidden|permission/.test(m) ? "Sem permissão para este cadastro."
  : /client_not_found/.test(m) ? "Cliente não encontrado."
  : /module_disabled/.test(m) ? "Este cadastro não está ativo."
  : /plate/.test(m) ? "Informe uma placa válida."
  : /duplicate key/.test(m) ? "Essa placa já está cadastrada."
  : /invalid_asset/.test(m) ? "Revise os campos informados." : "Não foi possível concluir. Tente de novo.";

/** Animais e veículos do cliente. Banco decide permissão, salão e módulo; RPC ausente oculta o bloco. */
export function ClientAssets({ salonId, client }: { salonId: string; client: string }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<Record<Kind, { label: string; detail: string }>>({ pets: { label: "", detail: "" }, veiculos: { label: "", detail: "" } });
  const key = ["crm-assets", salonId, client];
  const q = useQuery({
    queryKey: key, enabled: !!salonId && !!client,
    queryFn: async () => {
      const r = await callRpc<Assets>(supabase, "crm_client_assets", { p_salon: salonId, p_client: client });
      if (isMissingRpc(r.error)) return null;
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data;
    },
  });
  const add = useMutation({
    mutationFn: async (kind: Kind) => {
      const r = await callRpc<string>(supabase, "create_crm_client_asset", { p_salon: salonId, p_client: client, p_kind: kind, p_label: form[kind].label, p_detail: form[kind].detail });
      if (r.error) throw new Error(r.error.message ?? "");
      return kind;
    },
    onSuccess: (kind) => { toast.success("Cadastro adicionado."); setForm((f) => ({ ...f, [kind]: { label: "", detail: "" } })); void qc.invalidateQueries({ queryKey: key }); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  if (!q.data && !q.isError) return null;
  const kinds = q.data ? (Object.keys(KIND) as Kind[]).filter((k) => q.data?.[k]) : [];
  if (!q.isError && kinds.length === 0) return null;
  return (
    <section aria-labelledby="crm-assets-title" className="space-y-4 rounded-xl border p-4" data-tour="crm-assets">
      <h3 id="crm-assets-title" className="font-semibold">Cadastros vinculados</h3>
      {q.isError ? <p className="text-sm text-destructive">{errorText((q.error as Error).message)}</p> : kinds.map((kind) => {
        const meta = KIND[kind], Icon = meta.icon, rows = q.data!.assets.filter((a) => a.kind === kind);
        const valid = form[kind].label.trim() && form[kind].detail.trim();
        return (
          <div key={kind} className="space-y-2">
            <h4 className="flex items-center gap-2 text-sm font-medium"><Icon className="h-4 w-4" aria-hidden />{meta.title}</h4>
            {rows.length ? <ul className="space-y-1 text-sm">{rows.map((a) => <li key={a.id}><strong>{a.label}</strong> · {a.detail}</li>)}</ul>
              : <p className="text-sm text-muted-foreground">{meta.empty}</p>}
            <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (valid) add.mutate(kind); }}>
              <div className="space-y-1"><Label htmlFor={`${kind}-label`}>{meta.label}</Label>
                <Input id={`${kind}-label`} maxLength={100} value={form[kind].label} onChange={(e) => setForm({ ...form, [kind]: { ...form[kind], label: e.target.value } })} /></div>
              <div className="space-y-1"><Label htmlFor={`${kind}-detail`}>{meta.detail}</Label>
                <Input id={`${kind}-detail`} maxLength={kind === "veiculos" ? 8 : 60} value={form[kind].detail} onChange={(e) => setForm({ ...form, [kind]: { ...form[kind], detail: e.target.value } })} /></div>
              <Button type="submit" variant="outline" disabled={!valid || add.isPending}><Plus className="mr-1 h-4 w-4" aria-hidden />Adicionar</Button>
            </form>
          </div>
        );
      })}
    </section>
  );
}
