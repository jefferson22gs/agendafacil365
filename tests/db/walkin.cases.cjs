// Casos de tests/db/walkin.test.cjs.
module.exports = ({ test, assert, setup, SALON, SALON_B, OWNER, OTHER, PRO, CLIENT_USER, ANA, BETO, CAIO, CORTE, BARBA, SERV_B, CLI }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
  let seq = 0;
  const add = (db, uid, name, service, pro = null, client = null, key = `walkin-key-${String(++seq).padStart(4, '0')}`) =>
    one(db, uid, 'SELECT public.walkin_add($1,$2,$3,$4,$5,$6) r', [SALON, client, name, service, pro, key]);
  const list = (db, uid = OWNER) => one(db, uid, 'SELECT public.walkin_list($1) r', [SALON]);
  const seat = (db, uid, entry, pro, reason = null) => one(db, uid, 'SELECT public.walkin_seat($1,$2,$3,$4) r', [SALON, entry, pro, reason]);
  // Agendamento de hoje (hora local do salão) para ocupar o profissional.
  const busy = (db, pro, fromMin, toMin) => db.query(`INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    SELECT $1, $2, $3, 'Agendado', public.walkin_local_now($1)::date, (date_trunc('minute', public.walkin_local_now($1)) + make_interval(mins => $4))::time,
           (date_trunc('minute', public.walkin_local_now($1)) + make_interval(mins => $5))::time, 'confirmed'`, [SALON, CORTE, pro, fromMin, toMin]);

  test('fila: senhas em ordem de chegada, quantos na frente, mesma chave não duplica e cliente cadastrado leva o nome', async () => {
    const db = await setup();
    const a = await add(db, OWNER, 'João', CORTE, null, null, 'walkin-same-key-01');
    assert.equal(await add(db, OWNER, 'João', CORTE, null, null, 'walkin-same-key-01'), a, 'clique duplo = mesma senha');
    await add(db, PRO, '', BARBA, BETO, CLI);
    const q = await list(db);
    assert.deepEqual(q.map((r) => [r.ticket, r.client_name, r.ahead]), [[1, 'João', 0], [2, 'Marcos Lima', 1]]);
    assert.deepEqual(q[0].free_now.map((p) => p.name), ['Ana', 'Beto'], 'corte: qualquer profissional livre');
    assert.deepEqual(q[1].free_now.map((p) => p.name), ['Beto'], 'barba: só quem faz e foi pedido');
    assert.ok(!JSON.stringify(q).includes('phone'), 'fila não guarda telefone');
  });

  test('atender: cria agendamento confirmado de agora, já em atendimento na recepção; repetir devolve o mesmo', async () => {
    const db = await setup();
    const e = await add(db, OWNER, 'João', CORTE);
    const r = await seat(db, OWNER, e, ANA);
    assert.equal(r.repeated, false);
    assert.equal((await seat(db, OWNER, e, ANA)).repeated, true);
    const ap = (await db.query(`SELECT a.status::text s, a.professional_id, a.client_phone, a.final_price::numeric p, extract(epoch FROM a.end_time - a.start_time)::int / 60 d,
      a.date = public.walkin_local_now(a.salon_id)::date hoje, c.stage FROM public.appointments a JOIN public.appointment_checkins c ON c.appointment_id = a.id WHERE a.id = $1`, [r.appointment_id])).rows[0];
    assert.deepEqual([ap.s, ap.professional_id, ap.client_phone, Number(ap.p), ap.hoje, ap.stage], ['confirmed', ANA, null, 50, true, 'in_service']);
    assert.equal(ap.d, 30);
    assert.equal((await db.query('SELECT count(*)::int n FROM public.appointments')).rows[0].n, 1);
    const q = await list(db);
    assert.equal(q[0].status, 'seated');
    // Finalizar segue pela recepção.
    assert.equal(await one(db, OWNER, 'SELECT public.advance_reception($1,$2,$3) r', [SALON, r.appointment_id, 'done']), 'done');
  });

  test('preço do profissional para o serviço vale no encaixe', async () => {
    const db = await setup();
    const e = await add(db, OWNER, 'Rui', BARBA);
    const r = await seat(db, OWNER, e, BETO);
    assert.equal(Number((await db.query('SELECT final_price FROM public.appointments WHERE id=$1', [r.appointment_id])).rows[0].final_price), 35);
  });

  test('ordem de chegada: pular quem chegou antes exige motivo, que fica registrado', async () => {
    const db = await setup();
    await add(db, OWNER, 'Primeiro', CORTE);
    const second = await add(db, OWNER, 'Segundo', CORTE);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, second, ANA, null]), /not_next_in_line/);
    await seat(db, OWNER, second, ANA, 'Primeiro foi ao caixa');
    assert.equal((await db.query('SELECT skip_reason FROM public.walkin_queue WHERE id=$1', [second])).rows[0].skip_reason, 'Primeiro foi ao caixa');
  });

  test('quem espera outro profissional (ou serviço que este não faz) não trava a fila dele', async () => {
    const db = await setup();
    await add(db, OWNER, 'Quer o Beto', CORTE, BETO);
    await add(db, OWNER, 'Barba', BARBA);
    const third = await add(db, OWNER, 'Qualquer um', CORTE);
    assert.equal((await seat(db, OWNER, third, ANA)).repeated, false, 'Ana não faz barba e o primeiro espera o Beto');
  });

  test('profissional ocupado, bloqueado, inativo, de outro salão ou sem o serviço é recusado', async () => {
    const db = await setup();
    const e = await add(db, OWNER, 'João', CORTE);
    await busy(db, ANA, 10, 40);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, e, ANA, null]), /professional_busy/, 'agendamento começa antes do corte terminar');
    await db.query(`INSERT INTO public.schedule_blocks(salon_id, professional_id, start_date, end_date, reason)
      VALUES ($1,$2,public.walkin_local_now($1)::date,public.walkin_local_now($1)::date,'Folga')`, [SALON, BETO]);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, e, BETO, null]), /professional_busy/, 'folga');
    assert.deepEqual((await list(db))[0].free_now, []);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, e, CAIO, null]), /invalid_professional/);
    const b = await add(db, OWNER, 'Barba', BARBA);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, b, ANA, 'teste de motivo']), /invalid_professional/);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_add($1,$2,$3,$4,$5,$6)', [SALON, null, 'X', BARBA, ANA, 'walkin-bad-pro-01']), /invalid_professional/);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_add($1,$2,$3,$4,$5,$6)', [SALON, null, 'X', SERV_B, null, 'walkin-bad-svc-01']), /invalid_service/);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_add($1,$2,$3,$4,$5,$6)', [SALON, null, '  ', CORTE, null, 'walkin-no-name-1']), /name_required/);
  });

  test('profissional em atendimento não recebe outro encaixe até finalizar', async () => {
    const db = await setup();
    const a = await add(db, OWNER, 'A', CORTE);
    const b = await add(db, OWNER, 'B', CORTE);
    const r = await seat(db, OWNER, a, ANA);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, b, ANA, null]), /professional_busy/);
    await one(db, OWNER, 'SELECT public.advance_reception($1,$2,$3) r', [SALON, r.appointment_id, 'done']);
    // Terminou antes do previsto: o agendamento concluído não ocupa mais o horário.
    assert.equal((await seat(db, OWNER, b, ANA)).repeated, false);
  });

  test('desistência tira da fila e não deixa atender; repetir é idempotente', async () => {
    const db = await setup();
    const e = await add(db, OWNER, 'João', CORTE);
    assert.equal(await one(db, OWNER, 'SELECT public.walkin_leave($1,$2,$3) r', [SALON, e, null]), 'left');
    assert.equal(await one(db, OWNER, 'SELECT public.walkin_leave($1,$2,$3) r', [SALON, e, null]), 'left');
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, e, ANA, null]), /entry_closed/);
    assert.equal((await list(db))[0].end_reason, 'Desistiu');
  });

  test('permissões: profissional opera; cliente, outro dono e anônimo não; ninguém grava direto na tabela', async () => {
    const db = await setup();
    const e = await add(db, PRO, 'João', CORTE);
    for (const u of [CLIENT_USER, OTHER]) {
      assert.match(await db.rejects(u, 'SELECT public.walkin_add($1,$2,$3,$4,$5,$6)', [SALON, null, 'X', CORTE, null, 'walkin-perm-key-1']), /forbidden/);
      assert.match(await db.rejects(u, 'SELECT public.walkin_list($1)', [SALON]), /forbidden/);
      assert.match(await db.rejects(u, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON, e, ANA, null]), /forbidden/);
    }
    assert.match(await db.rejects(null, 'SELECT public.walkin_list($1)', [SALON]), /permission denied/);
    assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.walkin_queue')).rows[0].n, 0);
    assert.match(await db.rejects(OWNER, `UPDATE public.walkin_queue SET status = 'left'`), /permission denied/);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_free_now($1,$2,$3)', [SALON, CORTE, ANA]), /permission denied/);
    // Senha de outro salão não é encontrada.
    assert.match(await db.rejects(OTHER, 'SELECT public.walkin_seat($1,$2,$3,$4)', [SALON_B, e, CAIO, null]), /entry_not_found/);
  });

  test('módulo recepção desligado: fila recusada no servidor', async () => {
    const db = await setup();
    await one(db, OWNER, `SELECT public.provision_tenant($1,'barbearia','{}','{}','[{"key":"recepcao","enabled":false}]',false,'req-walkin-off-1') r`, [SALON]);
    assert.match(await db.rejects(OWNER, 'SELECT public.walkin_add($1,$2,$3,$4,$5,$6)', [SALON, null, 'X', CORTE, null, 'walkin-mod-off-1']), /module_disabled/);
  });

  test('migration reaplicada não falha nem duplica o mapa de fusão', async () => {
    const db = await setup();
    await add(db, OWNER, 'João', CORTE);
    await db.migrate('20261202003700_walkin_queue.sql');
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.crm_merge_reference_map() WHERE tbl = 'walkin_queue'`)).rows[0].n, 1);
    assert.equal((await list(db)).length, 1);
  });

  test('fusão de clientes leva a senha para o cliente mantido', async () => {
    const db = await setup();
    const dup = (await db.query(`INSERT INTO public.clients(salon_id, name) VALUES ($1, 'Marcos L.') RETURNING id`, [SALON])).rows[0].id;
    await add(db, OWNER, '', CORTE, null, dup);
    const p = await one(db, OWNER, 'SELECT public.crm_merge_preview($1,$2,$3) r', [SALON, CLI, dup]);
    await one(db, OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5,$6) r', [SALON, CLI, dup, p.version, 'merge_walkin_key_0001', 'duplicado']);
    assert.equal((await db.query('SELECT client_id FROM public.walkin_queue')).rows[0].client_id, CLI);
  });
};
