const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [owner, other, staff, outsider, a, b, tutor, another, foreign] = Array.from({length: 9}, (_, i) => id(i + 1));
const migration = '20261202002000_crm_assets.sql';
const set = 'select public.set_crm_asset_module($1,$2,$3) as enabled';
const list = 'select public.crm_client_assets($1,$2) as result';
const add = 'select public.create_crm_client_asset($1,$2,$3,$4,$5) as id';
const pet = [a,tutor,'pets','Nina','Gato'];
const car = [a,tutor,'veiculos','Modelo A','abc-1234'];
async function setup(t) {
  const db = await createDb(`
    create table public.salons(id uuid primary key, owner_id uuid);
    create table public.clients(id uuid primary key, salon_id uuid not null);
    create table public.user_roles(user_id uuid, role text, salon_id uuid);
    create table public.super_admins(user_id uuid, email text);
    insert into public.salons values ('${a}','${owner}'),('${b}','${other}');
    insert into public.clients values ('${tutor}','${a}'),('${another}','${a}'),('${foreign}','${b}');
    insert into public.user_roles values ('${staff}','professional','${a}'),('${outsider}','client','${a}');`);
  t.after(() => db.pg.close());
  for (const f of ['20261202000100_super_admin_by_table.sql','20261202000200_multisegment_core.sql','20261202000300_multisegment_seed.sql']) await db.migrate(f);
  // Usa a função real da 0400 sem trazer o domínio inteiro da grade ao fixture CRM.
  const items = fs.readFileSync(path.join(root,'supabase/migrations/20261202000400_appointment_items.sql'),'utf8');
  const start = items.indexOf('CREATE OR REPLACE FUNCTION public.salon_staff_can_read');
  assert.notEqual(start, -1);
  await db.exec(items.slice(start, items.indexOf('DROP POLICY', start)));
  await db.migrate(migration);
  return db;
}
const view = async (db, user = owner, salon = a, client = tutor) => (await db.as(user,list,[salon,client])).rows[0].result;

test('legado desligado, autorizações independentes e reaplicação sem perda', async t => {
  const db = await setup(t);
  assert.deepEqual(await view(db), {pets:false,veiculos:false,assets:[]});
  assert.match(await db.rejects(owner,add,pet), /module_disabled/);
  await db.as(owner,set,[a,'pets',true]);
  const {rows:[{id: petId}]} = await db.as(staff,add,pet);
  assert.match(await db.rejects(owner,add,car), /module_disabled/);
  await db.as(owner,set,[a,'veiculos',true]);
  const {rows:[{id: carId}]} = await db.as(staff,add,car);
  await db.migrate(migration);
  const result = await view(db,staff);
  assert.equal(result.pets && result.veiculos, true);
  assert.deepEqual(new Set(result.assets.map(x=>x.id)),new Set([petId,carId]));
  assert.deepEqual(result.assets.find(x=>x.id===carId),{id:carId,kind:'veiculos',label:'Modelo A',detail:'ABC1234'});
  assert.deepEqual((await view(db,owner,a,another)).assets,[]);
  await db.as(owner,set,[a,'pets',false]);
  assert.deepEqual((await view(db)).assets.map(x=>x.id),[carId]);
  await db.as(owner,set,[a,'pets',true]);
  assert.equal((await view(db)).assets.length,2);
});

test('somente gestor configura; equipe do salão não pode vincular nem consultar cliente de outro salão',async t=>{
  const db=await setup(t);
  for(const user of [staff,other,outsider,null]) assert.match(await db.rejects(user,set,[a,'pets',true]),/forbidden|permission denied/);
  await db.as(owner,set,[a,'pets',true]);
  for(const user of [other,outsider,null]) {
    assert.match(await db.rejects(user,list,[a,tutor]),/forbidden|permission denied/);
    assert.match(await db.rejects(user,add,pet),/forbidden|permission denied/);
  }
  assert.match(await db.rejects(staff,add,[a,foreign,...pet.slice(2)]),/client_not_found/);
  assert.match(await db.rejects(staff,list,[a,foreign]),/client_not_found/);
  assert.deepEqual(await view(db,other,b,foreign),{pets:false,veiculos:false,assets:[]});
  await db.as(staff,add,pet);
  assert.match(await db.rejects(owner,'select * from public.crm_assets'),/permission denied/);
  await assert.rejects(db.query('update public.clients set salon_id=$1 where id=$2',[b,tutor]),/foreign key/);
});

test('nome e detalhe obrigatórios; placa brasileira normalizada e única por salão',async t=>{
  const db=await setup(t);
  await db.as(owner,set,[a,'pets',true]); await db.as(owner,set,[a,'veiculos',true]);
  for(const args of [[a,tutor,'pets',' ','Gato'],[a,tutor,'pets','Nina',null],[a,tutor,'veiculos','Carro','123'],[a,tutor,'pets','x'.repeat(101),'Gato']])
    assert.match(await db.rejects(owner,add,args),/invalid_asset/);
  assert.match(await db.rejects(owner,set,[a,'outro',true]),/invalid_asset/);
  await db.as(owner,add,car);
  assert.match(await db.rejects(owner,add,[a,another,'veiculos','Outro','ABC1234']),/duplicate key/);
  await db.as(owner,add,[a,another,'veiculos','Outro','ABC1B34']);
  await db.as(other,set,[b,'veiculos',true]); await db.as(other,add,[b,foreign,...car.slice(2)]);
});

test('override central e CRM desligado prevalecem sobre opt-in local',async t=>{
  const db=await setup(t);
  await db.as(owner,set,[a,'pets',true]); await db.as(owner,add,pet);
  for(const key of ['pets','crm']) {
    await db.query('insert into public.tenant_modules(salon_id,module_key,enabled) values ($1,$2,false)',[a,key]);
    assert.equal((await view(db)).pets,false); assert.deepEqual((await view(db)).assets,[]);
    assert.match(await db.rejects(owner,add,pet),/module_disabled/);
    await db.query('delete from public.tenant_modules where salon_id=$1 and module_key=$2',[a,key]);
  }
});
