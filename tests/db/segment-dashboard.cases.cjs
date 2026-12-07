// Casos de tests/db/segment-dashboard.test.cjs.
module.exports = ({ test, assert, setup, SALON, OWNER, OTHER, PRO, SUPER, CLI, COLOR }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  const metrics = async (db, uid, ctx = 'all') => Object.fromEntries((await one(db, uid, 'SELECT public.dash_segment_metrics($1,$2) r', [SALON, ctx])).metrics.map((m) => [m.key, Number(m.value)]));

  test('indicadores reais: agenda de hoje e pendentes; OS abertas/prontas; orçamentos aguardando', async () => {
    const db = await setup({ grant: false });
    const m = await metrics(db, OWNER);
    assert.equal(m.appointments_today, 0);
    assert.equal(m.appointments_pending, 0, 'o atendimento de 20/12 está confirmado, não pendente');
    const wo = await one(db, OWNER, 'SELECT public.wo_create($1,$2,$3,$4::jsonb) r', [SALON, CLI, 'Revisão', '[]']);
    for (const s of ['in_progress', 'ready']) await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3) r', [SALON, wo, s]);
    await one(db, OWNER, 'SELECT public.wo_create($1,$2,$3,$4::jsonb) r', [SALON, CLI, 'Outra', '[]']);
    const q = await one(db, OWNER, 'SELECT public.quote_save($1,NULL,$2,$3,$4::jsonb) r', [SALON, CLI, 'Orçamento', JSON.stringify([{ kind: 'custom', description: 'X', quantity: 1, unit_cents: 100 }])]);
    await one(db, OWNER, 'SELECT public.quote_send($1,$2,7) r', [SALON, q]);
    const m2 = await metrics(db, OWNER);
    assert.deepEqual([m2.work_orders_open, m2.work_orders_ready, m2.quotes_waiting], [1, 1, 1]);
  });

  test('widget sem módulo não aparece; valores em dinheiro só para gestão; outro salão não lê', async () => {
    const db = await setup({ grant: false });
    let m = await metrics(db, OWNER);
    assert.ok(!('stock_low' in m), 'estoque (opt-in) não liberado: sem widget');
    await db.exec(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ('${SALON}', 'financeiro_completo', false)`);
    assert.ok(!('receivable_overdue_cents' in await metrics(db, OWNER)), 'financeiro completo desligado: sem widget');
    await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'estoque', 'piloto de estoque autorizado']);
    await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'financeiro_completo', 'financeiro do piloto']);
    await db.query('UPDATE public.products SET min_stock = 5 WHERE salon_id = $1', [SALON]);
    m = await metrics(db, OWNER);
    assert.equal(m.stock_low, 2);
    assert.equal(m.receivable_overdue_cents, 0);
    const pro = await metrics(db, PRO);
    assert.ok(!('stock_low' in pro) && !('receivable_overdue_cents' in pro), 'profissional não vê estoque nem dinheiro');
    assert.ok('appointments_today' in pro);
    assert.match(await db.rejects(OTHER, 'SELECT public.dash_segment_metrics($1)', [SALON]), /forbidden/);
    assert.match(await db.rejects(null, 'SELECT public.dash_segment_metrics($1)', [SALON]), /permission denied/);
  });

  test('contexto: salão + pet shop — beleza esconde OS; segmento que a empresa não tem vira visão geral', async () => {
    const db = await setup({ grant: false });
    await one(db, OWNER, `SELECT public.provision_tenant($1,'salao_beleza','{pet_shop}','{}','[]',false,'req-dash-0001') r`, [SALON]);
    await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'ordens_servico', 'oficina do pet shop']);
    const all = await metrics(db, OWNER, 'all');
    assert.ok('work_orders_open' in all);
    const beauty = await one(db, OWNER, 'SELECT public.dash_segment_metrics($1,$2) r', [SALON, 'salao_beleza']);
    assert.equal(beauty.context, 'salao_beleza');
    assert.ok(!beauty.metrics.some((x) => x.key === 'work_orders_open'), 'beleza não sugere OS');
    assert.equal((await one(db, OWNER, 'SELECT public.dash_segment_metrics($1,$2) r', [SALON, 'odontologia'])).context, 'all');
  });
};
