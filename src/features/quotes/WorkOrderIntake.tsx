import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Camera, ClipboardCheck, Plus, Trash2, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";

/** Entrada da OS (migration 20261202003000): checklist congelado, fotos privadas e quem pode retirar. */
interface Template { id: string; name: string; asset_kind: string | null; items: { label: string; kind: "check" | "text" }[]; version: number }
interface IntakeData {
  intake: { template_name: string; answers: { label: string; kind: string; value: boolean | string }[]; notes: string | null; client_ack_name: string | null; created_at: string } | null;
  photos: { id: string; stage: string; path: string; caption: string | null; at: string }[];
  pickup_people: { name: string; document_last4: string | null }[];
}
const ERRORS: Record<string, string> = {
  intake_exists: "A entrada desta ordem já foi registrada.", invalid_answers: "Responda todos os itens do checklist.", invalid_template: "Revise o nome e os itens do modelo.",
  invalid_photo: "Envie foto JPG, PNG ou WEBP.", too_many_photos: "Limite de 40 fotos por ordem.", invalid_people: "Informe nomes completos (até 5 pessoas).",
  work_order_locked: "Esta ordem já foi encerrada.", forbidden: "Somente o dono e administradores criam modelos.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function TemplateEditor({ salonId, onDone }: { salonId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("Entrada");
  const [items, setItems] = useState<{ label: string; kind: "check" | "text" }[]>([{ label: "", kind: "check" }]);
  const save = useMutation({ mutationFn: () => rpc("wo_save_template", { p_salon: salonId, p_template: null, p_name: name, p_asset_kind: null, p_items: items }),
    onSuccess: () => { toast.success("Modelo de checklist salvo."); void qc.invalidateQueries({ queryKey: ["wo-templates", salonId] }); onDone(); },
    onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <form aria-label="Novo modelo de checklist" className="space-y-2 rounded-lg border p-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="space-y-1"><Label htmlFor="tpl-name">Nome do modelo</Label><Input id="tpl-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
      {items.map((it, n) => (
        <div key={n} className="grid grid-cols-[1fr_9rem_auto] gap-2">
          <Input aria-label={`Item ${n + 1} do checklist`} maxLength={120} value={it.label} onChange={(e) => setItems(items.map((x, j) => (j === n ? { ...x, label: e.target.value } : x)))} placeholder="Ex.: Riscos na lataria" />
          <select aria-label={`Tipo do item ${n + 1}`} className="h-10 rounded-md border bg-background px-2 text-sm" value={it.kind} onChange={(e) => setItems(items.map((x, j) => (j === n ? { ...x, kind: e.target.value as "check" | "text" } : x)))}>
            <option value="check">Sim/Não</option><option value="text">Anotação</option></select>
          {items.length > 1 ? <Button type="button" variant="ghost" size="icon" aria-label={`Remover item ${n + 1} do checklist`} onClick={() => setItems(items.filter((_, j) => j !== n))}><Trash2 aria-hidden /></Button> : <span />}
        </div>))}
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => setItems([...items, { label: "", kind: "check" }])}><Plus aria-hidden />Item</Button>
        <Button type="submit" size="sm" disabled={name.trim().length < 2 || items.some((i) => !i.label.trim()) || save.isPending}>Salvar modelo</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

export function WorkOrderIntake({ salonId, woId, closed, isManager }: { salonId: string; woId: string; closed: boolean; isManager: boolean }) {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ["wo-intake", salonId, woId] });
  const q = useQuery({ queryKey: ["wo-intake", salonId, woId], queryFn: () => rpc<IntakeData>("wo_intake_get", { p_salon: salonId, p_wo: woId }) });
  const tpl = useQuery({ queryKey: ["wo-templates", salonId], queryFn: () => rpc<Template[]>("wo_list_templates", { p_salon: salonId }) });
  const [newTpl, setNewTpl] = useState(false);
  const [chosen, setChosen] = useState("");
  const [answers, setAnswers] = useState<(boolean | string)[]>([]);
  const [notes, setNotes] = useState(""); const [ack, setAck] = useState("");
  const [people, setPeople] = useState<string | null>(null);
  const t = tpl.data?.find((x) => x.id === chosen);
  const record = useMutation({ mutationFn: () => rpc("wo_record_intake", { p_salon: salonId, p_wo: woId, p_template: chosen,
      p_answers: t!.items.map((it, n) => ({ value: answers[n] ?? (it.kind === "check" ? false : "") })), p_notes: notes || null, p_client_ack: ack || null }),
    onSuccess: () => { toast.success("Entrada registrada."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const ext = (file.name.split(".").pop() ?? "").toLowerCase();
      const r = await rpc<{ path: string; bucket: string }>("wo_reserve_photo", { p_salon: salonId, p_wo: woId, p_stage: q.data?.intake ? "progress" : "intake", p_ext: ext, p_caption: null });
      const up = await supabase.storage.from(r.bucket).upload(r.path, file, { contentType: file.type, upsert: false });
      if (up.error) throw new Error(up.error.message);
    },
    onSuccess: () => { toast.success("Foto enviada."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const savePeople = useMutation({ mutationFn: () => rpc("wo_set_pickup_people", { p_salon: salonId, p_wo: woId,
      p_people: (people ?? "").split("\n").map((s) => s.trim()).filter(Boolean).map((name) => ({ name })) }),
    onSuccess: () => { toast.success("Autorizados atualizados."); setPeople(null); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const d = q.data;
  if (!d) return null;
  return (
    <section className="space-y-3 border-t pt-3" aria-label="Entrada e retirada">
      <h3 className="flex items-center gap-2 text-sm font-medium"><ClipboardCheck aria-hidden className="h-4 w-4" />Checklist de entrada</h3>
      {d.intake ? (
        <div className="space-y-1 text-sm" data-testid="intake-recorded">
          <p className="text-muted-foreground">{d.intake.template_name} · {format(parseISO(d.intake.created_at), "dd/MM/yyyy HH:mm")}{d.intake.client_ack_name ? ` · conferido com ${d.intake.client_ack_name}` : ""}</p>
          <ul>{d.intake.answers.map((a, n) => <li key={n}>{a.label}: <strong>{a.kind === "check" ? (a.value ? "Sim" : "Não") : String(a.value) || "—"}</strong></li>)}</ul>
          {d.intake.notes && <p>Observações: {d.intake.notes}</p>}
        </div>
      ) : closed ? <p className="text-sm text-muted-foreground">Sem checklist de entrada.</p> : (
        <div className="space-y-2">
          {newTpl ? <TemplateEditor salonId={salonId} onDone={() => setNewTpl(false)} /> : (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-48 flex-1 space-y-1"><Label htmlFor="intake-tpl">Modelo</Label>
                <select id="intake-tpl" className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={chosen} onChange={(e) => { setChosen(e.target.value); setAnswers([]); }}>
                  <option value="">Escolha o checklist</option>{(tpl.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              {isManager && <Button type="button" variant="outline" size="sm" onClick={() => setNewTpl(true)}><Plus aria-hidden />Novo modelo</Button>}
            </div>)}
          {t && <form aria-label="Registrar entrada" className="space-y-2" onSubmit={(e) => { e.preventDefault(); record.mutate(); }}>
            {t.items.map((it, n) => it.kind === "check"
              ? <label key={n} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={answers[n] === true}
                  onChange={(e) => { const a = [...answers]; a[n] = e.target.checked; setAnswers(a); }} />{it.label}</label>
              : <div key={n} className="space-y-1"><Label htmlFor={`ans-${n}`}>{it.label}</Label><Input id={`ans-${n}`} maxLength={500} value={String(answers[n] ?? "")}
                  onChange={(e) => { const a = [...answers]; a[n] = e.target.value; setAnswers(a); }} /></div>)}
            <div className="space-y-1"><Label htmlFor="intake-notes">Observações</Label><Input id="intake-notes" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="intake-ack">Conferido com (nome do cliente, opcional)</Label><Input id="intake-ack" maxLength={160} value={ack} onChange={(e) => setAck(e.target.value)} /></div>
            <Button type="submit" size="sm" disabled={record.isPending}>Registrar entrada</Button>
          </form>}
        </div>)}

      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-medium"><Camera aria-hidden className="h-4 w-4" />Fotos privadas ({d.photos.length})</span>
        {!closed && <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
          Adicionar foto<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Adicionar foto"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ""; }} /></label>}
      </div>
      {d.photos.length > 0 && <p className="text-xs text-muted-foreground">Visíveis só para a equipe. {d.photos.map((p) => format(parseISO(p.at), "dd/MM HH:mm")).join(" · ")}</p>}

      <div className="space-y-1">
        <p className="flex items-center gap-2 text-sm font-medium"><UserCheck aria-hidden className="h-4 w-4" />Quem pode retirar</p>
        <p className="text-sm text-muted-foreground" data-testid="pickup-people">{d.pickup_people.length ? `Titular e ${d.pickup_people.map((p) => p.name).join(", ")}` : "Qualquer pessoa informada na entrega (sem lista)."}</p>
        {!closed && (people === null
          ? <Button type="button" size="sm" variant="outline" onClick={() => setPeople(d.pickup_people.map((p) => p.name).join("\n"))}>Definir autorizados</Button>
          : <div className="space-y-2"><Label htmlFor="pickup-list">Nomes completos (um por linha, até 5)</Label>
              <textarea id="pickup-list" rows={3} className="block w-full rounded-md border bg-background px-3 py-2 text-sm" value={people} onChange={(e) => setPeople(e.target.value)} />
              <div className="flex gap-2"><Button type="button" size="sm" disabled={savePeople.isPending} onClick={() => savePeople.mutate()}>Salvar autorizados</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPeople(null)}>Cancelar</Button></div></div>)}
      </div>
    </section>
  );
}
