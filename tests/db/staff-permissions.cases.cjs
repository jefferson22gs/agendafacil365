// Casos de tests/db/staff-permissions.test.cjs.
module.exports = ({ test, assert, setup, SALON, OWNER, OTHER, PRO, SUPER, CLI }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  const grantAll = async (db) => {
    for (const m of ['estoque', 'financeiro_completo']) await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, m, 'piloto de permissões']);
  };

  test('sem função: profissional não acessa financeiro, estoque nem planos (comportamento de antes)', async () => {
    const db = await setup({ grant: false });
    await grantAll(db);
    assert.match(await db.rejects(PRO, 'SELECT public.fin_list($1)', [SALON]), /forbidden/);
    assert.match(await db.rejects(PRO, 'SELECT public.inv_overview($1)', [SALON]), /forbidden/);
    assert.match(await db.rejects(PRO, 'SELECT public.mb_save_plan($1,NULL,$2,$3,$4,NULL,NULL,NULL,0)', [SALON, 'Plano', 'monthly', 100]), /forbidden/);
    assert.deepEqual(await one(db, PRO, 'SELECT public.my_permissions($1) r', [SALON]), []);
    assert.ok((await one(db, OWNER, 'SELECT public.my_permissions($1) r', [SALON])).includes('finance.manage'), 'dono pode tudo administrativo');
  });

  test('função financeiro: vê contas, não estoque; estoquista: estoque, não contas; recepção: planos', async () => {
    const db = await setup({ grant: false });
    await grantAll(db);
    await one(db, OWNER, 'SELECT public.staff_set_role($1,$2,$3) r', [SALON, PRO, 'finance']);
    assert.ok(Array.isArray(await one(db, PRO, 'SELECT public.fin_list($1) r', [SALON])));
    assert.match(await db.rejects(PRO, 'SELECT public.inv_overview($1)', [SALON]), /forbidden/);
    await one(db, OWNER, 'SELECT public.staff_set_role($1,$2,$3) r', [SALON, PRO, 'stock']);
    assert.ok(await one(db, PRO, 'SELECT public.inv_overview($1) r', [SALON]));
    assert.match(await db.rejects(PRO, 'SELECT public.fin_list($1)', [SALON]), /forbidden/);
    await one(db, OWNER, 'SELECT public.staff_set_role($1,$2,$3) r', [SALON, PRO, 'receptionist']);
    assert.ok(await one(db, PRO, 'SELECT public.mb_save_plan($1,NULL,$2,$3,$4,NULL,NULL,NULL,0) r', [SALON, 'Plano', 'monthly', 100]));
    assert.match(await db.rejects(PRO, 'SELECT public.fin_list($1)', [SALON]), /forbidden/);
    await one(db, OWNER, 'SELECT public.staff_set_role($1,$2,NULL) r', [SALON, PRO]);
    assert.match(await db.rejects(PRO, 'SELECT public.inv_overview($1)', [SALON]), /forbidden/, 'remover função volta ao padrão');
    const audit = (await db.query('SELECT old_role, new_role FROM public.staff_role_audit ORDER BY created_at')).rows.map((r) => [r.old_role, r.new_role]);
    assert.deepEqual(audit, [[null, 'finance'], ['finance', 'stock'], ['stock', 'receptionist'], ['receptionist', null]]);
  });

  test('só dono/admin define; não muda a si mesmo; função só para equipe; outro salão não; nenhuma função vê clínico', async () => {
    const db = await setup({ grant: false });
    assert.match(await db.rejects(PRO, 'SELECT public.staff_set_role($1,$2,$3)', [SALON, PRO, 'manager']), /forbidden/);
    assert.match(await db.rejects(OTHER, 'SELECT public.staff_set_role($1,$2,$3)', [SALON, PRO, 'manager']), /forbidden/);
    assert.match(await db.rejects(OWNER, 'SELECT public.staff_set_role($1,$2,$3)', [SALON, OWNER, 'manager']), /cannot_change_self/);
    assert.match(await db.rejects(OWNER, 'SELECT public.staff_set_role($1,$2,$3)', [SALON, OTHER, 'manager']), /not_staff/);
    assert.match(await db.rejects(OWNER, 'SELECT public.staff_set_role($1,$2,$3)', [SALON, PRO, 'super']), /invalid_role/);
    const list = await one(db, OWNER, 'SELECT public.staff_list($1) r', [SALON]);
    assert.ok(list.some((m) => m.user_id === PRO && m.base_role === 'professional'));
    const perms = (await db.query('SELECT DISTINCT perm FROM public.staff_role_permissions')).rows.map((r) => r.perm);
    assert.ok(!perms.some((p) => p.startsWith('clinical')), 'nenhuma função dá acesso clínico');
    assert.match(await db.rejects(OWNER, 'SELECT * FROM public.staff_roles'), /permission denied/);
  });
};
