// Dinheiro em centavos na tela de orçamentos (mesma regra do banco). Rodar: node --test tests/segments/money.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const { parseBRL, lineTotal } = loadTs('src/features/quotes/money.ts');

test('parseBRL aceita formatos brasileiros e recusa ambíguos', () => {
  for (const [t, v] of [['300', 30000], ['300,00', 30000], ['1.234,56', 123456], ['1234.5', 123450], ['R$ 80,9', 8090], ['0,01', 1], ['1 234,56', 123456]]) assert.equal(parseBRL(t), v, t);
  for (const t of ['', 'abc', '1,234,56', '-5', '12,345', '1.23.4']) assert.equal(parseBRL(t), null, t);
});

test('lineTotal arredonda em centavos e nunca fica negativo (igual a qo_item_total)', () => {
  assert.equal(lineTotal(2, 30000), 60000);
  assert.equal(lineTotal(1.5, 333), 500);
  assert.equal(lineTotal(1, 1000, 5000), 0);
  assert.equal(lineTotal(3, 1999, 997), 5000);
});
