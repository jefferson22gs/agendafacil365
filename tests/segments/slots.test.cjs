const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const { availableSlotsForDay } = loadTs('src/features/agenda/availability.ts');

test('grade individual consulta o dia civil, sem ler agendamentos dos outros clientes', async () => {
  const client = { rpc: async (name, args) => {
    assert.equal(name, 'get_available_time_slots');
    assert.deepEqual({ ...args }, { p_salon_id: 's', p_service_id: 'v', p_professional_id: null, p_date: '2026-12-31' });
    return { data: ['09:30'], error: null };
  } };
  assert.deepEqual(await availableSlotsForDay(client, 's', 'v', new Date(2026, 11, 31, 23, 59)), ['09:30']);
});

test('erro ou resposta inválida nunca vira disponibilidade calculada localmente', async () => {
  for (const result of [{ data: null, error: { code: '42501' } }, { data: ['25:80'], error: null }]) {
    await assert.rejects(availableSlotsForDay({ rpc: async () => result }, 's', 'v', new Date(), 'p'), /consultar os horários/);
  }
});
