import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

/** Salão do usuário (dono ou equipe), clientes e catálogo de serviços/produtos para as telas de orçamento e OS. */
export function useSalonContext() {
  const { user, roles } = useAuth();
  const staffSalon = roles.find((r) => r.salon_id && (r.role === "admin" || r.role === "professional"))?.salon_id;
  const salon = useQuery({
    queryKey: ["qo-salon", user?.id, staffSalon], enabled: !!user,
    queryFn: async () => {
      const owned = await supabase.from("salons").select("id, owner_id").eq("owner_id", user!.id).order("created_at").limit(1).maybeSingle();
      if (owned.error) throw owned.error;
      if (owned.data || !staffSalon) return owned.data;
      const staff = await supabase.from("salons").select("id, owner_id").eq("id", staffSalon).maybeSingle();
      if (staff.error) throw staff.error;
      return staff.data;
    },
  });
  const salonId = salon.data?.id ?? null;
  const catalog = useQuery({
    queryKey: ["qo-catalog", salonId], enabled: !!salonId,
    queryFn: async () => {
      const [clients, services, products] = await Promise.all([
        supabase.from("clients").select("id, name").eq("salon_id", salonId!).order("name"),
        supabase.from("services").select("id, name, price").eq("salon_id", salonId!).order("name"),
        supabase.from("products").select("id, name, price").eq("salon_id", salonId!).order("name"),
      ]);
      if (clients.error) throw clients.error;
      if (services.error) throw services.error;
      return {
        clients: clients.data ?? [],
        services: (services.data ?? []) as { id: string; name: string; price: number | null }[],
        products: products.error ? [] : ((products.data ?? []) as { id: string; name: string; price: number | null }[]),
      };
    },
  });
  return { salonId, loading: salon.isLoading, catalog: catalog.data ?? { clients: [], services: [], products: [] } };
}
