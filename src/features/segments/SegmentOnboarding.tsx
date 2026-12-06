import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { FAMILIES, SEGMENT_BY_KEY, searchSegments, termsFor, type FamilyKey, type ProfileQuestion } from "./catalog";
import { MODULE_BY_KEY } from "./modules";
import { activeModules } from "./resolve";
import { BILLING_OPTIONS, QUESTION_TEXT, overridesFromProfile, type BillingModel, type OperationalProfile } from "./profile";
import { SegmentIcon } from "./SegmentIcon";
import { readChosenSegment } from "./chosenSegment";
import { tenantProfileKey } from "./useTenantProfile";

const STEPS = ["Segmento", "Como você trabalha", "Revisão", "Pronto"] as const;
const MAX_SECONDARY = 5;
const newRequestKey = () => `onb-${crypto.randomUUID()}`;

interface Props {
  salonId: string;
  /** Etapa salva (retomar). */
  initialStep?: number;
  initialProfile?: OperationalProfile & { draftPrimary?: string; draftSecondary?: string[] };
  onDone?: () => void;
}

/**
 * Assistente de configuração por segmento (etapas 1, 2 e 4 da missão; identidade/etapa 3 continua em Configurações).
 * Grava progresso a cada etapa (save_onboarding_progress) e provisiona de forma transacional e idempotente (provision_tenant).
 */
export function SegmentOnboarding({ salonId, initialStep = 0, initialProfile = {}, onDone }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { draftPrimary, draftSecondary, ...answers } = initialProfile;
  const chosen = readChosenSegment();
  const savedPrimary = draftPrimary && Object.prototype.hasOwnProperty.call(SEGMENT_BY_KEY, draftPrimary) ? draftPrimary : null;
  const [step, setStep] = useState(savedPrimary ? Math.min(initialStep, 2) : 0);
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState<FamilyKey | "all">("all");
  // Sem rascunho salvo, o segmento escolhido na landing vem pré-selecionado (o dono confirma no passo seguinte).
  const [primary, setPrimary] = useState<string | null>(savedPrimary ?? chosen);
  const [secondary, setSecondary] = useState<string[]>(Array.isArray(draftSecondary) ? draftSecondary.filter(k => Object.prototype.hasOwnProperty.call(SEGMENT_BY_KEY, k) && k !== savedPrimary).slice(0, MAX_SECONDARY) : []);
  const [profile, setProfile] = useState<OperationalProfile>(answers);
  const [createServices, setCreateServices] = useState(true);
  const [saving, setSaving] = useState(false);
  const [requestKey] = useState(newRequestKey);
  const [result, setResult] = useState<{ services_created: number } | null>(null);

  const segment = primary ? SEGMENT_BY_KEY[primary] : null;
  const list = useMemo(() => searchSegments(query).filter((s) => family === "all" || s.family === family), [query, family]);
  const overrides = useMemo(() => (segment ? overridesFromProfile(segment, profile) : []), [segment, profile]);
  const modules = useMemo(
    () => (primary ? [...activeModules({ primarySegment: primary, secondarySegments: secondary, moduleOverrides: overrides })] : []),
    [primary, secondary, overrides],
  );

  const saveProgress = async (next: number) => {
    const { error } = await callRpc(supabase, "save_onboarding_progress", { p_salon: salonId, p_step: next, p_profile: { ...profile, draftPrimary: primary, draftSecondary: secondary }, p_completed: false });
    if (error) throw error;
  };

  const go = async (next: number) => {
    setSaving(true);
    try { await saveProgress(next); setStep(next); }
    catch { toast.error("Não foi possível salvar o progresso. Verifique a conexão e tente de novo."); }
    finally { setSaving(false); }
  };

  const toggleSecondary = (key: string) => {
    setSecondary((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : cur.length >= MAX_SECONDARY ? cur : [...cur, key]));
  };

  const pick = (key: string) => {
    if (!primary) setPrimary(key);
    else if (key === primary) { setPrimary(null); setSecondary([]); }
    else toggleSecondary(key);
  };

  const setAnswer = (q: ProfileQuestion, v: boolean | BillingModel) => setProfile((p) => ({ ...p, [q]: v }));

  const provision = async () => {
    if (!primary) return;
    setSaving(true);
    try {
      const { data, error } = await callRpc<{ status: string; services_created: number }>(supabase, "provision_tenant", {
        p_salon: salonId, p_primary: primary, p_secondary: secondary, p_profile: profile,
        p_overrides: overrides, p_create_services: createServices, p_request_key: requestKey,
      });
      if (error) throw error;
      await callRpc(supabase, "save_onboarding_progress", { p_salon: salonId, p_step: 5, p_profile: null, p_completed: true });
      await queryClient.invalidateQueries({ queryKey: tenantProfileKey(salonId) });
      setResult({ services_created: data?.services_created ?? 0 });
      setStep(3);
    } catch {
      toast.error("Não foi possível aplicar a configuração. Nada foi alterado; tente de novo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-3">
        <p className="text-sm font-medium text-primary">Etapa {step + 1} de {STEPS.length} · {STEPS[step]}</p>
        <Progress value={((step + 1) / STEPS.length) * 100} aria-label="Progresso da configuração" />
      </header>

      {step === 0 && (
        <section aria-labelledby="seg-title" className="space-y-5">
          <div>
            <h1 id="seg-title" className="text-2xl font-semibold tracking-tight">Qual é o seu negócio?</h1>
            <p className="mt-1 text-muted-foreground">Escolha a atividade principal. Se fizer mais de uma coisa, toque em outras para somar (até {MAX_SECONDARY}).</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar: dentista, barbearia, oficina..." className="pl-9" aria-label="Buscar segmento" />
            </div>
          </div>
          <div role="tablist" aria-label="Famílias" className="flex flex-wrap gap-2">
            {[{ key: "all" as const, label: "Todos" }, ...FAMILIES].map((f) => (
              <Button key={f.key} type="button" role="tab" aria-selected={family === f.key} size="sm" variant={family === f.key ? "default" : "outline"} onClick={() => setFamily(f.key)}>
                {f.label}
              </Button>
            ))}
          </div>
          {list.length === 0 && <p role="status" className="py-8 text-center text-muted-foreground">Nenhum segmento encontrado. Experimente "Outros serviços".</p>}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((s) => {
              const isPrimary = s.key === primary, isSecondary = secondary.includes(s.key);
              return (
                <li key={s.key}>
                  <button type="button" onClick={() => pick(s.key)} aria-pressed={isPrimary || isSecondary}
                    className={cn("flex h-full w-full items-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isPrimary && "border-primary ring-2 ring-primary/30", isSecondary && "border-primary/60 bg-primary/5")}>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><SegmentIcon name={s.icon} className="h-5 w-5" /></span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 font-medium">{s.label}
                        {isPrimary && <Badge>Principal</Badge>}{isSecondary && <Badge variant="secondary">Também faço</Badge>}
                      </span>
                      <span className="mt-1 block text-sm text-muted-foreground">{s.description}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end">
            <Button disabled={!primary || saving} onClick={() => go(1)}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Continuar<ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </Button>
          </div>
        </section>
      )}

      {step === 1 && segment && (
        <section aria-labelledby="perfil-title" className="space-y-5">
          <div>
            <h1 id="perfil-title" className="text-2xl font-semibold tracking-tight">Como você trabalha?</h1>
            <p className="mt-1 text-muted-foreground">Usamos as respostas para mostrar só o que faz sentido para {segment.label.toLowerCase()}. Tudo pode ser mudado depois.</p>
          </div>
          <Card><CardContent className="divide-y p-0">
            {segment.questions.map((q) => (
              <div key={q} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <Label htmlFor={`q-${q}`} className="text-base font-normal">{QUESTION_TEXT[q]}</Label>
                {q === "billing_model" ? (
                  <div role="radiogroup" aria-label={QUESTION_TEXT[q]} className="flex flex-wrap gap-2">
                    {BILLING_OPTIONS.map((o) => (
                      <Button key={o.value} type="button" role="radio" aria-checked={profile.billing_model === o.value} size="sm"
                        variant={profile.billing_model === o.value ? "default" : "outline"} onClick={() => setAnswer(q, o.value)}>{o.label}</Button>
                    ))}
                  </div>
                ) : (
                  <Switch id={`q-${q}`} checked={profile[q] === true} onCheckedChange={(v) => setAnswer(q, v)} />
                )}
              </div>
            ))}
          </CardContent></Card>
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(0)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden />Voltar</Button>
            <Button disabled={saving} onClick={() => go(2)}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}Continuar<ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Button>
          </div>
        </section>
      )}

      {step === 2 && segment && (
        <section aria-labelledby="rev-title" className="space-y-5">
          <div>
            <h1 id="rev-title" className="text-2xl font-semibold tracking-tight">Confira a configuração</h1>
            <p className="mt-1 text-muted-foreground">Nada aqui é definitivo: módulos, nomes e serviços podem ser ajustados a qualquer momento.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Card><CardContent className="space-y-3 p-5">
              <h2 className="font-semibold">Seu negócio</h2>
              <p><span className="text-muted-foreground">Principal:</span> {segment.label}</p>
              {secondary.length > 0 && <p><span className="text-muted-foreground">Também:</span> {secondary.map((k) => SEGMENT_BY_KEY[k].label).join(", ")}</p>}
              <p className="text-sm text-muted-foreground">No painel você verá "{termsFor(primary).clients}", "{termsFor(primary).professionals}" e "{termsFor(primary).appointments}".</p>
              {segment.regulated && (
                <p className="rounded-lg bg-muted p-3 text-sm">Atividade de saúde: cupons, indicação premiada, fidelidade e galeria pública começam desligados. Prontuário e módulos clínicos serão liberados após validação regulatória.</p>
              )}
            </CardContent></Card>
            <Card><CardContent className="space-y-3 p-5">
              <h2 className="font-semibold">Recursos ativados</h2>
              <ul className="flex flex-wrap gap-2">{modules.map((k) => <li key={k}><Badge variant="secondary">{MODULE_BY_KEY[k].label}</Badge></li>)}</ul>
            </CardContent></Card>
          </div>
          {segment.starterServices.length > 0 && (
            <Card><CardContent className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-semibold">Serviços sugeridos</h2>
                  <p className="text-sm text-muted-foreground">Criados sem preço (R$ 0,00) para você definir. Serviços com o mesmo nome não são duplicados.</p>
                </div>
                <Switch checked={createServices} onCheckedChange={setCreateServices} aria-label="Criar serviços sugeridos" />
              </div>
              {createServices && <ul className="grid gap-1 text-sm sm:grid-cols-2">{segment.starterServices.map((s) => <li key={s.name}>{s.icon} {s.name} · {s.duration} min</li>)}</ul>}
            </CardContent></Card>
          )}
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(1)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden />Voltar</Button>
            <Button disabled={saving} onClick={provision}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Check className="mr-2 h-4 w-4" aria-hidden />}Aplicar configuração</Button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section aria-labelledby="ok-title" className="space-y-5">
          <div>
            <h1 id="ok-title" className="text-2xl font-semibold tracking-tight">Tudo pronto!</h1>
            <p className="mt-1 text-muted-foreground">
              Painel ajustado para {segment?.label.toLowerCase()}.{result && result.services_created > 0 && ` ${result.services_created} serviço(s) sugerido(s) criado(s) — defina os preços.`}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { label: "Definir preços dos serviços", to: "/admin/services" },
              { label: `Cadastrar ${termsFor(primary).professionals.toLowerCase()}`, to: "/admin/professionals" },
              { label: "Horários e link de agendamento", to: "/admin/settings?aba=horarios" },
              { label: "Conectar WhatsApp", to: "/admin/whatsapp?aba=conexao" },
              { label: "Instalar o aplicativo", to: "/admin/settings?aba=aplicativo" },
              { label: "Fazer o tour guiado", to: "/admin/training" },
            ].map((a) => (
              <Button key={a.to} variant="outline" className="h-auto justify-between whitespace-normal py-3 text-left" onClick={() => navigate(a.to)}>
                {a.label}<ArrowRight className="ml-2 h-4 w-4 shrink-0" aria-hidden />
              </Button>
            ))}
          </div>
          <div className="flex justify-end"><Button onClick={() => (onDone ? onDone() : navigate("/admin"))}>Ir para o painel</Button></div>
        </section>
      )}
    </div>
  );
}
