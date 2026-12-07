import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Clock, ConciergeBell, MonitorPlay, UserCheck } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { cn } from "@/lib/utils";
import { useSalonContext } from "@/features/quotes/useSalonContext";
import { WalkinQueue } from "@/features/reception/WalkinQueue";

type Stage = "arrived" | "waiting" | "in_service" | "awaiting_payment" | "done" | "no_show";
interface Row {
  appointment_id: string; start_time: string; client_name: string | null; service_name: string | null; professional_name: string | null;
  appointment_status: string; stage: Stage | null; wait_minutes: number | null; late_minutes: number | null;
}
interface Board { label: string; stage: Stage; professional_name: string | null }

const STAGE_LABEL: Record<Stage, string> = {
  arrived: "Chegou", waiting: "Aguardando", in_service: "Em atendimento", awaiting_payment: "Aguardando pagamento", done: "Finalizado", no_show: "Não compareceu",
};
// Próximas ações por etapa (o servidor valida a transição de novo).
const NEXT: Record<string, { stage: Stage; label: string; variant?: "outline" | "ghost" }[]> = {
  none: [{ stage: "arrived", label: "Chegou" }, { stage: "no_show", label: "Faltou", variant: "ghost" }],
  arrived: [{ stage: "in_service", label: "Iniciar atendimento" }, { stage: "waiting", label: "Aguardando", variant: "outline" }],
  waiting: [{ stage: "in_service", label: "Chamar e iniciar" }],
  in_service: [{ stage: "done", label: "Finalizar" }, { stage: "awaiting_payment", label: "Aguardar pagamento", variant: "outline" }],
  awaiting_payment: [{ stage: "done", label: "Pago e finalizado" }],
};
const errorText = (m = "") =>
  /module_disabled/.test(m) ? "A recepção não está ativa para o seu estabelecimento."
  : /invalid_transition/.test(m) ? "Esta etapa não pode ser aplicada agora. Atualize a fila."
  : /not_today/.test(m) ? "Só é possível fazer check-in de agendamentos de hoje."
  : /appointment_not_active/.test(m) ? "Este agendamento foi cancelado ou já terminou."
  : /forbidden/.test(m) ? "Sem permissão para esta ação." : "Não foi possível atualizar. Tente de novo.";

export default function ReceptionPage() {
  const qc = useQueryClient();
  const [board, setBoard] = useState(false);
  // Dono ou equipe (profissional/admin vinculado): mesma regra das outras telas de operação.
  const salon = useSalonContext();
  const salonId = salon.salonId;

  const queue = useQuery({
    queryKey: ["reception", salonId], enabled: !!salonId, refetchInterval: 30_000,
    queryFn: async () => {
      const r = await callRpc<Row[]>(supabase, "reception_queue", { p_salon: salonId });
      if (r.error) throw new Error(r.error.message);
      return r.data ?? [];
    },
  });
  const calls = useQuery({
    queryKey: ["reception-board", salonId], enabled: !!salonId && board, refetchInterval: 15_000,
    queryFn: async () => {
      const r = await callRpc<Board[]>(supabase, "reception_call_board", { p_salon: salonId });
      if (r.error) throw new Error(r.error.message);
      return r.data ?? [];
    },
  });

  const advance = useMutation({
    mutationFn: async ({ id, stage }: { id: string; stage: Stage }) => {
      const r = await callRpc<string>(supabase, "advance_reception", { p_salon: salonId, p_appointment: id, p_stage: stage });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: (_d, v) => { toast.success(STAGE_LABEL[v.stage]); void qc.invalidateQueries({ queryKey: ["reception", salonId] }); void qc.invalidateQueries({ queryKey: ["reception-board", salonId] }); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });

  const rows = queue.data ?? [];
  const count = (s: Stage | null) => rows.filter((r) => r.stage === s).length;

  if (board) {
    return (
      <div className="min-h-screen bg-background p-6" data-tour="reception-board">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Painel de chamada</h1>
          <Button variant="outline" onClick={() => setBoard(false)}>Voltar</Button>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">Para TV da recepção: mostra só iniciais, sem nome completo ou serviço.</p>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(calls.data ?? []).map((c, i) => (
            <li key={`${c.label}-${i}`} className={cn("rounded-2xl border p-6 text-center", c.stage === "in_service" && "border-primary bg-primary/5")}>
              <p className="text-4xl font-bold tracking-wide">{c.label}</p>
              <p className="mt-2 text-lg">{c.stage === "in_service" ? `Pode entrar${c.professional_name ? ` · ${c.professional_name}` : ""}` : "Aguarde ser chamado(a)"}</p>
            </li>
          ))}
          {calls.data?.length === 0 && <li className="text-muted-foreground">Ninguém aguardando no momento.</li>}
        </ul>
      </div>
    );
  }

  return (
    <AdminLayout>
      <PageHeader title="Recepção"
        description="Fila de hoje: marque a chegada, chame para o atendimento e finalize. Atualiza sozinha a cada 30 segundos."
        actions={salonId && <Button variant="outline" onClick={() => setBoard(true)}><MonitorPlay className="mr-2 h-4 w-4" aria-hidden />Painel de chamada</Button>} />

      <Tabs defaultValue="scheduled">
        <TabsList className="mb-4">
          <TabsTrigger value="scheduled">Agendados</TabsTrigger>
          <TabsTrigger value="walkin" data-tour="walkin-tab">Fila de chegada</TabsTrigger>
        </TabsList>
        <TabsContent value="walkin">
          {salonId ? <WalkinQueue salonId={salonId} /> : salon.loading ? <Skeleton className="h-24 rounded-xl" /> : <EmptyState title="Cadastre o estabelecimento primeiro" />}
        </TabsContent>
        <TabsContent value="scheduled">
          {queue.isLoading || salon.loading ? (
            <div className="space-y-3" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
          ) : queue.isError ? (
            <EmptyState title="Não foi possível carregar a fila" description={errorText((queue.error as Error)?.message)}
              action={<Button variant="outline" onClick={() => queue.refetch()}>Tentar de novo</Button>} />
          ) : !salonId ? (
            <EmptyState title="Cadastre o estabelecimento primeiro" />
          ) : rows.length === 0 ? (
            <EmptyState icon={ConciergeBell} title="Nenhum atendimento hoje" description="Os agendamentos de hoje aparecem aqui para check-in." />
          ) : (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4" role="status">
                {([["Previstos", null], ["Aguardando", "waiting"], ["Em atendimento", "in_service"], ["Finalizados", "done"]] as [string, Stage | null][]).map(([l, s]) => (
                  <Card key={l}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{l}</p>
                    <p className="text-2xl font-semibold">{s === "waiting" ? count("waiting") + count("arrived") : count(s)}</p></CardContent></Card>
                ))}
              </div>
              <ul className="space-y-3" data-tour="reception-queue">
                {rows.map((r) => {
                  const actions = r.stage && ["done", "no_show"].includes(r.stage) ? [] : NEXT[r.stage ?? "none"] ?? [];
                  return (
                    <li key={r.appointment_id}><Card className={cn(r.stage === "in_service" && "border-primary", r.stage && ["done", "no_show"].includes(r.stage) && "opacity-60")}>
                      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 font-medium">
                            <span className="tabular-nums">{r.start_time.slice(0, 5)}</span> {r.client_name ?? "Cliente"}
                            {r.stage && <Badge variant={r.stage === "in_service" ? "default" : "secondary"}>{STAGE_LABEL[r.stage]}</Badge>}
                          </p>
                          <p className="text-sm text-muted-foreground">{[r.service_name, r.professional_name].filter(Boolean).join(" · ")}</p>
                          {r.wait_minutes != null && <p className="mt-1 flex items-center gap-1 text-sm"><Clock className="h-4 w-4" aria-hidden />Esperando há {r.wait_minutes} min</p>}
                          {r.late_minutes != null && r.late_minutes > 0 && <p className="mt-1 text-sm text-destructive">Atrasado {r.late_minutes} min</p>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {actions.map((a) => (
                            <Button key={a.stage} size="sm" variant={a.variant ?? "default"} disabled={advance.isPending}
                              onClick={() => advance.mutate({ id: r.appointment_id, stage: a.stage })}>
                              {a.stage === "arrived" && <UserCheck className="mr-1 h-4 w-4" aria-hidden />}{a.label}
                            </Button>
                          ))}
                        </div>
                      </CardContent>
                    </Card></li>
                  );
                })}
              </ul>
            </>
          )}
        </TabsContent>
      </Tabs>
    </AdminLayout>
  );
}
