// Somente demo/treinamento: campos personalizados (20261202001800) e cadastros de animais/veículos (20261202002000)
// em memória, com as mesmas mensagens de erro do banco. Regras reais nas migrations e em tests/db.
import { SALON_ID, type DemoDb } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const clientOk = (db: DemoDb, id: unknown) => (db.clients ?? []).some((c) => c.id === id && c.salon_id === SALON_ID);

function validValue(type: string, options: string[], v: unknown): boolean {
  if (type === "text") return typeof v === "string" && v.trim().length > 0 && v.length <= 1000;
  if (type === "number") return typeof v === "number" && Number.isFinite(v);
  if (type === "boolean") return typeof v === "boolean";
  if (type === "select") return typeof v === "string" && options.includes(v);
  if (type === "date") return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  return false;
}

export function crmExtraDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  const handled = ["crm_get_custom_fields", "crm_save_custom_fields", "crm_define_custom_field", "crm_client_assets", "create_crm_client_asset", "set_crm_asset_module"];
  if (!handled.includes(name)) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const fields = (db.crm_custom_fields ??= []);
  const values = (db.crm_client_field_values ??= []);

  if (name === "crm_define_custom_field") {
    const type = String(args.p_type), options = ((args.p_options as string[]) ?? []).map(String);
    if (type === "select" ? options.length < 1 || options.length > 40 || new Set(options).size !== options.length : options.length > 0) return err("invalid_options");
    if (fields.some((f) => f.key === args.p_key && (f.segment_key ?? null) === (args.p_segment ?? null))) return err("duplicate key value");
    const id = crypto.randomUUID();
    fields.push({ id, salon_id: SALON_ID, key: args.p_key, label: args.p_label, type, options, required: !!args.p_required, position: Number(args.p_position ?? fields.length), segment_key: args.p_segment ?? null });
    return { data: id, error: null };
  }
  if (name === "crm_get_custom_fields") {
    if (!clientOk(db, args.p_client)) return err("client_not_found");
    const mine = values.filter((v) => v.client_id === args.p_client);
    return { data: {
      fields: [...fields].sort((a, b) => Number(a.position) - Number(b.position)).map(({ salon_id: _s, ...f }) => f),
      values: Object.fromEntries(mine.map((v) => [v.field_id, v.value])), segments: [], writable: true,
    }, error: null };
  }
  if (name === "crm_save_custom_fields") {
    if (!clientOk(db, args.p_client)) return err("client_not_found");
    const patch = (args.p_values ?? {}) as Record<string, unknown>;
    const next = new Map(values.filter((v) => v.client_id === args.p_client).map((v) => [String(v.field_id), v.value]));
    for (const [fid, v] of Object.entries(patch)) {
      const f = fields.find((x) => x.id === fid);
      if (!f) return err("invalid_field");
      if (v === null) { if (f.required) return err("required_field"); next.delete(fid); continue; }
      next.set(fid, v);
    }
    if (fields.some((f) => f.required && !next.has(String(f.id)))) return err("required_field");
    for (const [fid, v] of next) { const f = fields.find((x) => x.id === fid)!; if (!validValue(String(f.type), (f.options as string[]) ?? [], v)) return err("invalid_field_value"); }
    db.crm_client_field_values = values.filter((v) => v.client_id !== args.p_client)
      .concat([...next].map(([field_id, value]) => ({ salon_id: SALON_ID, client_id: args.p_client, field_id, value })));
    return { data: null, error: null };
  }

  // Cadastros: animais (tutores) e veículos (proprietários). Começam desligados, como em produção.
  const mods = ((db.crm_asset_modules ??= [{ id: "m", pets: false, veiculos: false }])[0]);
  const assets = (db.crm_assets ??= []);
  if (name === "set_crm_asset_module") {
    const kind = String(args.p_kind) as "pets" | "veiculos";
    if (typeof args.p_enabled === "boolean") mods[kind] = args.p_enabled;
    return { data: !!mods[kind], error: null };
  }
  if (!clientOk(db, args.p_client)) return err("client_not_found");
  if (name === "crm_client_assets") {
    return { data: { pets: !!mods.pets, veiculos: !!mods.veiculos,
      assets: assets.filter((a) => a.client_id === args.p_client && mods[String(a.kind)]).map(({ id, kind, label, detail }) => ({ id, kind, label, detail })) }, error: null };
  }
  const kind = String(args.p_kind);
  if (kind !== "pets" && kind !== "veiculos") return err("invalid_asset_kind");
  if (!mods[kind]) return err("module_disabled");
  const label = String(args.p_label ?? "").trim();
  let detail = String(args.p_detail ?? "").trim();
  if (!label || label.length > 100 || !detail || detail.length > 60) return err("invalid_asset");
  if (kind === "veiculos") {
    detail = detail.toUpperCase().replace(/[\s-]/g, "");
    if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(detail)) return err("invalid_asset_plate");
    if (assets.some((a) => a.kind === "veiculos" && a.detail === detail)) return err("duplicate key value");
  }
  const id = crypto.randomUUID();
  assets.push({ id, salon_id: SALON_ID, client_id: args.p_client, kind, label, detail, created_at: new Date().toISOString() });
  return { data: id, error: null };
}
