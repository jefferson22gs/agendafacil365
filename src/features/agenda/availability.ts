import { callRpc } from '../../lib/rpcFallback';

/** A data do calendário é civil: convertê-la para UTC pode mover a reserva para outro dia. */
export async function availableSlotsForDay(client: unknown, salonId: string, serviceId: string, day: Date, professionalId?: string): Promise<string[]> {
  if (!salonId || !serviceId || !Number.isFinite(day.getTime())) return [];
  const pad = (n: number) => String(n).padStart(2, '0');
  const { data, error } = await callRpc<unknown>(client, 'get_available_time_slots', {
    p_salon_id: salonId, p_service_id: serviceId, p_professional_id: professionalId || null,
    p_date: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
  });
  if (error || !Array.isArray(data) || !data.every(t => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t))) {
    throw new Error('Não foi possível consultar os horários disponíveis.');
  }
  return data as string[];
}
