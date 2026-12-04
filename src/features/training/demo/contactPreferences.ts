// Contrato 2400 na demo: banco fictício da aba. Não há outbox nem transporte.
import { SALON_ID, type DemoDb } from './fixtures';

const channels = ['whatsapp', 'email', 'sms', 'push'];
const purposes = ['operational', 'reminders', 'marketing', 'third_party'];
const fail = (message: string) => ({ data: null, error: { message } });
const clean = (value: unknown) => typeof value === 'string' ? value.trim() || null : null;

export function contactPreferencesDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>) {
  if (!['crm_contact_preferences_get', 'crm_set_contact_preference'].includes(name)) return null;
  if (args.p_salon !== SALON_ID) return fail('forbidden');
  const client = db.clients.find(c => c.id === args.p_client && c.salon_id === SALON_ID);
  if (!client) return fail('client_not_found');
  const mine = (r: Record<string, unknown>) => r.salon_id === SALON_ID && r.client_id === client.id;
  const records = db.crm_contact_preferences ?? [];
  const events = db.crm_contact_preference_events ?? [];
  const requires = !!db.tenant_settings?.[0]?.primary_segment || !!db.crm_contact_settings?.find(s => s.salon_id === SALON_ID)?.marketing_requires_consent;
  const optOut = client.marketing_opt_out === true;
  const suppressed = !!client.phone_normalized && !!db.whatsapp_marketing_suppression?.some(s => s.salon_id === SALON_ID && s.phone === client.phone_normalized);
  const decision = (channel: string, purpose: string) => {
    if (purpose === 'marketing' && (optOut || (suppressed && ['sms','whatsapp'].includes(channel)))) return { allowed: false, reason: 'opt_out' };
    const row = records.find(p => mine(p) && p.channel === channel && p.purpose === purpose);
    if (row) return { allowed: row.state === 'allowed' && !(purpose === 'marketing' && requires && row.basis !== 'consent'), reason: 'preference' };
    return { allowed: purpose === 'operational' || purpose === 'reminders' || (purpose === 'marketing' && !requires), reason: 'default' };
  };
  if (name === 'crm_contact_preferences_get') return { data: {
    effective: purposes.flatMap(purpose => channels.map(channel => ({ channel, purpose, ...decision(channel, purpose) }))),
    requires_consent: requires, opt_out: optOut, suppressed, preferences: records.filter(mine), history: events.filter(mine).slice(0, 30),
  }, error: null };
  const channel = String(args.p_channel), purpose = String(args.p_purpose), state = String(args.p_state);
  if (!channels.includes(channel) || !purposes.includes(purpose) || !['allowed', 'blocked'].includes(state)) return fail('invalid_preference');
  const basis = state === 'allowed' ? clean(args.p_basis) : null;
  const text = state === 'allowed' ? clean(args.p_consent_text) : null;
  if (state === 'allowed') {
    if (!basis || !['consent','contract','legitimate_interest'].includes(basis)) return fail('basis_required');
    if ((purpose === 'third_party' || (purpose === 'marketing' && requires)) && basis !== 'consent') return fail('invalid_basis');
    if (purpose === 'marketing' && basis === 'contract') return fail('invalid_basis');
    if (basis === 'consent' && (!text || text.length < 10 || text.length > 2000)) return fail('consent_text_required');
    if (decision(channel, purpose).reason === 'opt_out') return fail('client_opted_out');
  }
  const now = new Date().toISOString();
  const row = { salon_id: SALON_ID, client_id: client.id, channel, purpose, state, basis, source: 'staff', consent_text: text,
    consent_version: clean(args.p_consent_version)?.slice(0, 50) ?? null, decided_at: now };
  const idx = records.findIndex(p => mine(p) && p.channel === channel && p.purpose === purpose);
  if (idx === -1) records.push(row); else records[idx] = row;
  db.crm_contact_preferences = records;
  db.crm_contact_preference_events = [{ ...row, note: clean(args.p_note)?.slice(0, 300) ?? null, created_at: now }, ...events];
  return { data: decision(channel, purpose), error: null };
}
