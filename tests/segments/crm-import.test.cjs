// CRM — leitura de CSV/XLSX/VCF e montagem da prévia (src/features/crm/import). Rodar: node --test tests/segments/crm-import.test.cjs
// Regra de duplicidade e gravação de verdade: tests/db/crm-import.test.cjs (PGlite).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), zlib = require('node:zlib'), ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} }; cache.set(file, mod);
  const req = (spec) => {
    if (!spec.startsWith('.') && !spec.startsWith('@/')) return require(spec);
    const base = spec.startsWith('@/') ? path.join(root, 'src', spec.slice(2)) : path.resolve(path.dirname(file), spec);
    return load(fs.existsSync(`${base}.ts`) ? `${base}.ts` : base);
  };
  vm.runInNewContext(out, { exports: mod.exports, module: mod, require: req, TextDecoder, TextEncoder, Uint8Array, DecompressionStream, Date, Number, Math, BigInt, String, Error, atob, Map, Set, Object, Array, RegExp, Promise, Symbol, JSON, crypto: globalThis.crypto },
    { filename: file });
  return mod.exports;
}
// Valores criados no contexto do vm têm outro Array.prototype: comparar pela forma JSON.
const eq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);
const P = load(path.join(root, 'src/features/crm/import/parse.ts'));

// ZIP mínimo (deflate) para montar .xlsx de teste sem biblioteca.
function zip(files) {
  const enc = new TextEncoder(), locals = [], centrals = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), raw = enc.encode(text), data = zlib.deflateRawSync(raw);
    const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, data); centrals.push(ch, n); offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}
const xlsx = (sheetXml, shared = []) => zip({
  'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Clientes" sheetId="1" r:id="rId9"/><sheet name="Outra" sheetId="2" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId9" Target="worksheets/sheet9.xml"/></Relationships>',
  'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t xml:space="preserve">${s}</t></si>`).join('')}<si><r><t>Ri</t></r><r><t>ch</t></r></si></sst>`,
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ABA ERRADA</t></is></c></row></sheetData></worksheet>',
  'xl/worksheets/sheet9.xml': `<worksheet><sheetData>${sheetXml}</sheetData></worksheet>`,
});

test('CSV: separador ";", aspas, BOM/Latin-1, cabeçalho repetido e detecção de colunas', () => {
  // Latin-1 (é = 0xE9, UTF-8 inválido) cai em windows-1252.
  const bytes = new Uint8Array(Buffer.from('Nome;Celular;E-mail;Nascimento;Obs;Nome\n"Silva, José";(11) 91234-5678;JOSE@Mail.com;17/05/1990;vip;x\n', 'latin1'));
  const t = P.readCsvTable(P.decodeText(bytes));
  eq(t.headers, ['Nome', 'Celular', 'E-mail', 'Nascimento', 'Obs', 'Nome (2)']);
  const m = P.detectMapping(t.headers);
  eq(m, { name: 'Nome', phone: 'Celular', email: 'E-mail', birth_date: 'Nascimento', notes: 'Obs' });
  const [r] = P.buildRows(t, m);
  eq(P.payload(r), { row: 2, name: 'Silva, José', phone: '+5511912345678', email: 'jose@mail.com', birth_date: '1990-05-17', notes: 'vip' });
  assert.throws(() => P.readCsvTable('Nome\n'), /só tem o cabeçalho/);
  assert.throws(() => P.readCsvTable('Nome;Tel\n"aberto;1\n'), /CSV inválido/);
});

test('XLSX: primeira aba pela ordem do workbook, texto compartilhado/inline/rico, coluna pulada, número e data serial', async () => {
  const sheet = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Data de nascimento</t></is></c></row>'
    + '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"><v>5.511912345678E12</v></c><c r="D3" s="1"><v>32980</v></c></row>'
    + '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4" t="str"><v>(21) 99876-5432</v></c></row>'
    + '<row r="5"/>';
  const t = await P.readImportFile('base.xlsx', xlsx(sheet, ['Nome', 'Telefone', 'Ana &amp; Bia']));
  assert.equal(t.source, 'xlsx');
  eq(t.headers, ['Nome', 'Telefone', 'Coluna 3', 'Data de nascimento']);
  const rows = P.buildRows(t, P.detectMapping(t.headers));
  eq(rows.map((r) => [r.row, r.name, r.phone, r.birth_date]), [[3, 'Ana & Bia', '+5511912345678', '1990-04-17'], [4, 'Rich', '+5521998765432', null]]);
  await assert.rejects(P.readImportFile('x.xlsx', new Uint8Array([1, 2, 3])), /não é um arquivo \.xlsx/);
  await assert.rejects(P.readImportFile('x.xls', new Uint8Array([1])), /\.xls antiga/);
  await assert.rejects(P.readImportFile('x.pdf', new Uint8Array([1])), /CSV, XLSX e VCF/);
});

test('VCF: nome, primeiro telefone válido, e-mail, BDAY, NOTE e cartão ilegível', () => {
  const t = P.readVcfTable('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Carla\r\nTEL:123\r\nTEL;TYPE=CELL:+55 11 91111-2222\r\nEMAIL:carla@x.com\r\nBDAY:19880211\r\nNOTE:Prefere\\, manhã\r\nEND:VCARD\r\n'
    + 'BEGIN:VCARD\r\nVERSION:9.9\r\nFN:Velho\r\nTEL:+5511922223333\r\nEND:VCARD\r\n');
  const rows = P.buildRows(t, P.detectMapping(t.headers));
  eq(P.payload(rows[0]), { row: 1, name: 'Carla', phone: '+5511911112222', email: 'carla@x.com', birth_date: '1988-02-11', notes: 'Prefere, manhã' });
  assert.equal(rows[1].localReason, 'vcard');
});

test('validação local: telefone e data inválidos, repetidos no arquivo pela chave de produção, mapeamento obrigatório', () => {
  const t = P.readCsvTable('nome,telefone,email,nascimento\nA,11 9999,,\nB,(11) 91234-5678,,31/02/1990\nC,+55 11 91234-5678,c@x.com,\nD,011 91234-5678,,\nE,,C@X.com,\nF,,,\n');
  const rows = P.buildRows(t, P.detectMapping(t.headers));
  // A: curto; B: 31/02; C: ok; D: "011..." ambíguo (12 dígitos sem 55) = inválido; E: e-mail de C sem caixa = repetido; F: sem contato (o banco recusa).
  eq(rows.map((r) => r.localReason ?? null), ['invalid_phone', 'invalid_birth_date', null, 'invalid_phone', 'duplicate_in_file', null]);
  assert.throws(() => P.buildRows(t, { name: '', phone: 'telefone', email: '', birth_date: '', notes: '' }), /coluna do nome/);
  assert.throws(() => P.buildRows(t, { name: 'nome', phone: '', email: '', birth_date: '', notes: '' }), /telefone ou do e-mail/);
  assert.equal(P.parseBirthDate('--0512', 'vcf'), '');
  assert.equal(P.parseBirthDate('2024-02-29', 'csv'), '2024-02-29');
  assert.equal(P.parseBirthDate('2023-02-29', 'csv'), null);
});

test('prévia: junta resultado do servidor com erros locais; seleciona só novos; lotes de 1000; contagem por situação', () => {
  const t = P.readCsvTable('nome,telefone\nA,(11) 91234-5678\nB,11 9999\nC,(11) 92222-3333\nD,(11) 91234-5678\n');
  const rows = P.buildRows(t, P.detectMapping(t.headers));
  const sent = rows.filter((r) => !r.localReason).map(P.payload);
  eq(sent.map((r) => r.row), [2, 4]);
  const items = P.mergePreview(rows, [
    { row: 2, status: 'new', reason: null, client_id: null, client_name: null },
    { row: 4, status: 'existing', reason: null, client_id: 'c1', client_name: 'Cê' },
  ]);
  eq(items.map((i) => [i.status, i.selected]), [['new', true], ['invalid', false], ['existing', false], ['duplicate_in_file', false]]);
  assert.equal(P.selectable(items[2], false), false);
  assert.equal(P.selectable(items[2], true), true);
  eq(P.countBy(items), { new: 1, existing: 1, ambiguous: 0, conflict: 0, duplicate_in_file: 1, invalid: 1 });
  eq(P.chunks(Array.from({ length: 2001 }, (_, i) => i)).map((c) => c.length), [1000, 1000, 1]);
  assert.match(P.errorText('forbidden'), /administra/);
  assert.match(P.errorText('module_disabled'), /módulo CRM/);
  for (const k of ['invalid_phone', 'phone_shared', 'email_shared', 'phone_email_mismatch', 'already_exists', 'vcard', 'invalid_row']) assert(P.REASON_TEXT[k], k);
});

test('demo em memória: mesmo contrato do banco (classifica, cria só novos, completa sem sobrescrever, repetir não duplica)', () => {
  const SALON = 's-demo';
  cache.set(path.join(root, 'src/features/training/demo/fixtures.ts'), { exports: { SALON_ID: SALON } }); // fixtures usa import.meta (só Vite)
  const { crmImportDemoRpc } = load(path.join(root, 'src/features/crm/import/demo.ts'));
  const db = { clients: [
    { id: 'm', salon_id: SALON, name: 'Maria', phone: '(11) 98888-0000', email: null, notes: 'antiga' },
    { id: 't1', salon_id: SALON, name: 'G1', phone: '11966660000' }, { id: 't2', salon_id: SALON, name: 'G2', phone: '+55 11 96666-0000' },
    { id: 'x', salon_id: 'outro', name: 'Fora', phone: '+5511955550000' },
  ] };
  const rows = [
    { row: 2, name: 'Nova', phone: '+5511912345678' }, { row: 3, name: 'M', phone: '+5511988880000', email: 'm@x.com' },
    { row: 4, name: 'G', phone: '+5511966660000' }, { row: 5, name: 'Rep', phone: '+5511912345678' }, { row: 6, name: '', phone: '+5511900000001' },
    { row: 7, name: 'Fora aqui', phone: '+5511955550000' },
  ];
  eq(crmImportDemoRpc(db, 'crm_import_preview', { p_salon: SALON, p_rows: rows }).data.map((r) => [r.row, r.status, r.reason]),
    [[2, 'new', null], [3, 'existing', null], [4, 'ambiguous', 'phone_shared'], [5, 'duplicate_in_file', 'duplicate_in_file'], [6, 'invalid', 'invalid_name'], [7, 'new', null]]);
  assert.equal(crmImportDemoRpc(db, 'crm_import_preview', { p_salon: 'outro', p_rows: rows }).error.message, 'forbidden');
  assert.equal(crmImportDemoRpc(db, 'outra_rpc', {}), null);
  const r = crmImportDemoRpc(db, 'crm_import_clients', { p_salon: SALON, p_rows: rows, p_fill_existing: true }).data;
  eq([r.created, r.updated, r.skipped, r.invalid], [2, 1, 2, 1]);
  eq(db.clients.find((c) => c.id === 'm'), { id: 'm', salon_id: SALON, name: 'Maria', phone: '(11) 98888-0000', email: 'm@x.com', notes: 'antiga' });
  assert.equal(crmImportDemoRpc(db, 'crm_import_clients', { p_salon: SALON, p_rows: rows }).data.created, 0);
  assert.equal(db.clients.length, 6);
});
