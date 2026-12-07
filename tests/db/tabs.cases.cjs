// Casos de tests/db/tabs.test.cjs.
module.exports = ({ test, assert, setup, SALON, OWNER, OTHER, PRO, SUPER, CLI, COLOR, PROF, SHAMPOO, APPT_OPEN }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  const stock = (db, id) => db.query('SELECT stock FROM public.products WHERE id=$1', [id]).then((r) => r.rows[0].stock);
  async function ready(db) {
    await one(db, OWNER, `SELECT public.provision_tenant($1,'salao_beleza','{}','{}','[]',false,'req-tab-00001') r`, [SALON]);
    await db.query('UPDATE public.professionals SET commission_rate = 40 WHERE id = $1', [PROF]);
    await db.query('UPDATE public.products SET price = 59.90 WHERE id = $1', [SHAMPOO]);
    await db.query('UPDATE public.services SET price = 200 WHERE id = $1', [COLOR]);
  }

  test('comanda do agendamento: traz o serviço, soma produto, fecha uma vez; estoque, títulos, comissão e agendamento', async () => {
    const db = await setup({ grant: false });
    await ready(db);
    await db.query(`UPDATE public.appointments SET professional_id = $1 WHERE id = $2`, [PROF, APPT_OPEN]);
    const tab = await one(db, OWNER, 'SELECT public.tab_open($1,$2,$3) r', [SALON, CLI, APPT_OPEN]);
    assert.equal(await one(db, OWNER, 'SELECT public.tab_open($1,$2,$3) r', [SALON, CLI, APPT_OPEN]), tab, 'mesmo agendamento = mesma comanda');
    await one(db, OWNER, 'SELECT public.tab_add_item($1,$2,$3,$4,NULL,2) r', [SALON, tab, 'product', SHAMPOO]);
    const list = await one(db, OWNER, 'SELECT public.tab_list($1) r', [SALON]);
    assert.equal(Number(list[0].subtotal_cents), 20000 + 2 * 5990);
    assert.match(await db.rejects(OWNER, 'SELECT public.tab_close($1,$2,$3,$4)', [SALON, tab, 999999, 'pix']), /invalid_discount/);
    const r = await one(db, OWNER, 'SELECT public.tab_close($1,$2,$3,$4) r', [SALON, tab, 1980, 'pix']);
    assert.deepEqual([r.status, Number(r.total_cents), r.repeated], ['closed', 30000, false]);
    assert.equal((await one(db, OWNER, 'SELECT public.tab_close($1,$2,$3,$4) r', [SALON, tab, 1980, 'pix'])).repeated, true);
    assert.equal(await stock(db, SHAMPOO), 1, '3 - 2, uma vez só');
    const fin = (await db.query(`SELECT e.total_cents, e.professional_id, e.status FROM public.fin_entries e WHERE e.source = 'tab' ORDER BY e.total_cents DESC`)).rows;
    assert.equal(fin.reduce((t, e) => t + Number(e.total_cents), 0), 30000, 'desconto rateado sem perder centavos');
    assert.ok(fin.every((e) => e.status === 'paid'));
    const comm = (await db.query('SELECT sum(amount_cents)::int s FROM public.fin_commissions')).rows[0].s;
    assert.equal(comm, Math.round(Number(fin.find((e) => e.professional_id === PROF).total_cents) * 0.4), 'comissão só do serviço com profissional');
    assert.equal((await db.query('SELECT status FROM public.appointments WHERE id=$1', [APPT_OPEN])).rows[0].status, 'completed');
    assert.match(await db.rejects(OWNER, 'SELECT public.tab_add_item($1,$2,$3,$4,NULL,1)', [SALON, tab, 'product', SHAMPOO]), /tab_locked/);
  });

  test('sem estoque suficiente a comanda não fecha e nada é lançado; cancelar exige motivo', async () => {
    const db = await setup({ grant: false });
    await ready(db);
    const tab = await one(db, OWNER, 'SELECT public.tab_open($1,$2) r', [SALON, CLI]);
    await one(db, OWNER, 'SELECT public.tab_add_item($1,$2,$3,$4,NULL,5) r', [SALON, tab, 'product', SHAMPOO]);
    assert.match(await db.rejects(OWNER, 'SELECT public.tab_close($1,$2,0,$3)', [SALON, tab, 'cash']), /insufficient_stock/);
    assert.equal(await stock(db, SHAMPOO), 3);
    assert.equal((await db.query('SELECT count(*)::int n FROM public.fin_entries')).rows[0].n, 0, 'transação desfeita por inteiro');
    assert.match(await db.rejects(OWNER, 'SELECT public.tab_cancel($1,$2,$3)', [SALON, tab, 'x']), /reason_required/);
    assert.ok(await one(db, OWNER, 'SELECT public.tab_cancel($1,$2,$3) r', [SALON, tab, 'Cliente desistiu']));
    assert.match(await db.rejects(OWNER, 'SELECT public.tab_close($1,$2,0,$3)', [SALON, tab, 'pix']), /tab_locked/);
  });

  test('permissões: recepção abre e fecha; estoquista não; outro salão não; sem financeiro completo não fecha', async () => {
    const db = await setup({ grant: false });
    await ready(db);
    assert.match(await db.rejects(PRO, 'SELECT public.tab_open($1,$2)', [SALON, CLI]), /forbidden/);
    await one(db, OWNER, 'SELECT public.staff_set_role($1,$2,$3) r', [SALON, PRO, 'stock']);
    assert.match(await db.rejects(PRO, 'SELECT public.tab_open($1,$2)', [SALON, CLI]), /forbidden/);
    await one(db, OWNER, 'SELECT public.staff_set_role($1,$2,$3) r', [SALON, PRO, 'receptionist']);
    const tab = await one(db, PRO, 'SELECT public.tab_open($1,$2) r', [SALON, CLI]);
    await one(db, PRO, 'SELECT public.tab_add_item($1,$2,$3,$4,$5,1) r', [SALON, tab, 'service', COLOR, PROF]);
    assert.match(await db.rejects(PRO, 'SELECT public.tab_close($1,$2,0,$3)', [SALON, tab, 'pix']), /forbidden/, 'fechar lança no financeiro: exige permissão financeira');
    assert.match(await db.rejects(OTHER, 'SELECT public.tab_list($1)', [SALON]), /forbidden/);
    await db.exec(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ('${SALON}', 'financeiro_completo', false)`);
    assert.match(await db.rejects(OWNER, 'SELECT public.tab_list($1)', [SALON]), /module_disabled/, 'comanda depende do financeiro completo');
  });
};
