// Casos de tests/db/support-mode.test.cjs.
module.exports = ({ test, assert, setup, SALON, OWNER, OTHER, PRO, SUPER }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  const REASON = 'Cliente não consegue ver horários no link';

  test('pré-visualização: só configuração e contagens, sem dado pessoal; só Super Admin; fica registrada', async () => {
    const db = await setup({ grant: false });
    const p = await one(db, SUPER, 'SELECT public.sa_support_preview($1) r', [SALON]);
    assert.equal(p.salon, 'Studio Bela');
    assert.ok(Array.isArray(p.active_modules) && p.active_modules.includes('agenda'));
    assert.equal(p.counts.clients, 1);
    assert.ok(!JSON.stringify(p).includes('Maria'), 'nenhum nome de cliente');
    assert.match(await db.rejects(OWNER, 'SELECT public.sa_support_preview($1)', [SALON]), /forbidden/);
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.support_events WHERE action='previewed'`)).rows[0].n, 1);
  });

  test('sessão: sem aprovação não lê; dono aprova; leitura mascarada; dono encerra; tudo auditado', async () => {
    const db = await setup({ grant: false });
    assert.match(await db.rejects(SUPER, 'SELECT public.sa_support_request($1,$2,30)', [SALON, 'curto']), /reason_required/);
    assert.match(await db.rejects(SUPER, 'SELECT public.sa_support_request($1,$2,999)', [SALON, REASON]), /invalid_duration/);
    const sid = await one(db, SUPER, 'SELECT public.sa_support_request($1,$2,30) r', [SALON, REASON]);
    assert.match(await db.rejects(SUPER, 'SELECT public.sa_support_request($1,$2,30)', [SALON, REASON]), /support_already_open/);
    assert.equal((await one(db, SUPER, 'SELECT public.sa_support_view($1) r', [SALON])).authorized, false);
    assert.match(await db.rejects(PRO, 'SELECT public.support_decide($1,$2,true)', [SALON, sid]), /forbidden/);
    assert.match(await db.rejects(OTHER, 'SELECT public.support_decide($1,$2,true)', [SALON, sid]), /forbidden/);
    const st = await one(db, OWNER, 'SELECT public.support_status($1) r', [SALON]);
    assert.equal(st.open.status, 'pending');
    assert.equal(await one(db, OWNER, 'SELECT public.support_decide($1,$2,true) r', [SALON, sid]), 'active');
    await db.query(`UPDATE public.appointments SET date = current_date + 1 WHERE salon_id = $1`, [SALON]);
    const v = await one(db, SUPER, 'SELECT public.sa_support_view($1) r', [SALON]);
    assert.ok(v.upcoming.length >= 1);
    assert.equal(v.upcoming[0].client, 'M.', 'nome mascarado');
    assert.ok(!JSON.stringify(v).includes('Maria'));
    assert.ok(await one(db, OWNER, 'SELECT public.support_end($1) r', [SALON]));
    assert.equal((await one(db, SUPER, 'SELECT public.sa_support_view($1) r', [SALON])).authorized, false);
    const actions = (await db.query('SELECT action FROM public.support_events WHERE session_id=$1 ORDER BY created_at', [sid])).rows.map((r) => r.action);
    assert.deepEqual(actions, ['requested', 'approved', 'viewed', 'ended']);
    assert.match(await db.query('DELETE FROM public.support_events').then(() => 'apagou', (e) => e.message), /immutable/);
  });

  test('prazo: sessão vencida expira sozinha; recusa impede leitura; tabelas fechadas ao acesso direto', async () => {
    const db = await setup({ grant: false });
    const sid = await one(db, SUPER, 'SELECT public.sa_support_request($1,$2,15) r', [SALON, REASON]);
    await one(db, OWNER, 'SELECT public.support_decide($1,$2,true) r', [SALON, sid]);
    await db.query(`UPDATE public.support_sessions SET expires_at = now() - interval '1 minute' WHERE id = $1`, [sid]);
    assert.equal((await one(db, SUPER, 'SELECT public.sa_support_view($1) r', [SALON])).authorized, false);
    assert.equal((await db.query('SELECT status FROM public.support_sessions WHERE id=$1', [sid])).rows[0].status, 'expired');
    const s2 = await one(db, SUPER, 'SELECT public.sa_support_request($1,$2,15) r', [SALON, REASON]);
    assert.equal(await one(db, OWNER, 'SELECT public.support_decide($1,$2,false) r', [SALON, s2]), 'denied');
    assert.equal((await one(db, SUPER, 'SELECT public.sa_support_view($1) r', [SALON])).authorized, false);
    assert.match(await db.rejects(OWNER, 'SELECT * FROM public.support_sessions'), /permission denied/);
    assert.match(await db.rejects(SUPER, 'SELECT * FROM public.support_events'), /permission denied/);
  });
};
