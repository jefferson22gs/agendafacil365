import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Tela para rota de módulo desligado (acesso direto pela URL). O banco também recusa as operações do módulo. */
export function ModuleDisabled() {
  return (
    <div role="status" className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
      <Lock className="mx-auto mb-4 h-10 w-10 text-muted-foreground" aria-hidden />
      <h1 className="text-lg font-semibold">Recurso não ativado</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Este recurso não faz parte da configuração do seu estabelecimento. Você pode ativá-lo em Configurações → Módulos.
      </p>
      <div className="mt-6 flex justify-center gap-2">
        <Button asChild variant="outline"><Link to="/admin">Voltar ao início</Link></Button>
        <Button asChild><Link to="/admin/settings?aba=modulos">Ver módulos</Link></Button>
      </div>
    </div>
  );
}
