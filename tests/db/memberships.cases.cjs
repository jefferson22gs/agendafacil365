// Casos de tests/db/memberships.test.cjs (separados para manter o cabeçalho de fixtures igual ao do estoque).
module.exports = ({ test, assert, setup, SALON, OWNER, OTHER, PRO, SUPER, CLI, COLOR, PROF }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  const ymd = (d) => d.toISOString().slice(0, 10);
  async function sessionWith(db, date) {
    const r = await db.query(`INSERT INTO public.group_sessions(salon_id, professional_id, service_id, session_date, start_time, end_time, capacity)
      VALUES ($1,$2,$3,$4,'07:00','08:00',10) RETURNING id`, [SALON, PROF, COLOR, date]);
    const enr = await db.query('INSERT INTO public.group_enrollments(salon_id, session_id, client_id) VALUES ($1,$2,$3) RETURNING id', [SALON, r.rows[0].id, CLI]);
    return enr.rows[0].id;
  }
  const state = (db, m) => db.query('SELECT credits_left, makeups_left FROM public.mb_memberships WHERE id=$1', [m]).then((r) => r.rows[0]);
  const plan = (db, name, kind, price, perWeek, credits, days, makeups) =>
    one(db, OWNER, 'SELECT public.mb_save_plan($1,NULL,$2,$3,$4,$5,$6,$7,$8) r', [SALON, name, kind, price, perWeek, credits, days, makeups]);

  test('pacote de créditos: presença consome 1 crédito uma vez; sem crédito recusa; aula futura recusa', async () => {
    const db = await setup({ grant: false });
    const p = await plan(db, 'Pacote 2 aulas', 'credits', 12000, null, 2, 30, 1);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_save_plan($1,NULL,$2,$3,$4,NULL,NULL,NULL,0)', [SALON, 'Sem créditos', 'credits', 100]), /invalid_plan/);
    const m = await one(db, OWNER, 'SELECT public.mb_enroll($1,$2,$3) r', [SALON, CLI, p]);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_enroll($1,$2,$3)', [SALON, CLI, p]), /already_enrolled/);
    const today = ymd(new Date());
    const e1 = await sessionWith(db, today), e2 = await sessionWith(db, today), e3 = await sessionWith(db, today);
    assert.equal((await one(db, PRO, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, e1, 'present'])).credit_used, true);
    assert.equal((await one(db, OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, e1, 'present'])).repeated, true);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3)', [SALON, e1, 'absent']), /attendance_already_marked/);
    assert.equal((await state(db, m)).credits_left, 1, 'repetição não consome de novo');
    await one(db, OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, e2, 'present']);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3)', [SALON, e3, 'present']), /no_credits/);
    const future = await sessionWith(db, ymd(new Date(Date.now() + 3 * 86400000)));
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3)', [SALON, future, 'present']), /session_in_future/);
    assert.equal((await db.query('SELECT status FROM public.group_enrollments WHERE id=$1', [e1])).rows[0].status, 'attended');
  });

  test('reposição: falta avisada usa o limite do plano; falta sem aviso não; concorrência não consome duas vezes', async () => {
    const db = await setup({ grant: false });
    const p = await plan(db, 'Mensal 2x', 'monthly', 19900, 2, null, null, 1);
    const m = await one(db, OWNER, 'SELECT public.mb_enroll($1,$2,$3) r', [SALON, CLI, p]);
    const t = ymd(new Date());
    const a = await one(db, OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, await sessionWith(db, t), 'absent_notice']);
    const b = await one(db, OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, await sessionWith(db, t), 'absent_notice']);
    assert.deepEqual([a.makeup, b.makeup], [true, false], 'só 1 reposição no plano');
    assert.equal((await one(db, OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, await sessionWith(db, t), 'absent'])).makeup, false);
    assert.equal((await state(db, m)).makeups_left, 0);
    const p2 = await plan(db, 'Avulso 1', 'credits', 5000, null, 1, 30, 0);
    await one(db, OWNER, 'SELECT public.mb_enroll($1,$2,$3) r', [SALON, CLI, p2]);
    const x = await sessionWith(db, t), y = await sessionWith(db, t);
    const res = await Promise.allSettled([x, y].map((e) => one(db, OWNER, 'SELECT public.mb_mark_attendance($1,$2,$3) r', [SALON, e, 'present'])));
    assert.equal(res.filter((r) => r.status === 'fulfilled' && r.value.credit_used).length, 1, 'último crédito usado uma vez só');
  });

  test('mensalidades: uma por matrícula e mês; com financeiro vira conta a receber; repetir não duplica', async () => {
    const db = await setup({ grant: false });
    await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'financeiro_completo', 'financeiro do piloto']);
    const p = await plan(db, 'Mensal livre', 'monthly', 25000, null, null, null, 0);
    await one(db, OWNER, 'SELECT public.mb_enroll($1,$2,$3) r', [SALON, CLI, p]);
    const period = ymd(new Date()).slice(0, 7);
    const g1 = await one(db, OWNER, 'SELECT public.mb_generate_charges($1,$2) r', [SALON, period]);
    const g2 = await one(db, OWNER, 'SELECT public.mb_generate_charges($1,$2) r', [SALON, period]);
    assert.deepEqual([g1.created, g2.created, g1.finance], [1, 0, true]);
    const fin = (await db.query(`SELECT kind, total_cents FROM public.fin_entries WHERE source='membership'`)).rows;
    assert.deepEqual(fin.map((f) => [f.kind, Number(f.total_cents)]), [['receivable', 25000]]);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_generate_charges($1,$2)', [SALON, '2026-13']), /invalid_period/);
    assert.equal((await one(db, OWNER, 'SELECT public.mb_overview($1) r', [SALON])).charges[0].count, 1);
  });

  test('papéis e isolamento: profissional marca presença mas não cria plano; outro salão e anônimo não', async () => {
    const db = await setup({ grant: false });
    assert.match(await db.rejects(PRO, 'SELECT public.mb_save_plan($1,NULL,$2,$3,$4,NULL,NULL,NULL,0)', [SALON, 'Plano', 'monthly', 100]), /forbidden/);
    assert.match(await db.rejects(OTHER, 'SELECT public.mb_overview($1)', [SALON]), /forbidden/);
    assert.match(await db.rejects(null, 'SELECT public.mb_overview($1)', [SALON]), /permission denied/);
    const p = await plan(db, 'Plano', 'monthly', 100, null, null, null, 0);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_enroll($1,$2,$3)', [SALON, 'e0000000-0000-0000-0000-0000000000ff', p]), /client_not_found/);
    const m = await one(db, OWNER, 'SELECT public.mb_enroll($1,$2,$3) r', [SALON, CLI, p]);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_set_status($1,$2,$3,NULL)', [SALON, m, 'ended']), /reason_required/);
    assert.equal(await one(db, OWNER, 'SELECT public.mb_set_status($1,$2,$3,$4) r', [SALON, m, 'ended', 'Mudou de cidade']), 'ended');
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_set_status($1,$2,$3,NULL)', [SALON, m, 'active']), /membership_ended/);
    await db.exec(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ('${SALON}', 'matriculas', false)`);
    assert.match(await db.rejects(OWNER, 'SELECT public.mb_overview($1)', [SALON]), /module_disabled/);
  });
};
