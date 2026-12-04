// CNPJ no navegador deve dar o mesmo resultado que public.cnpj_is_valid (tests/db/crm-companies.test.cjs).
const test = require('node:test'), assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const m = loadTs('src/features/crm/cnpj.ts');

test('CNPJ: numérico, alfanumérico oficial e zeros à esquerda válidos; inválidos recusados; máscara', () => {
  for (const c of ['11222333000181', '12ABC34501DE35', '00123456000149', '11.222.333/0001-81', '12.abc.345/01de-35']) assert.equal(m.cnpjIsValid(c), true, c);
  for (const c of ['11222333000182', '12ABC34501DE36', '00000000000000', '11111111111111', '12ABC34501DEXX', '1122233300018', '']) assert.equal(m.cnpjIsValid(c), false, c);
  assert.equal(m.cnpjFormat('12abc34501de35'), '12.ABC.345/01DE-35');
  assert.equal(m.cnpjFormat('00123456000149'), '00.123.456/0001-49', 'zeros preservados');
});
