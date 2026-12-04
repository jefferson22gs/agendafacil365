import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Plus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { cnpjFormat, cnpjIsValid, cnpjNormalize } from "./cnpj";

// Empresas clientes (20261202002300). RLS e gatilhos decidem salão, CNPJ e papéis; papel comercial não concede acesso.
type Role = "contracting" | "attended" | "operational_contact" | "billing_contact";
interface Company { id: string; salon_id: string; legal_name: string; trade_name: string | null; cnpj: string | null; email: string | null; phone: string | null }
interface Link { id: string; company_id: string; client_id: string; role: Role; starts_on: string; ends_on: string | null }
type Res<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
interface Q<T> extends Res<T[]> { select(c?: string): Q<T>; eq(k: string, v: unknown): Q<T>; is(k: string, v: unknown): Q<T>; order(k: string): Q<T>; insert(v: Partial<T>): Q<T>; update(v: Partial<T>): Q<T> }
const table = <T,>(name: string) => (supabase as unknown as { from(t: string): Q<T> }).from(name);
const must = async <T,>(p: Res<T>) => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data as T; };

const ROLE: Record<Role, string> = { contracting: "Contratante", attended: "Pessoa atendida", operational_contact: "Contato operacional", billing_contact: "Contato financeiro" };
const errorText = (m = "") =>
  /invalid_cnpj|cnpj/.test(m) ? "CNPJ inválido. Confira os dígitos verificadores."
  : /duplicate key/.test(m) ? "Já existe esse cadastro (CNPJ ou papel ativo repetido)."
  : /row-level security|permission/.test(m) ? "Sem permissão, ou o CRM não está ativo." : "Não foi possível salvar. Tente de novo.";

export function Companies({ salonId, clients }: { salonId: string; clients: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ legal_name: string; trade_name: string; cnpj: string; email: string } | null>(null);
  const [linking, setLinking] = useState<{ company: Company; client: string; role: Role } | null>(null);
  const q = useQuery({
    queryKey: ["crm-companies", salonId],
    queryFn: async () => {
      const [companies, links] = await Promise.all([
        must(table<Company>("crm_companies").select("*").eq("salon_id", salonId).order("legal_name")),
        must(table<Link>("crm_company_people").select("*").eq("salon_id", salonId).is("ends_on", null)),
      ]);
      return { companies, links };
    },
  });
  const name = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["crm-companies", salonId] });
  const fail = (e: Error) => toast.error(errorText(e.message));
  const add = useMutation({
    mutationFn: async (f: NonNullable<typeof form>) => must(table<Company>("crm_companies").insert({
      salon_id: salonId, legal_name: f.legal_name.trim(), trade_name: f.trade_name.trim() || null, cnpj: f.cnpj.trim() ? cnpjNormalize(f.cnpj) : null, email: f.email.trim() || null,
    })),
    onSuccess: () => { toast.success("Empresa cadastrada."); setForm(null); refresh(); }, onError: fail,
  });
  const link = useMutation({
    mutationFn: async (l: NonNullable<typeof linking>) => must(table<Link>("crm_company_people").insert({ salon_id: salonId, company_id: l.company.id, client_id: l.client, role: l.role } as Partial<Link> & { salon_id: string })),
    onSuccess: () => { toast.success("Pessoa ligada à empresa."); setLinking(null); refresh(); }, onError: fail,
  });
  const end = useMutation({
    mutationFn: async (id: string) => must(table<Link>("crm_company_people").update({ ends_on: new Date().toISOString().slice(0, 10) }).eq("id", id)),
    onSuccess: () => { toast.success("Vínculo encerrado (fica no histórico)."); refresh(); }, onError: fail,
  });
  const cnpjTyped = form ? cnpjNormalize(form.cnpj) : "";
  const cnpjBad = !!form && !!form.cnpj.trim() && (cnpjTyped.length === 14 ? !cnpjIsValid(cnpjTyped) : true);

  return (
    <section className="space-y-4" data-tour="crm-companies" aria-labelledby="crm-co-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="crm-co-title" className="flex items-center gap-2 font-semibold"><Building2 className="h-4 w-4" aria-hidden />Empresas clientes</h3>
          <p className="text-sm text-muted-foreground">Pessoa jurídica que contrata seus serviços. Aceita CNPJ numérico e o novo CNPJ com letras.</p>
        </div>
        <Button size="sm" onClick={() => setForm({ legal_name: "", trade_name: "", cnpj: "", email: "" })}><Plus className="mr-1 h-4 w-4" aria-hidden />Nova empresa</Button>
      </div>
      {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">Carregando…</p>
      : q.isError ? <p className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
      : (q.data?.companies ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma empresa cadastrada.</p>
      : (
        <ul className="space-y-2" aria-label="Empresas">
          {q.data!.companies.map((c) => {
            const people = q.data!.links.filter((l) => l.company_id === c.id);
            return (
              <li key={c.id} className="space-y-2 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><strong>{c.trade_name || c.legal_name}</strong>{c.trade_name && <span className="text-muted-foreground"> · {c.legal_name}</span>}</span>
                  {c.cnpj && <span className="font-mono text-muted-foreground">{cnpjFormat(c.cnpj)}</span>}
                </div>
                {people.length > 0 && (
                  <ul className="flex flex-wrap gap-2" aria-label={`Pessoas de ${c.legal_name}`}>
                    {people.map((p) => (
                      <li key={p.id}><Badge variant="secondary" className="gap-1">{name.get(p.client_id) ?? "Cliente"} · {ROLE[p.role]}
                        <button type="button" className="ml-1 underline" aria-label={`Encerrar vínculo de ${name.get(p.client_id) ?? "cliente"}`} onClick={() => end.mutate(p.id)}>encerrar</button></Badge></li>
                    ))}
                  </ul>
                )}
                <Button size="sm" variant="outline" onClick={() => setLinking({ company: c, client: "", role: "attended" })}><UserPlus className="mr-1 h-4 w-4" aria-hidden />Ligar pessoa</Button>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        {form && <DialogContent>
          <DialogHeader><DialogTitle>Nova empresa</DialogTitle><DialogDescription>Conferimos o formato e os dígitos do CNPJ. Isso não confirma a situação na Receita Federal.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="co-legal">Razão social</Label><Input id="co-legal" maxLength={200} value={form.legal_name} onChange={(e) => setForm({ ...form, legal_name: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="co-trade">Nome fantasia (opcional)</Label><Input id="co-trade" maxLength={200} value={form.trade_name} onChange={(e) => setForm({ ...form, trade_name: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="co-cnpj">CNPJ (opcional)</Label>
              <Input id="co-cnpj" maxLength={18} className="font-mono uppercase" value={form.cnpj} placeholder="12.ABC.345/01DE-35" aria-invalid={cnpjBad}
                onChange={(e) => setForm({ ...form, cnpj: e.target.value })} />
              {cnpjBad && <p className="text-sm text-destructive" role="alert">CNPJ inválido. Confira os dígitos verificadores.</p>}</div>
            <div className="space-y-1"><Label htmlFor="co-email">E-mail (opcional)</Label><Input id="co-email" type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button disabled={form.legal_name.trim().length < 2 || cnpjBad || add.isPending} onClick={() => add.mutate(form)}>Cadastrar empresa</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!linking} onOpenChange={(o) => !o && setLinking(null)}>
        {linking && <DialogContent>
          <DialogHeader><DialogTitle>Ligar pessoa a {linking.company.legal_name}</DialogTitle><DialogDescription>O papel é só comercial: não dá acesso a dados da empresa nem de outras pessoas.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="co-person">Pessoa</Label>
              <Select value={linking.client} onValueChange={(v) => setLinking({ ...linking, client: v })}>
                <SelectTrigger id="co-person"><SelectValue placeholder="Escolha o cliente" /></SelectTrigger>
                <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="co-role">Papel</Label>
              <Select value={linking.role} onValueChange={(v) => setLinking({ ...linking, role: v as Role })}>
                <SelectTrigger id="co-role"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(ROLE) as Role[]).map((r) => <SelectItem key={r} value={r}>{ROLE[r]}</SelectItem>)}</SelectContent>
              </Select></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLinking(null)}>Cancelar</Button>
            <Button disabled={!linking.client || link.isPending} onClick={() => link.mutate(linking)}>Ligar</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </section>
  );
}
