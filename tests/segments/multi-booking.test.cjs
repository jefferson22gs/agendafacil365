const test = require('node:test'), assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const m = loadTs('src/features/agenda/multiBooking.ts');

test('carrinho com 1 serviço usa grade antiga; 2+ ou quantidade > 1 usa grade somada', () => {
  assert.equal(m.needsMultiGrid([{ id: 'a' }]), false);
  assert.equal(m.needsMultiGrid([{ id: 'a' }, { id: 'b' }]), true);
  assert.equal(m.needsMultiGrid([{ id: 'a', quantity: 2 }]), true);
});

test('grade multi: envia dia civil e quantidades; RPC ausente devolve null; erro lança', async () => {
  const rpc = async (name, args) => {
    assert.equal(name, 'get_available_slots_multi');
    assert.deepEqual({ ...args, p_services: [...args.p_services], p_quantities: [...args.p_quantities] },
      { p_salon_id: 's', p_professional_id: null, p_services: ['a', 'b'], p_quantities: [1, 2], p_date: '2026-12-31', p_exclude_appointment_id: null });
    return { data: ['09:00'], error: null };
  };
  assert.deepEqual([...await m.multiServiceSlots({ rpc }, 's', null, [{ id: 'a' }, { id: 'b', quantity: 2 }], new Date(2026, 11, 31, 23, 30))], ['09:00']);
  assert.equal(await m.multiServiceSlots({ rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) }, 's', null, [{ id: 'a' }], new Date()), null);
  await assert.rejects(m.multiServiceSlots({ rpc: async () => ({ data: null, error: { code: '42501' } }) }, 's', null, [{ id: 'a' }], new Date()));
  await assert.rejects(m.multiServiceSlots({ rpc: async () => ({ data: ['9h'], error: null }) }, 's', null, [{ id: 'a' }], new Date()));
});

test('reserva: mensagens amigáveis, sem detalhe técnico', async () => {
  const input = { salonId: 's', professionalId: 'p', services: [{ id: 'a' }], date: new Date(2026, 0, 2), start: '10:00', clientName: 'Ana', clientPhone: '11999990000', requestKey: 'k' };
  await assert.rejects(m.bookMultiService({ rpc: async () => ({ data: null, error: { message: 'slot_unavailable' } }) }, input), /acabou de ser ocupado/);
  assert.equal(await m.bookMultiService({ rpc: async () => ({ data: null, error: { code: '42883' } }) }, input), null);
  const ok = await m.bookMultiService({ rpc: async () => ({ data: { id: 'x', status: 'pending', cancellation_token: 't' }, error: null }) }, input);
  assert.equal(ok.id, 'x');
  assert.match(m.newBookingKey(), /^web_[0-9a-f]{32}$/);
});

test('reserva temporária: envia dia civil e chave; RPC ausente = null; ocupado vira mensagem; liberar nunca lança', async () => {
  const input = { salonId: 's', professionalId: null, services: [{ id: 'a' }, { id: 'b', quantity: 2 }], date: new Date(2026, 11, 31, 23, 30), start: '10:00', requestKey: 'web_k' };
  const rpc = async (name, args) => {
    assert.equal(name, 'hold_public_slot');
    assert.deepEqual({ ...args, p_services: [...args.p_services], p_quantities: [...args.p_quantities] },
      { p_salon_id: 's', p_professional_id: null, p_services: ['a', 'b'], p_quantities: [1, 2], p_date: '2026-12-31', p_start: '10:00', p_key: 'web_k' });
    return { data: { held: true, expires_at: 'x' }, error: null };
  };
  assert.deepEqual({ ...await m.holdSlot({ rpc }, input) }, { held: true, expiresAt: 'x', reason: undefined });
  assert.equal(await m.holdSlot({ rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) }, input), null);
  await assert.rejects(m.holdSlot({ rpc: async () => ({ data: null, error: { message: 'slot_unavailable' } }) }, input), /acabou de ser ocupado/);
  assert.equal((await m.holdSlot({ rpc: async () => ({ data: { held: false, reason: 'disabled' }, error: null }) }, input)).held, false);
  await m.releaseSlot({ rpc: async () => { throw new Error('rede'); } }, 's', 'web_k');
});
