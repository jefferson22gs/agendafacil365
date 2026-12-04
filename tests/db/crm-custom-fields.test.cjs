const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');
const migration = '20261202001800_crm_custom_fields.sql';
const id = n => `00000000-0000-4000-9000-${String(n).padStart(12,'0')}`;
const [a,b,owner,other,staff,customer,c,d,admin] = Array.from({length:9},(_,i)=>id(i+1));
let db;
beforeEach(async () => {
  db = await createDb(`CREATE TABLE salons(id uuid PRIMARY KEY, owner_id uuid, name text);
    CREATE TABLE clients(id uuid PRIMARY KEY, salon_id uuid, name text);
    CREATE TABLE user_roles(user_id uuid, role text, salon_id uuid);
    CREATE TABLE super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
    CREATE TABLE services(id uuid PRIMARY KEY, salon_id uuid, name text, price numeric, duration_minutes int, is_active boolean DEFAULT true);
    CREATE TABLE appointments(id uuid PRIMARY KEY, salon_id uuid, service_id uuid, professional_id uuid, date date, start_time time, end_time time, status text);
    INSERT INTO salons VALUES ('${a}','${owner}','A'),('${b}','${other}','B');
    INSERT INTO clients VALUES ('${c}','${a}','Um'),('${d}','${b}','Dois');
    INSERT INTO user_roles VALUES ('${staff}','professional','${a}'),('${customer}','client','${a}'),('${admin}','admin','${a}');`);
  for (const f of ['20261202000100_super_admin_by_table.sql','20261202000200_multisegment_core.sql','20261202000300_multisegment_seed.sql','20261202000400_appointment_items.sql',migration]) await db.migrate(f);
});
afterEach(async () => { if (db) await db.pg.close(); });
const define = (key, type='text', options=[], required=false, segment=null, uid=owner, salon=a) => db.as(uid,
  'SELECT crm_define_custom_field($1,$2,$3,$4,$5,$6,$7,$8) id', [salon,key,key,type,options,required,0,segment]).then(r=>r.rows[0].id);
const save = (patch, uid=staff, salon=a, client=c) => db.as(uid,'SELECT crm_save_custom_fields($1,$2,$3)',[salon,client,JSON.stringify(patch)]);
const read = (uid=staff, salon=a, client=c) => db.as(uid,'SELECT crm_get_custom_fields($1,$2) form',[salon,client]).then(r=>r.rows[0].form);

test('cinco tipos, obrigatórios, persistência parcial e rollback do formulário inválido', async () => {
  const t=await define('texto','text',[],true), n=await define('numero','number'), dt=await define('data','date'),
    flag=await define('flag','boolean'), sel=await define('turno','select',['Manhã','Tarde']);
  await assert.rejects(save({[n]:2}),/required_field/);
  const values = {[t]:'Balcão',[n]:0,[dt]:'2028-02-29',[flag]:false,[sel]:'Tarde'};
  await save(values);
  for(const [field,bad] of [[n,'1'],[dt,'2027-02-29'],[dt,'12/03/2027'],[flag,'false'],[sel,'Noite'],[t,{}],[t,'   '],[t,null]]) {
    await assert.rejects(save({[sel]:'Manhã',[field]:bad}),/invalid_field_value|required_field/);
    assert.deepEqual((await read()).values,values);
  }
  await save({[flag]:null}); delete values[flag];
  assert.deepEqual((await read()).values,values);
  await db.migrate(migration); assert.deepEqual((await read()).values,values);
});

test('só dono configura; banco rejeita definições ambíguas, duplicatas e opções impróprias', async () => {
  for(const uid of [staff,admin,customer,other]) await assert.rejects(define('abc','text',[],false,null,uid),/forbidden/);
  for(const opts of [[],['X','X'],['   '],[null]]) await assert.rejects(define('lista','select',opts),/invalid_options/);
  await assert.rejects(define('total','number',['dez']),/invalid_options/);
  await assert.rejects(define('a/b'),/check constraint|invalid_definition/);
  await define('referencia'); await assert.rejects(define('referencia'),/duplicate key/);
  await define('referencia','text',[],false,null,other,b);
});

test('isolamento de salão, usuário, cliente, escrita direta e módulo', async () => {
  const field=await define('origem'); await save({[field]:'Site'});
  const foreign=await define('origem','text',[],false,null,other,b);
  for(const uid of [other,customer,null]) {
    await assert.rejects(read(uid),/forbidden|permission denied/);
    await assert.rejects(save({[field]:'X'},uid),/forbidden|permission denied/);
  }
  await assert.rejects(save({[foreign]:'X'}),/invalid_field/);
  await assert.rejects(read(staff,a,d),/client_not_found/);
  await assert.rejects(save({},staff,a,d),/client_not_found/);
  await assert.rejects(db.as(staff,'DELETE FROM crm_client_field_values'),/permission denied/);
  assert.deepEqual((await db.as(other,'SELECT * FROM crm_client_field_values')).rows,[]);
  await db.query("INSERT INTO tenant_modules(salon_id,module_key,enabled) VALUES ($1,'crm',false)",[a]);
  await assert.rejects(save({[field]:null}),/module_disabled/);
  await assert.rejects(define('novo'),/module_disabled/);
  assert.equal((await read()).values[field],'Site');
});

test('escopo global, segmentos atribuídos e desativados, sem vazamento por tabela', async () => {
  const seg=(await db.query('SELECT key FROM business_segments WHERE is_active ORDER BY key LIMIT 1')).rows[0].key;
  await assert.rejects(define('canal','text',[],false,seg),/invalid_segment/);
  await db.query('INSERT INTO tenant_segments(salon_id,segment_key) VALUES ($1,$2)',[a,seg]);
  const global=await define('geral'), scoped=await define('canal','text',[],true,seg);
  await save({[scoped]:'Loja'});
  assert.equal((await read()).fields.length,2);
  await db.query('DELETE FROM tenant_segments WHERE salon_id=$1',[a]);
  const form=await read(); assert.deepEqual(form.fields.map(f=>f.id),[global]); assert.deepEqual(form.values,{});
  assert.deepEqual((await db.as(staff,'SELECT * FROM crm_client_field_values')).rows,[]);
  await assert.rejects(save({[scoped]:'Site'}),/invalid_field/); await save({[global]:'OK'});
});
