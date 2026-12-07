// Casos de tests/db/service-segments.test.cjs.
module.exports = ({ test, assert, setup, SALON, OWNER, OTHER, PRO, SUPER, COLOR }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  const BANHO = 'f1000000-0000-0000-0000-0000000000b1';

  test('serviço por atividade: só segmento da empresa; contexto filtra; atividades com serviço próprio; anônimo lê só ativos', async () => {
    const db = await setup({ grant: false });
    await db.query(`INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ($1,$2,'Banho',60,60)`, [BANHO, SALON]);
    assert.match(await db.rejects(OWNER, 'SELECT public.set_service_segment($1,$2,$3)', [SALON, BANHO, 'pet_shop']), /segment_not_enabled/);
    await one(db, OWNER, `SELECT public.provision_tenant($1,'salao_beleza','{pet_shop}','{}','[]',false,'req-svcseg-01') r`, [SALON]);
    await one(db, OWNER, 'SELECT public.set_service_segment($1,$2,$3) r', [SALON, BANHO, 'pet_shop']);
    await one(db, OWNER, 'SELECT public.set_service_segment($1,$2,$3) r', [SALON, COLOR, 'salao_beleza']);
    const names = async (seg) => (await db.as(null, 'SELECT name FROM public.services_for_context($1,$2)', [SALON, seg])).rows.map((r) => r.name);
    assert.deepEqual(await names('pet_shop'), ['Banho']);
    assert.deepEqual(await names('salao_beleza'), ['Coloração']);
    assert.deepEqual(await names(null), ['Banho', 'Coloração']);
    assert.deepEqual(await names('odontologia'), ['Banho', 'Coloração'], 'segmento que a empresa não tem = todos');
    const segs = (await db.as(null, 'SELECT segment_key FROM public.booking_segments($1)', [SALON])).rows.map((r) => r.segment_key);
    assert.deepEqual(segs, ['salao_beleza', 'pet_shop'], 'principal primeiro');
    await db.query('UPDATE public.services SET is_active = false WHERE id = $1', [BANHO]);
    assert.deepEqual(await names('pet_shop'), []);
    assert.deepEqual((await db.as(null, 'SELECT segment_key FROM public.booking_segments($1)', [SALON])).rows.length, 1);
  });

  test('remover a atividade da empresa devolve o serviço para geral, sem apagar; só gestão define', async () => {
    const db = await setup({ grant: false });
    await db.query(`INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ($1,$2,'Banho',60,60)`, [BANHO, SALON]);
    await one(db, OWNER, `SELECT public.provision_tenant($1,'salao_beleza','{pet_shop}','{}','[]',false,'req-svcseg-02') r`, [SALON]);
    assert.match(await db.rejects(PRO, 'SELECT public.set_service_segment($1,$2,$3)', [SALON, BANHO, 'pet_shop']), /forbidden/);
    assert.match(await db.rejects(OTHER, 'SELECT public.set_service_segment($1,$2,$3)', [SALON, BANHO, 'pet_shop']), /forbidden/);
    await one(db, OWNER, 'SELECT public.set_service_segment($1,$2,$3) r', [SALON, BANHO, 'pet_shop']);
    await db.as(SUPER, 'SELECT public.sa_set_tenant_segments($1,$2,$3,$4)', [SALON, 'salao_beleza', [], 'cliente cancelou o pet shop']);
    const row = (await db.query('SELECT segment_key, is_active FROM public.services WHERE id=$1', [BANHO])).rows[0];
    assert.deepEqual([row.segment_key, row.is_active], [null, true]);
  });
};
