const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, migration, A, B, owner, other, keep, dup, foreign, phone, phone2 } = require('./contact-preferences-fixture.cjs');
const consent = 'Aceito receber promoções neste canal.';
const prefSql = 'SELECT crm_set_contact_preference($1,$2,$3,$4,$5,$6,$7,$8) v';
const getSql = 'SELECT crm_contact_preferences_get($1,$2) v';
const scalar = async (db, uid, sql, args = []) => (await db.as(uid, sql, args)).rows[0].v;
const can = (db, channel, purpose, client = keep, salon = A) => scalar(db, 'service', 'SELECT crm_can_contact($1,$2,$3,$4) v', [salon,client,channel,purpose]);
const pref = (db, channel, purpose, state, client = keep) => scalar(db, owner, prefSql,
  [A,client,channel,purpose,state,state === 'allowed' ? 'consent' : null,state === 'allowed' ? consent : null,state === 'allowed' ? 'v1' : null]);
const get = (db, client = keep) => scalar(db, owner, getSql, [A,client]);
// Barbearia não sugere o CRM no catálogo: o dono liga o módulo, como faria pelo painel.
const segment = async db => {
  const v = await scalar(db, owner, "SELECT provision_tenant($1,'barbearia','{}','{}','[]',false,'teste-contato-2400') v", [A]);
  await db.query("INSERT INTO tenant_modules(salon_id,module_key,enabled) VALUES ($1,'crm',true) ON CONFLICT (salon_id,module_key) DO UPDATE SET enabled=true", [A]);
  return v;
};
const dispatch = (db,id) => scalar(db,'service','SELECT crm_outbox_contact_allowed($1) v',[id]);
function scenario(name, fn) {
  test(name, async t => { const db = await setup(); t.after(() => db.pg.close()); await fn(db); });
}

scenario('legado preserva marketing; opt-out e exigência explícita prevalecem, sem afetar o outro salão', async db => {
  assert.equal(await can(db,'whatsapp','marketing'), true);
  assert.equal(await can(db,'email','third_party'), false);
  await db.query('UPDATE clients SET marketing_opt_out=true WHERE id=$1',[dup]);
  assert.equal(await can(db,'email','marketing',dup), false);
  await db.as(owner,'SELECT crm_set_contact_settings($1,true)',[A]);
  assert.equal(await can(db,'email','marketing'), false);
  assert.equal(await can(db,'whatsapp','marketing',foreign,B), true);
  assert.equal((await get(db)).requires_consent, true);
});

scenario('segmentado não libera marketing sem aceite positivo específico, nem com configuração falsa', async db => {
  await segment(db);
  await db.as(owner,'SELECT crm_set_contact_settings($1,false)',[A]);
  for (const channel of ['whatsapp','email','sms','push']) assert.equal(await can(db,channel,'marketing'), false, channel);
  assert.equal((await get(db)).requires_consent, true);
  for (const basis of ['contract','legitimate_interest']) assert.match(await db.rejects(owner,prefSql,[A,keep,'whatsapp','marketing','allowed',basis,consent,'v1']),/invalid_basis/);
  assert.match(await db.rejects(owner,prefSql,[A,keep,'whatsapp','marketing','allowed','consent',' ','v1']),/consent_text_required/);
  assert.equal((await get(db)).history.length, 0);
  await pref(db,'whatsapp','marketing','allowed');
  assert.equal(await can(db,'whatsapp','marketing'), true);
  assert.equal(await can(db,'email','marketing'), false);
  assert.equal(await can(db,'whatsapp','third_party'), false);
});

scenario('operacional e lembretes independem de marketing; bloqueio é específico por canal e finalidade', async db => {
  await segment(db);
  await pref(db,'whatsapp','marketing','blocked');
  for (const purpose of ['operational','reminders']) assert.equal(await can(db,'whatsapp',purpose),true);
  await pref(db,'whatsapp','reminders','blocked');
  assert.equal(await can(db,'whatsapp','reminders'),false);
  assert.equal(await can(db,'whatsapp','operational'),true);
  assert.equal(await can(db,'email','reminders'),true);
});

scenario('PARAR: RPC do webhook suprime o número e os cadastros do salão; equipe não desfaz', async db => {
  await db.query('UPDATE clients SET phone_normalized=$1 WHERE id=$2',[phone,dup]);
  await pref(db,'whatsapp','marketing','allowed');
  const event = (await db.query(`INSERT INTO whatsapp_webhook_events VALUES (gen_random_uuid(),$1,$2,'processing') RETURNING id`,[A,phone])).rows[0].id;
  const item = await wa(db, 'marketing','promo');
  await db.as('service','SELECT whatsapp_set_marketing_opt_out($1)',[event]);
  assert.equal((await db.query('SELECT status FROM whatsapp_outbox WHERE id=$1',[item])).rows[0].status,'cancelled');
  assert.deepEqual((await db.query('SELECT salon_id,phone FROM whatsapp_marketing_suppression')).rows,[{salon_id:A,phone}]);
  for (const id of [keep,dup]) {
    const info = await get(db,id);
    assert.equal(info.opt_out,true); assert.equal(info.suppressed,true);
    assert.ok(info.history.some(e => e.source === 'whatsapp_keyword' && e.state === 'blocked' && e.purpose === 'marketing'));
    assert.equal(await can(db,'email','marketing',id),false);
    assert.equal(await can(db,'whatsapp','operational',id),true);
  }
  assert.equal(await can(db,'whatsapp','marketing',foreign,B),true);
  assert.match(await db.rejects(owner,prefSql,[A,keep,'whatsapp','marketing','allowed','consent',consent,'v1']),/client_opted_out/);
});

scenario('fusão: bloqueio vence o aceite do principal, autorização do absorvido só permanece no histórico', async db => {
  await segment(db);
  await pref(db,'email','marketing','allowed');
  await pref(db,'email','marketing','blocked',dup);
  await pref(db,'whatsapp','marketing','allowed',dup);
  const before = (await db.query('SELECT id FROM crm_contact_preference_events WHERE client_id=$1',[dup])).rows.map(r=>r.id);
  const p = await scalar(db,owner,'SELECT crm_merge_preview($1,$2,$3) v',[A,keep,dup]);
  await db.as(owner,'SELECT crm_merge_clients($1,$2,$3,$4,$5)',[A,keep,dup,p.version,'merge_contato_2400']);
  const info = await get(db);
  assert.deepEqual(info.preferences.map(x=>[x.channel,x.state,x.source]),[['email','blocked','merge']]);
  assert.equal(await can(db,'whatsapp','marketing'),false);
  assert.equal(await can(db,'email','marketing'),false);
  assert.equal(before.length,2);
  // Histórico é imutável: os eventos continuam no cadastro de origem (a fusão não troca o titular da auditoria).
  assert.equal((await db.query('SELECT id FROM crm_contact_preference_events WHERE client_id=$1 AND id=ANY($2::uuid[])',[dup,before])).rows.length,2);
  assert.equal((await get(db,dup)).preferences.length,0);
});

scenario('importação: criar e atualizar cliente não infere autorização nem substitui bloqueio', async db => {
  await segment(db);
  await pref(db,'email','marketing','blocked');
  const rows = [{row:1,name:'Cliente A',phone,email:'a@example.invalid'},{row:2,name:'Importado',email:'novo@example.invalid',phone:'+12025550103'}];
  const r = await scalar(db,owner,"SELECT crm_import_clients($1,$2::jsonb,true,'csv','teste.csv') v",[A,JSON.stringify(rows)]);
  assert.equal(r.created,1);
  const imported = (await db.query('SELECT id,marketing_consent_at FROM clients WHERE salon_id=$1 AND email=$2',[A,'novo@example.invalid'])).rows[0];
  assert.equal(imported.marketing_consent_at,null);
  assert.equal(await can(db,'whatsapp','marketing',imported.id),false);
  assert.deepEqual((await get(db,imported.id)).history,[]);
  assert.deepEqual((await get(db)).preferences.map(e=>[e.channel,e.state]),[['email','blocked']]);
});

scenario('isolamento e histórico: RLS, RPCs e escrita direta; reaplicar não reescreve eventos', async db => {
  await pref(db,'email','marketing','allowed'); await pref(db,'email','marketing','blocked');
  await db.migrate(migration);
  const events = (await db.as(owner,'SELECT state,basis,consent_text,consent_version,actor FROM crm_contact_preference_events WHERE client_id=$1 ORDER BY state',[keep])).rows;
  assert.deepEqual(events,[{state:'allowed',basis:'consent',consent_text:consent,consent_version:'v1',actor:owner},{state:'blocked',basis:null,consent_text:null,consent_version:null,actor:owner}]);
  for (const table of ['crm_contact_preferences','crm_contact_preference_events']) {
    assert.equal((await db.as(other,`SELECT * FROM ${table} WHERE salon_id=$1`,[A])).rows.length,0);
    assert.match(await db.rejects(owner,`DELETE FROM ${table} WHERE client_id=$1`,[keep]),/permission denied/);
  }
  assert.match(await db.rejects('service',"UPDATE crm_contact_preference_events SET state='allowed' WHERE client_id=$1",[keep]),/permission denied|history_immutable/);
  // Mesmo com DML direto (superusuário), o gatilho impede reescrever o histórico.
  await assert.rejects(db.query("UPDATE crm_contact_preference_events SET state='allowed' WHERE client_id=$1",[keep]),/history_immutable/);
  assert.match(await db.rejects(other,getSql,[A,keep]),/forbidden/);
  assert.match(await db.rejects(other,prefSql,[A,keep,'sms','marketing','blocked',null,null,null]),/forbidden/);
  assert.match(await db.rejects(owner,getSql,[A,foreign]),/client_not_found/);
  assert.match(await db.rejects(null,getSql,[A,keep]),/permission denied/);
  assert.match(await db.rejects(owner,"SELECT crm_can_contact($1,$2,'sms','marketing')",[B,foreign]),/permission denied/);
});

async function wa(db,category,key,salon=A) {
  return (await db.query(`INSERT INTO whatsapp_outbox(salon_id,instance_id,recipient_phone,category,idempotency_key)
    SELECT salon_id,id,$2,$3,$4 FROM whatsapp_instances WHERE salon_id=$1 RETURNING id`,[salon,phone,category,key])).rows[0].id;
}
scenario('campanha e público de Status: só números autorizados entram; produtor direto também não pode despachar', async db => {
  await segment(db);
  await pref(db,'whatsapp','marketing','allowed');
  const recipients = [phone,phone2,'+12025550109'].map(phone=>({phone,name:'Teste',text:'Teste offline'}));
  const campaign = await scalar(db,'service',"SELECT whatsapp_create_campaign($1,gen_random_uuid(),'Teste',$2,now()) v",[A,JSON.stringify(recipients)]);
  assert.deepEqual((await db.query('SELECT recipient_phone FROM broadcast_queue WHERE broadcast_id=$1',[campaign])).rows,[{recipient_phone:phone}]);
  assert.deepEqual(await scalar(db,'service','SELECT whatsapp_status_audience($1) v',[A]),[phone]);
  await db.query('UPDATE clients SET phone_normalized=$1 WHERE id=$2',[phone,dup]);
  const refused = await wa(db,'marketing','direto:compartilhado');
  assert.equal((await db.query('SELECT status FROM whatsapp_outbox WHERE id=$1',[refused])).rows[0].status,'cancelled');
  assert.equal(await dispatch(db,refused),false);
});

scenario('bloqueio após enfileirar: cancela pendente e em processamento não iniciado, preserva demais itens e revalida despacho', async db => {
  const pending = await wa(db,'marketing','pendente'), leased = await wa(db,'marketing','reservado'), started = await wa(db,'marketing','iniciado');
  const reminder = await wa(db,'transactional','reminder:teste'), otherItem = await wa(db,'marketing','outro-salao',B);
  await db.query(`UPDATE whatsapp_outbox SET status='processing',claim_token=gen_random_uuid(),lease_until=now()+interval '1 minute',
    send_started_at=CASE WHEN id=$2 THEN now() END WHERE id IN ($1,$2)`,[leased,started]);
  assert.equal(await dispatch(db,pending),true);
  await pref(db,'whatsapp','marketing','blocked');
  const states = Object.fromEntries((await db.query('SELECT id,status FROM whatsapp_outbox')).rows.map(r=>[r.id,r.status]));
  assert.deepEqual(states,{[pending]:'cancelled',[leased]:'cancelled',[started]:'processing',[reminder]:'pending',[otherItem]:'pending'});
  assert.equal(await dispatch(db,started),false); assert.equal(await dispatch(db,reminder),true); assert.equal(await dispatch(db,otherItem),true);
  assert.deepEqual((await db.query('SELECT claim_token,lease_until,error_code FROM whatsapp_outbox WHERE id=$1',[leased])).rows[0],{claim_token:null,lease_until:null,error_code:'contact_preference_blocked'});
});

scenario('e-mail: revogação cancela marketing pendente, preserva operacional; claim revalida mudança na política', async db => {
  const enqueue = (kind,key) => db.query("SELECT client_email_enqueue($1,$2,'offline@example.invalid',$3,NULL,$4)",[A,kind,key,keep]);
  await enqueue('birthday','a'); await enqueue('confirmed','b');
  await pref(db,'email','marketing','blocked');
  const status = async key => (await db.query('SELECT status,error_code FROM client_email_outbox WHERE dedupe_key=$1',[key])).rows[0];
  assert.deepEqual(await status('a'),{status:'failed',error_code:'contact_preference_blocked'});
  assert.deepEqual(await status('b'),{status:'pending',error_code:null});
  assert.equal((await scalar(db,'service','SELECT client_email_claim() v')).kind,'confirmed');
  await db.query("SELECT client_email_enqueue($1,'credits','offline@example.invalid','c',NULL,$2)",[A,dup]);
  await segment(db); // item criado sob regra legada; nenhuma RPC de revogação cancelou a fila.
  assert.deepEqual(await status('c'),{status:'pending',error_code:null});
  assert.deepEqual(await scalar(db,'service','SELECT client_email_claim() v'),{skip:true});
  assert.deepEqual(await status('c'),{status:'failed',error_code:'contact_preference_blocked'});
});

scenario('aniversários WhatsApp/e-mail: rotinas reais filtram sem consentimento e não duplicam', async db => {
  await segment(db);
  // Escolhe um fuso em que agora seja meio-dia, sem depender da hora do runner.
  await db.query(`UPDATE salons SET timezone=(SELECT name FROM pg_timezone_names WHERE extract(hour FROM now() AT TIME ZONE name)=12 ORDER BY name LIMIT 1) WHERE id=$1`,[A]);
  await db.query(`UPDATE clients SET email='offline@example.invalid', birth_date=(now() AT TIME ZONE (SELECT timezone FROM salons WHERE id=$1))::date WHERE salon_id=$1`,[A]);
  await db.query('INSERT INTO whatsapp_automation_settings(salon_id,birthday_enabled) VALUES ($1,true)',[A]);
  await pref(db,'email','marketing','allowed',dup); await pref(db,'whatsapp','marketing','allowed',keep);
  for (const fn of ['whatsapp_enqueue_birthdays','client_email_enqueue_scheduled']) {
    assert.equal(await scalar(db,'service',`SELECT ${fn}() v`),1,fn);
    assert.equal(await scalar(db,'service',`SELECT ${fn}() v`),0,fn);
  }
  assert.deepEqual((await db.query('SELECT recipient_phone,status FROM whatsapp_outbox')).rows,[{recipient_phone:phone,status:'pending'}]);
  assert.deepEqual((await db.query('SELECT client_id,kind FROM client_email_outbox')).rows,[{client_id:dup,kind:'birthday'}]);
});
