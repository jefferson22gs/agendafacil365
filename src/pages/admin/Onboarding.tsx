import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { SegmentOnboarding } from "@/features/segments/SegmentOnboarding";
import { useTenantProfile } from "@/features/segments/useTenantProfile";
import type { OperationalProfile } from "@/features/segments/profile";

/** /admin/onboarding: configura o segmento do estabelecimento (salão precisa existir; identidade fica em Configurações). */
export default function Onboarding() {
  const { user } = useAuth();
  const [salonId, setSalonId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    void supabase.from("salons").select("id").eq("owner_id", user.id).order("created_at").limit(1).maybeSingle()
      .then(({ data }) => { if (alive) setSalonId(data?.id ?? null); });
    return () => { alive = false; };
  }, [user]);

  const tenant = useTenantProfile(salonId);

  return (
    <AdminLayout>
      {salonId === undefined || tenant.loading ? (
        <div className="flex justify-center py-24" role="status"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Carregando" /></div>
      ) : salonId === null ? (
        <div className="mx-auto max-w-md py-16 text-center">
          <h1 className="text-xl font-semibold">Primeiro, os dados do estabelecimento</h1>
          <p className="mt-2 text-muted-foreground">Cadastre nome, contato e horários. Depois voltamos aqui para ajustar o painel ao seu segmento.</p>
          <Button asChild className="mt-6"><Link to="/admin/settings">Cadastrar estabelecimento</Link></Button>
        </div>
      ) : !tenant.available ? (
        <div className="mx-auto max-w-md py-16 text-center">
          <h1 className="text-xl font-semibold">Configuração por segmento em breve</h1>
          <p className="mt-2 text-muted-foreground">Este recurso ainda está sendo liberado para a sua conta. Seu painel continua funcionando normalmente.</p>
          <Button asChild variant="outline" className="mt-6"><Link to="/admin">Voltar ao painel</Link></Button>
        </div>
      ) : (
        <SegmentOnboarding salonId={salonId} initialStep={tenant.profile.primarySegment ? 0 : tenant.onboardingStep}
          initialProfile={tenant.operational as OperationalProfile} />
      )}
    </AdminLayout>
  );
}
