// Casos de tests/db/sa-metrics.test.cjs.
module.exports = ({ test, assert, setup, SALON, SALON_B, SALON_L, OWNER, OTHER, PRO, SUPER, CLI }) => {
  const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);

  test('métricas: empresas, legado x segmento, segmentos e adoção de módulos', async () => {
    const db = await setup({ grant: false });
    await one(db, OWNER, `SELECT public.provision_tenant($1,'barbearia','{pet_shop}','{}','[]',false,'req-sam-000001') r`, [SALON]);
    const m = await one(db, SUPER, 'SELECT public.sa_platform_metrics() r');
    assert.deepEqual([m.companies.total, m.companies.legacy, m.companies.multi_segment], [3, 2, 1]);
    const barb = m.segments.find((s) => s.key === 'barbearia'), pet = m.segments.find((s) => s.key === 'pet_shop');
    assert.deepEqual([barb.primary, barb.total, pet.primary, pet.total], [1, 1, 0, 1]);
    assert.equal(m.segments.length, 25);
    const mod = (k) => m.modules.find((x) => x.key === k);
    assert.equal(mod('estoque').companies, 0, 'opt-in sem liberação não conta');
    assert.equal(mod('comandas').companies, 3, 'legado + barbearia');
    assert.ok(!m.modules.some((x) => ['prontuario', 'odontograma', 'convenios'].includes(x.key)), 'restritos fora da adoção');
    assert.ok(m.usage_30d.appointments >= 0 && 'tabs_closed' in m.usage_30d);
    assert.ok(!/Maria/.test(JSON.stringify(m)), 'sem nome de cliente');
  });

  test('ficha da empresa: cadastro, configuração, contagens e uso por módulo; sem dados de clientes', async () => {
    const db = await setup({ grant: false });
    await one(db, OWNER, `SELECT public.provision_tenant($1,'salao_beleza','{}','{}','[]',false,'req-sam-000002') r`, [SALON]);
    const tab = await one(db, OWNER, 'SELECT public.tab_open($1,$2,NULL) r', [SALON, CLI]);
    assert.ok(tab);
    const f = await one(db, SUPER, 'SELECT public.sa_company_sheet($1) r', [SALON]);
    assert.equal(f.company.name, 'Studio Bela');
    assert.equal(f.company.owner_email, 'a@a.com');
    assert.equal(f.config.primary_segment, 'salao_beleza');
    assert.ok(f.config.active_modules.includes('comandas'));
    assert.deepEqual([Number(f.counts.clients), Number(f.counts.services), Number(f.counts.appointments_total)], [1, 1, 2]);
    assert.equal(Number(f.modules_usage.tabs_closed), 0);
    assert.equal(Number(f.modules_usage.walkins_30d), 0);
    assert.ok(!/Maria/.test(JSON.stringify(f)), 'ficha não lista clientes');
    assert.match(await db.rejects(SUPER, 'SELECT public.sa_company_sheet($1)', ['00000000-0000-0000-0000-000000000000']), /salon_not_found/);
  });

  test('só o Super Admin: dono, profissional e anônimo recusados; contador interno fechado e com filtro fixo', async () => {
    const db = await setup({ grant: false });
    for (const u of [OWNER, OTHER, PRO]) {
      assert.match(await db.rejects(u, 'SELECT public.sa_platform_metrics()'), /forbidden/);
      assert.match(await db.rejects(u, 'SELECT public.sa_company_sheet($1)', [SALON]), /forbidden/);
    }
    assert.match(await db.rejects(null, 'SELECT public.sa_platform_metrics()'), /permission denied/);
    assert.match(await db.rejects(SUPER, `SELECT public.sa_count('tabs', NULL, 'true')`), /permission denied/);
    assert.equal(Number((await db.query(`SELECT public.sa_count('clients', NULL) n`)).rows[0].n), 0, 'tabela fora da lista conta zero');
    await assert.rejects(db.query(`SELECT public.sa_count('tabs', NULL, '1=1; DROP TABLE public.tabs')`), /invalid_filter/);
    assert.ok(SALON_B && SALON_L);
  });
};
