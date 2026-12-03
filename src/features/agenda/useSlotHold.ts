import { useCallback, useRef, useState } from "react";
import { holdSlot, releaseSlot, type CartService, type SlotHold } from "./multiBooking";

/**
 * Reserva temporária do horário escolhido na página pública (opt-in do salão, regra no servidor).
 * pick() devolve false só quando o horário acabou de ser ocupado; qualquer outra falha segue sem reserva.
 */
export function useSlotHold(client: unknown, salonId: string | undefined, requestKey: string) {
  const [hold, setHold] = useState<SlotHold | null>(null);
  const seq = useRef(0);

  const pick = useCallback(async (input: { professionalId: string | null; services: CartService[]; date: Date; start: string }): Promise<{ ok: boolean; message?: string }> => {
    if (!salonId || input.services.length === 0) return { ok: true };
    const mine = ++seq.current;
    try {
      const h = await holdSlot(client, { salonId, requestKey, ...input });
      if (mine === seq.current) setHold(h?.held ? h : null);
      return { ok: true };
    } catch (e) {
      if (mine === seq.current) setHold(null);
      const message = (e as Error).message;
      return /ocupado/.test(message) ? { ok: false, message } : { ok: true };
    }
  }, [client, salonId, requestKey]);

  const release = useCallback(async () => {
    seq.current++;
    if (salonId) await releaseSlot(client, salonId, requestKey);
    setHold(null);
  }, [client, salonId, requestKey]);

  return { hold, pick, release };
}
