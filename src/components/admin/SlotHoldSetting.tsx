import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

/** Reserva temporária do horário durante o agendamento on-line (regra no servidor; salva na hora). */
export function SlotHoldSetting({ salonId }: { salonId?: string }) {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: ["slot-hold", salonId], enabled: !!salonId,
    queryFn: async () => {
      const r = await callRpc<boolean>(supabase, "set_slot_hold", { p_salon: salonId, p_enabled: null });
      if (isMissingRpc(r.error)) return null; // migration ainda não aplicada: não mostra a opção
      if (r.error) throw new Error(r.error.message);
      return !!r.data;
    },
  });
  const save = useMutation({
    mutationFn: async (enabled: boolean) => {
      const r = await callRpc<boolean>(supabase, "set_slot_hold", { p_salon: salonId, p_enabled: enabled });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: (_d, enabled) => { toast.success(enabled ? "Reserva temporária ligada." : "Reserva temporária desligada."); void qc.invalidateQueries({ queryKey: ["slot-hold", salonId] }); },
    onError: () => toast.error("Não foi possível salvar. Tente de novo."),
  });
  if (!salonId || state.data == null) return null;
  return (
    <div className="flex items-center justify-between pt-3 border-t" data-tour="settings-slot-hold">
      <div className="space-y-1 pr-3">
        <Label htmlFor="slot_hold">Segurar horário durante o agendamento</Label>
        <p className="text-sm text-muted-foreground">
          Ao escolher um horário no link, ele fica reservado por 10 minutos enquanto o cliente preenche os dados. Ninguém mais consegue marcá-lo nesse tempo.
        </p>
      </div>
      <Switch id="slot_hold" checked={state.data} disabled={save.isPending} onCheckedChange={(v) => save.mutate(v)} />
    </div>
  );
}
