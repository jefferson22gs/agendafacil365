// Carrega módulos TypeScript puros do src/ com imports relativos e o alias "@/" (transpila com o typescript já instalado).
// Só para código sem React/DOM. Import de pacote externo vira objeto vazio.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const cache = new Map();

function resolveFile(from, spec) {
  const base = spec.startsWith('@/') ? path.join(root, 'src', spec.slice(2)) : path.resolve(path.dirname(from), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  throw new Error(`não encontrado: ${spec} (de ${from})`);
}

function loadTs(rel) {
  const file = path.isAbsolute(rel) ? rel : path.join(root, rel);
  if (cache.has(file)) return cache.get(file).exports;
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod);
  const req = (spec) => (spec.startsWith('.') || spec.startsWith('@/') ? loadTs(resolveFile(file, spec)) : {});
  vm.runInNewContext(out, { exports: mod.exports, module: mod, require: req, URLSearchParams, console, crypto: globalThis.crypto }, { filename: file });
  return mod.exports;
}

module.exports = { loadTs, root };
