import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";
import {
  FIELDS, FIELD_LABEL, REASON_TEXT, STATUS_LABEL, buildRows, chunks, countBy, detectMapping, errorText, mergePreview, payload, readImportFile, selectable,
  type ImportTable, type Mapping, type PreviewItem, type ServerResult, type Status,
} from "./parse";

// RPCs de 20261202001900_crm_import.sql (fora dos tipos gerados). Banco classifica e grava; aqui só lê o arquivo e mostra.
type Summary = { created: number; updated: number; skipped: number; invalid: number; results: { row: number; status: string; reason: string | null; client_id: string | null }[] };

const BADGE: Record<Status, NonNullable<BadgeProps["variant"]>> = {
  new: "success", existing: "secondary", ambiguous: "warning", conflict: "warning", duplicate_in_file: "warning", invalid: "danger",
};
const NONE = "__none__";

/** Importação de clientes (CSV, XLSX, VCF): arquivo → colunas → prévia (sem gravar) → confirmação. */
export function CrmImport({ salonId, isOwner }: { salonId: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [table, setTable] = useState<ImportTable | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [items, setItems] = useState<PreviewItem[] | null>(null);
  const [fillExisting, setFillExisting] = useState(false);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [asking, setAsking] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const reset = () => { setTable(null); setMapping(null); setItems(null); setFilter("all"); setFillExisting(false); setSummary(null); };

  async function onFile(file?: File) {
    if (!file) return;
    setBusy(true); reset();
    try {
      const t = await readImportFile(file.name, new Uint8Array(await file.arrayBuffer()));
      setTable(t); setMapping(detectMapping(t.headers));
    } catch (e) { toast.error(e instanceof Error ? e.message : "Arquivo inválido."); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  async function makePreview() {
    if (!table || !mapping) return;
    setBusy(true); setSummary(null);
    try {
      const rows = buildRows(table, mapping);
      const valid = rows.filter((r) => !r.localReason);
      const server: ServerResult[] = [];
      for (const part of chunks(valid)) {
        const { data, error } = await callRpc<ServerResult[]>(supabase, "crm_import_preview", { p_salon: salonId, p_rows: part.map(payload) });
        if (error) { if (isMissingRpc(error)) { setUnavailable(true); return; } throw new Error(error.message ?? ""); }
        server.push(...(data ?? []));
      }
      setItems(mergePreview(rows, server)); setFilter("all");
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      toast.error(/^Escolha/.test(m) ? m : errorText(m));
    } finally { setBusy(false); }
  }

  const chosen = useMemo(() => (items ?? []).filter((i) => i.selected && selectable(i, fillExisting)), [items, fillExisting]);

  async function confirmImport() {
    if (!table || !chosen.length) return;
    setAsking(false); setBusy(true);
    const total = { created: 0, updated: 0, skipped: 0, invalid: 0 };
    const outcome = new Map<number, string>();
    try {
      for (const part of chunks(chosen)) {
        const { data, error } = await callRpc<Summary>(supabase, "crm_import_clients", {
          p_salon: salonId, p_rows: part.map(payload), p_fill_existing: fillExisting, p_source: table.source, p_file_name: table.fileName,
        });
        if (error || !data) throw new Error(error?.message ?? "");
        total.created += data.created; total.updated += data.updated; total.skipped += data.skipped; total.invalid += data.invalid;
        for (const r of data.results) outcome.set(r.row, r.status);
      }
      setSummary(`${total.created} clientes criados · ${total.updated} completados · ${total.skipped + total.invalid} sem alteração.`);
      setItems((prev) => (prev ?? []).map((i) => {
        const st = outcome.get(i.row);
        return st === "created" || st === "updated" || st === "unchanged" || st === "skipped"
          ? { ...i, status: "existing", reason: st === "skipped" ? "already_exists" : null, selected: false } : i;
      }));
      toast.success("Importação concluída.");
      void qc.invalidateQueries({ queryKey: ["crm", salonId] });
    } catch (e) { toast.error(errorText(e instanceof Error ? e.message : "")); }
    finally { setBusy(false); }
  }

  if (!isOwner) {
    return <section className="rounded-xl border p-4 text-sm text-muted-foreground" data-tour="crm-import">Só quem administra o estabelecimento importa clientes.</section>;
  }
  if (unavailable) {
    return <section className="rounded-xl border p-4 text-sm text-muted-foreground" data-tour="crm-import">A importação de clientes chega em breve neste estabelecimento.</section>;
  }

  const counts = items ? countBy(items) : null;
  const shown = (items ?? []).filter((i) => filter === "all" || i.status === filter);
  const setSel = (rows: number[] | "none" | "new", value?: boolean) => setItems((prev) => (prev ?? []).map((i) =>
    rows === "none" ? { ...i, selected: false }
    : rows === "new" ? { ...i, selected: i.status === "new" }
    : rows.includes(i.row) ? { ...i, selected: !!value && selectable(i, fillExisting) } : i));

  return (
    <section aria-labelledby="crm-import-title" className="space-y-4" data-tour="crm-import">
      <div className="space-y-1">
        <h3 id="crm-import-title" className="font-semibold">Importar clientes</h3>
        <p className="text-sm text-muted-foreground">CSV, XLSX (primeira aba) ou VCF, até 5 MB e 5.000 linhas. Nada é salvo antes da sua confirmação. Importar não autoriza envio de marketing.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept=".csv,.xlsx,.vcf,text/csv,text/vcard,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden" aria-label="Arquivo de clientes" data-testid="crm-import-file" onChange={(e) => void onFile(e.target.files?.[0])} />
        <Button variant="brand" disabled={busy} onClick={() => fileRef.current?.click()}><FileUp className="mr-2 h-4 w-4" aria-hidden />Escolher arquivo</Button>
        {table && <span className="text-sm text-muted-foreground break-all">{table.fileName} · {table.rows.length} linhas</span>}
        {table && <Button variant="ghost" size="sm" disabled={busy} onClick={reset}>Recomeçar</Button>}
      </div>

      {table && mapping && (
        <div className="space-y-3 rounded-xl border p-4" data-tour="crm-import-mapping">
          <p className="text-sm font-medium">Colunas do arquivo</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <div key={f} className="space-y-1">
                <Label htmlFor={`crm-import-map-${f}`}>{FIELD_LABEL[f]}{f === "name" ? " (obrigatório)" : ""}</Label>
                <select id={`crm-import-map-${f}`} className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  value={mapping[f] || NONE} onChange={(e) => { setMapping({ ...mapping, [f]: e.target.value === NONE ? "" : e.target.value }); setItems(null); }}>
                  <option value={NONE}>Não importar</option>
                  {table.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Telefone ou e-mail é obrigatório em cada linha. Datas como 17/05/1990.</p>
          <Button disabled={busy} onClick={() => void makePreview()}>Gerar prévia</Button>
        </div>
      )}

      {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Processando…</p>}
      {summary && <p className="rounded-xl border border-success/30 bg-success/10 p-3 text-sm" role="status" data-tour="crm-import-result">{summary}</p>}

      {items && counts && (
        <div className="space-y-3 rounded-xl border p-4" data-tour="crm-import-preview">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar prévia">
            <Button size="sm" variant={filter === "all" ? "secondary" : "outline"} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Todos ({items.length})</Button>
            {(Object.keys(STATUS_LABEL) as Status[]).filter((s) => counts[s] > 0).map((s) => (
              <Button key={s} size="sm" variant={filter === s ? "secondary" : "outline"} aria-pressed={filter === s} onClick={() => setFilter(s)}>{STATUS_LABEL[s]} ({counts[s]})</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Switch id="crm-import-fill" checked={fillExisting} onCheckedChange={(v) => { setFillExisting(v); if (!v) setItems((p) => (p ?? []).map((i) => i.status === "existing" ? { ...i, selected: false } : i)); }} />
              <Label htmlFor="crm-import-fill" className="text-sm font-normal">Completar dados vazios de clientes já cadastrados (nunca sobrescreve)</Label>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setSel("new")}>Selecionar novos</Button>
              {fillExisting && <Button size="sm" variant="outline" onClick={() => setSel(items.filter((i) => i.status === "existing").map((i) => i.row), true)}>Selecionar já cadastrados</Button>}
              <Button size="sm" variant="ghost" onClick={() => setSel("none")}>Nenhum</Button>
            </div>
          </div>
          <ul className="max-h-[28rem] space-y-2 overflow-y-auto" aria-label="Prévia da importação">
            {shown.slice(0, 500).map((i) => (
              <li key={i.row} className="flex items-start gap-3 rounded-lg border p-3 text-sm">
                <Checkbox className="mt-0.5" aria-label={`Importar linha ${i.row}: ${i.name || "sem nome"}`} disabled={busy || !selectable(i, fillExisting)}
                  checked={i.selected && selectable(i, fillExisting)} onCheckedChange={(v) => setSel([i.row], v === true)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium"><span className="text-muted-foreground">Linha {i.row} · </span>{i.name || "(sem nome)"}</p>
                  <p className="break-words text-muted-foreground">{[i.phone ?? (i.rawPhone || null), i.email, i.birth_date].filter(Boolean).join(" · ") || "Sem telefone ou e-mail"}</p>
                  {i.clientName && <p className="text-muted-foreground">Cadastro: {i.clientName}</p>}
                  {i.reason && <p className="text-muted-foreground">{REASON_TEXT[i.reason] ?? i.reason}</p>}
                </div>
                <Badge variant={BADGE[i.status]} className="shrink-0">{STATUS_LABEL[i.status]}</Badge>
              </li>
            ))}
          </ul>
          {shown.length > 500 && <p className="text-xs text-muted-foreground">Mostrando 500 de {shown.length}. Use os filtros; a confirmação vale para todas as selecionadas.</p>}
          <Button variant="brand" disabled={busy || !chosen.length} onClick={() => setAsking(true)}>Importar {chosen.length} selecionados</Button>
        </div>
      )}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar importação</AlertDialogTitle>
            <AlertDialogDescription>
              {chosen.filter((i) => i.status === "new").length} clientes novos serão criados
              {fillExisting ? ` e ${chosen.filter((i) => i.status === "existing").length} cadastros terão só campos vazios completados` : ""}.
              A situação é conferida de novo na hora de salvar; importar não autoriza marketing.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmImport()}>Importar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export default CrmImport;
