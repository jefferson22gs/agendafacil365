import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";
import { LEGACY_PROFILE, activeModules, type TenantProfile } from "./resolve";
import { termsFor, type Terminology } from "./catalog";

interface TenantProfileRow {
  primary_segment: string | null;
  secondary_segments: string[];
  module_overrides: { key: string; enabled: boolean }[];
  active_modules: string[];
  terminology: Partial<Terminology>;
  operational_profile: Record<string, unknown>;
  onboarding_step: number;
  onboarding_completed: boolean;
}

export interface TenantView {
  profile: TenantProfile;
  modules: Set<string>;
  terms: Terminology;
  onboardingStep: number;
  onboardingCompleted: boolean;
  operational: Record<string, unknown>;
  /** false enquanto a migration 20261202000200 não estiver no banco: comportamento legado. */
  available: boolean;
}

const LEGACY_VIEW: TenantView = {
  profile: LEGACY_PROFILE, modules: activeModules(LEGACY_PROFILE), terms: termsFor(null),
  onboardingStep: 0, onboardingCompleted: false, operational: {}, available: false,
};

export const tenantProfileKey = (salonId: string | null | undefined) => ["tenant-profile", salonId ?? "none"] as const;

/** Perfil multissegmento do salão. Sem salão, sem migration ou com erro: legado (menu e telas de hoje). */
export function useTenantProfile(salonId: string | null | undefined): TenantView & { loading: boolean } {
  const q = useQuery({
    queryKey: tenantProfileKey(salonId),
    enabled: !!salonId,
    staleTime: 60_000,
    queryFn: async (): Promise<TenantView> => {
      const { data, error } = await callRpc<TenantProfileRow>(supabase, "get_tenant_profile", { p_salon: salonId });
      if (isMissingRpc(error)) return LEGACY_VIEW;
      if (error) throw error;
      if (!data || !Array.isArray(data.active_modules)) throw new Error("Perfil de módulos indisponível");
      const profile: TenantProfile = {
        primarySegment: data.primary_segment,
        secondarySegments: data.secondary_segments ?? [],
        moduleOverrides: data.module_overrides ?? [],
      };
      return {
        profile,
        modules: new Set(data.active_modules),
        terms: { ...termsFor(data.primary_segment), ...(data.terminology ?? {}) },
        onboardingStep: data.onboarding_step ?? 0,
        onboardingCompleted: !!data.onboarding_completed,
        operational: data.operational_profile ?? {},
        available: true,
      };
    },
  });
  // Erro de rede/permissão nunca esconde o menu: cai no legado.
  return { ...(q.data ?? LEGACY_VIEW), loading: q.isLoading && !!salonId };
}
