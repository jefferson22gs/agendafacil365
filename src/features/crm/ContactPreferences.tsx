import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { callRpc, isMissingRpc } from '@/lib/rpcFallback';

const channels = { whatsapp: 'WhatsApp', email: 'E-mail', sms: 'SMS', push: 'Push' };
const purposes = { marketing: 'Marketing', operational: 'Avisos de atendimento', reminders: 'Lembretes', third_party: 'Contato por terceiros' };
const bases = { consent: 'Consentimento', contract: 'Contrato', legitimate_interest: 'Legítimo interesse' };
const sources: Record<string, string> = { staff: 'Equipe', whatsapp_keyword: 'PARAR/SAIR', merge: 'Fusão de cadastros', client_portal: 'Portal do cliente' };
type Channel = keyof typeof channels;
type Purpose = keyof typeof purposes;
type Basis = keyof typeof bases;
type Pair = { channel: Channel; purpose: Purpose };
type Decision = Pair & { allowed: boolean; reason: 'default' | 'preference' | 'opt_out' | 'invalid' };
type Entry = Pair & { state: 'allowed' | 'blocked'; source: string; basis: Basis | null; consent_version: string | null };
type Result = { requires_consent: boolean; opt_out: boolean; suppressed: boolean; effective: Decision[]; preferences: (Entry & { consent_text: string | null })[]; history: (Entry & { created_at: string; note: string | null })[] };
const reason = { default: 'Regra padrão do salão', preference: 'Preferência registrada', opt_out: 'Descadastro do cliente', invalid: 'Dados inválidos' };
const stateLabel = (allowed: boolean) => allowed ? 'Permitido' : 'Bloqueado';
const selectStyle = 'block w-full rounded-md border bg-background px-3 py-2';
const keyFor = (salonId: string, client: string) => ['crm-contact-preferences', salonId, client];
const errors: Record<string, string> = { forbidden: 'Sem permissão para esta operação.', client_not_found: 'Cliente não encontrado.', client_opted_out: 'O cliente solicitou descadastro. A equipe não pode liberar marketing.', invalid_basis: 'Fundamento incompatível com a finalidade.', consent_text_required: 'Informe o texto aceito pelo cliente (mínimo de 10 caracteres).' };
const errorText = (e: Error) => errors[e.message] ?? 'Não foi possível concluir a operação. Tente novamente.';

function Editor({ salonId, client, decision }: { salonId: string; client: string; decision: Decision }) {
  const cache = useQueryClient();
  const [state, setState] = useState('');
  const [basis, setBasis] = useState<Basis>('consent');
  const [text, setText] = useState('');
  const [version, setVersion] = useState('');
  const [note, setNote] = useState('');
  const consentOnly = ['marketing', 'third_party'].includes(decision.purpose);
  const evidence = state === 'allowed' && basis === 'consent';
  const save = useMutation({ mutationFn: async () => {
    const r = await callRpc(supabase, 'crm_set_contact_preference', { p_salon: salonId, p_client: client, p_channel: decision.channel, p_purpose: decision.purpose, p_state: state,
      p_basis: state === 'allowed' ? basis : null, p_consent_text: evidence ? text.trim() : null, p_consent_version: evidence ? version.trim() || null : null, p_note: note.trim() || null });
    if (r.error) throw new Error(r.error.message);
  }, onSuccess: async () => {
    await cache.invalidateQueries({ queryKey: keyFor(salonId, client) });
    setState(''); setText(''); setVersion(''); setNote(''); setBasis('consent');
  } });
  const canSave = !!state && (!evidence || text.trim().length >= 10) && !(state === 'allowed' && decision.reason === 'opt_out');
  const submit = (event: FormEvent) => { event.preventDefault(); if (canSave && !save.isPending) save.mutate(); };
  return <form onSubmit={submit} className="space-y-3" onChange={() => { if (!save.isPending) save.reset(); }}>
    <fieldset disabled={save.isPending} className="space-y-3">
      <label className="block text-sm">Nova decisão<select className={selectStyle} value={state} onChange={e => setState(e.target.value)}>
        <option value="">Escolha uma ação</option><option value="blocked">Bloquear ou revogar</option><option value="allowed" disabled={decision.reason === 'opt_out'}>Registrar autorização</option>
      </select></label>
      {state === 'allowed' && <label className="block text-sm">Fundamento<select className={selectStyle} value={basis} onChange={e => setBasis(e.target.value as Basis)}>
        {Object.entries(bases).filter(([k]) => !consentOnly || k === 'consent').map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select></label>}
      {evidence && <><label className="block text-sm">Texto aceito pelo cliente<Textarea required minLength={10} maxLength={2000} value={text} onChange={e => setText(e.target.value)} /></label>
        <label className="block text-sm">Versão do termo (opcional)<Input maxLength={50} value={version} onChange={e => setVersion(e.target.value)} /></label></>}
      {state && <label className="block text-sm">Observação (opcional)<Input maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>}
      <Button type="submit" size="sm" disabled={!canSave || save.isPending}>Salvar preferência</Button>
    </fieldset>
    {save.isError && <p role="alert">{errorText(save.error)}</p>}{save.isSuccess && <p role="status">Preferência salva.</p>}
  </form>;
}

export function ContactPreferences({ salonId, client }: { salonId: string; client: string }) {
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [purpose, setPurpose] = useState<Purpose>('marketing');
  const q = useQuery({ queryKey: keyFor(salonId, client), queryFn: async () => {
    const r = await callRpc<Result>(supabase, 'crm_contact_preferences_get', { p_salon: salonId, p_client: client });
    if (isMissingRpc(r.error)) return null;
    if (r.error) throw new Error(r.error.message);
    return r.data;
  } });
  if (q.isLoading) return <p role="status">Carregando preferências…</p>;
  if (q.isError) return <p role="alert">{errorText(q.error)} <Button variant="outline" size="sm" onClick={() => q.refetch()}>Tentar de novo</Button></p>;
  const data = q.data;
  if (!data) return null;
  const decision = data.effective.find(d => d.channel === channel && d.purpose === purpose);
  const preference = data.preferences.find(d => d.channel === channel && d.purpose === purpose);
  return <section className="rounded-lg border p-4 space-y-3" aria-label="Preferências de comunicação" data-tour="crm-contact-preferences">
    <h3 className="font-semibold">Preferências de comunicação</h3>
    <p className="text-sm text-muted-foreground">Escolha o canal e a finalidade para consultar ou registrar uma decisão. Salvar não envia mensagens. SMS e push: apenas registro, sem despacho integrado a estas preferências.</p>
    <p className="text-sm">{data.requires_consent ? 'Marketing exige consentimento expresso neste salão.' : 'Modo legado: sem registro, vale a regra padrão do salão.'}</p>
    {(data.opt_out || data.suppressed) && <p className="text-sm">{data.opt_out ? 'O cliente pediu para não receber marketing.' : 'O número está bloqueado para marketing por WhatsApp e SMS.'} A equipe não pode retirar esse bloqueio.</p>}
    <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Canal<select className={selectStyle} value={channel} onChange={e => setChannel(e.target.value as Channel)}>{Object.entries(channels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="text-sm">Finalidade<select className={selectStyle} value={purpose} onChange={e => setPurpose(e.target.value as Purpose)}>{Object.entries(purposes).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
    {decision && <><p aria-live="polite" className="font-medium">{stateLabel(decision.allowed)} · {reason[decision.reason]}</p>
      {preference && <p className="text-sm break-words">Registro: {sources[preference.source]}{preference.basis && ` · ${bases[preference.basis]}`}{preference.consent_version && ` · ${preference.consent_version}`}{preference.consent_text && ` — ${preference.consent_text}`}</p>}
      <Editor key={`${channel}-${purpose}`} salonId={salonId} client={client} decision={decision} /></>}
    <details><summary className="cursor-pointer font-medium">Histórico de preferências ({data.history.length})</summary>
      {data.history.length === 0 ? <p className="text-sm">Nenhuma decisão registrada.</p> : <ol className="divide-y text-sm" aria-label="Alterações de preferências">{data.history.map((h,i) => <li key={`${h.created_at}-${i}`} className="py-2 break-words"><time dateTime={h.created_at}>{new Date(h.created_at).toLocaleString('pt-BR')}</time> · {channels[h.channel]} · {purposes[h.purpose]} · {stateLabel(h.state === 'allowed')} · {sources[h.source]}{h.basis && ` · ${bases[h.basis]}`}{h.consent_version && ` · ${h.consent_version}`}{h.note && ` — ${h.note}`}</li>)}</ol>}
    </details>
  </section>;
}
