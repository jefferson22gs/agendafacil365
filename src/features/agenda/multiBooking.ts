import { callRpc, isMissingRpc } from '../../lib/rpcFallback';

export interface CartService { id: string; quantity?: number }
export interface MultiBookingInput {
  salonId: string; professionalId: string | null; services: CartService[]; date: Date; start: string;
  clientName: string; clientPhone: string; clientEmail?: string | null; notes?: string | null; requestKey: string;
}
export interface MultiBookingResult { id: string; status: string; cancellation_token: string | null; duplicate?: boolean }

const civil = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** Vários serviços pedem a grade com duração somada; um só serviço usa a grade de sempre. */
export const needsMultiGrid = (services: CartService[]) =>
  services.length > 1 || services.some((s) => (s.quantity ?? 1) > 1);

/**
 * Grade para o carrinho inteiro. `null` = a RPC ainda não existe no banco (migration não aplicada): quem chama
 * mantém o comportamento antigo. Erro ou resposta inválida lança (nunca inventa horário).
 */
export async function multiServiceSlots(client: unknown, salonId: string, professionalId: string | null, services: CartService[], date: Date): Promise<string[] | null> {
  const { data, error } = await callRpc<unknown>(client, 'get_available_slots_multi', {
    p_salon_id: salonId, p_professional_id: professionalId, p_services: services.map((s) => s.id),
    p_quantities: services.map((s) => s.quantity ?? 1), p_date: civil(date), p_exclude_appointment_id: null,
  });
  if (isMissingRpc(error)) return null;
  if (error || !Array.isArray(data) || !data.every((t) => typeof t === 'string' && HHMM.test(t))) {
    throw new Error('Não foi possível consultar os horários disponíveis.');
  }
  return data as string[];
}

/** Reserva atômica no servidor (agendamento + itens). `null` = RPC ausente (usar o caminho antigo). */
export async function bookMultiService(client: unknown, input: MultiBookingInput): Promise<MultiBookingResult | null> {
  const { data, error } = await callRpc<MultiBookingResult>(client, 'book_public_appointment', {
    p_salon_id: input.salonId, p_professional_id: input.professionalId, p_services: input.services.map((s) => s.id),
    p_quantities: input.services.map((s) => s.quantity ?? 1), p_date: civil(input.date), p_start: input.start,
    p_client_name: input.clientName, p_client_phone: input.clientPhone, p_client_email: input.clientEmail ?? null,
    p_notes: input.notes ?? null, p_request_key: input.requestKey,
  });
  if (isMissingRpc(error)) return null;
  if (error) throw new Error(bookingMessage(error.message));
  if (!data?.id) throw new Error('Não foi possível concluir o agendamento.');
  return data;
}

export interface SlotHold { held: boolean; expiresAt: string | null; reason?: string }
/**
 * Segura o horário escolhido por alguns minutos (opt-in do salão). `null` = RPC ausente: segue sem reserva.
 * Horário tomado lança com a mensagem amigável; qualquer outro erro também lança (quem chama decide).
 */
export async function holdSlot(client: unknown, input: Omit<MultiBookingInput, 'clientName' | 'clientPhone' | 'clientEmail' | 'notes'>): Promise<SlotHold | null> {
  const { data, error } = await callRpc<{ held: boolean; expires_at?: string; reason?: string }>(client, 'hold_public_slot', {
    p_salon_id: input.salonId, p_professional_id: input.professionalId, p_services: input.services.map((s) => s.id),
    p_quantities: input.services.map((s) => s.quantity ?? 1), p_date: civil(input.date), p_start: input.start, p_key: input.requestKey,
  });
  if (isMissingRpc(error)) return null;
  if (error) throw new Error(bookingMessage(error.message));
  return { held: !!data?.held, expiresAt: data?.expires_at ?? null, reason: data?.reason };
}
/** Libera a reserva da chave (antes do caminho antigo de gravação). Nunca lança: falha só deixa expirar. */
export async function releaseSlot(client: unknown, salonId: string, requestKey: string): Promise<void> {
  try { await callRpc<boolean>(client, 'release_public_slot', { p_salon_id: salonId, p_key: requestKey }); } catch { /* expira sozinha */ }
}

/** Mensagens do servidor traduzidas para o cliente final (sem detalhes técnicos). */
export function bookingMessage(code: string | undefined): string {
  if (!code) return 'Não foi possível concluir o agendamento.';
  if (/slot_unavailable|slot_conflict/.test(code)) return 'Esse horário acabou de ser ocupado. Escolha outro horário.';
  if (/booking_disabled/.test(code)) return 'Este estabelecimento não está recebendo agendamentos on-line no momento.';
  if (/invalid_client_phone/.test(code)) return 'Confira o telefone informado.';
  if (/invalid_client_name/.test(code)) return 'Informe seu nome completo.';
  if (/invalid_service/.test(code)) return 'Um dos serviços escolhidos não está mais disponível.';
  return 'Não foi possível concluir o agendamento.';
}

export const newBookingKey = () => `web_${crypto.randomUUID().replace(/-/g, '')}`;
