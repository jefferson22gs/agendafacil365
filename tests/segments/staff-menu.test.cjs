// Menu da equipe por função. Rodar: node --test tests/segments/staff-menu.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const { staffAllowedPaths, staffPathAllowed, PERM_PATHS } = loadTs('src/features/support/staffMenu.ts');

test('dono/administrador: sem restrição; profissional sem função só o início', () => {
  assert.equal(staffAllowedPaths(true, []), null);
  assert.equal(staffPathAllowed(null, '/admin/settings'), true);
  const none = staffAllowedPaths(false, []);
  assert.equal(staffPathAllowed(none, '/admin'), true);
  for (const p of ['/admin/finance', '/admin/inventory', '/admin/settings', '/admin/professionals', '/admin/clients']) assert.equal(staffPathAllowed(none, p), false, p);
});

test('estoquista vê estoque e não contas; financeiro vê contas e não estoque; ninguém vê configurações', () => {
  const stock = staffAllowedPaths(false, ['stock.manage']);
  assert.ok(staffPathAllowed(stock, '/admin/inventory'));
  assert.ok(!staffPathAllowed(stock, '/admin/finance'));
  const fin = staffAllowedPaths(false, ['finance.manage', 'reports.read']);
  assert.ok(staffPathAllowed(fin, '/admin/finance') && staffPathAllowed(fin, '/admin/analytics'));
  assert.ok(!staffPathAllowed(fin, '/admin/inventory'));
  const all = staffAllowedPaths(false, Object.keys(PERM_PATHS));
  for (const p of ['/admin/settings', '/admin/professionals', '/admin/subscription', '/admin/whatsapp']) assert.equal(staffPathAllowed(all, p), false, `${p} só para dono`);
});
