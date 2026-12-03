-- GERADO por scripts/gen-segment-seed.cjs a partir de src/features/segments. Não editar à mão.
-- Seed do catálogo multissegmento. Idempotente: upsert de catálogo; não toca dados de salões.
BEGIN;

-- Módulos
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('agenda','Agenda','Agendamentos, calendário e link público.','available',true,false,ARRAY['/admin','/admin/appointments','/admin/blocks']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('clientes','Clientes','Cadastro e histórico de clientes.','available',true,false,ARRAY['/admin/clients']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('equipe','Equipe','Profissionais, horários e comissões.','available',true,false,ARRAY['/admin/professionals']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('servicos','Serviços','Catálogo com preço e duração.','available',true,false,ARRAY['/admin/services']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('configuracoes','Configurações','Dados, horários, link, assinatura e treinamento.','available',true,false,ARRAY['/admin/settings','/admin/onboarding','/admin/subscription','/admin/contract','/admin/training']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('financeiro','Financeiro','Faturamento, comissões e relatórios.','available',false,false,ARRAY['/admin/financial','/admin/analytics']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('retornos','Retornos e lembretes','Avisos de retorno por procedimento.','available',false,false,ARRAY['/admin/returns']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('pacotes','Pacotes e sessões','Pacotes com créditos de sessões.','available',false,false,ARRAY['/admin/packages']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('cupons','Cupons','Descontos e promoções.','available',false,false,ARRAY['/admin/coupons']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('produtos','Produtos e loja','Venda de produtos com estoque simples.','available',false,false,ARRAY['/admin/products']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('multiunidades','Multiunidades','Grupo de unidades e franquias.','available',false,false,ARRAY['/admin/multi-units']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('fidelidade','Fidelidade, metas e indicação','Pontos, níveis, metas, indicação e lista de espera.','available',false,false,ARRAY['/admin/advanced']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('whatsapp','WhatsApp','Central, chatbot, disparos, status e automações.','available',false,false,ARRAY['/admin/whatsapp','/admin/broadcast','/admin/status-scheduler','/admin/chatbot','/admin/import-contacts','/admin/export-contacts']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('marketing','Marketing','Campanhas por notificação.','available',false,false,ARRAY['/admin/marketing']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('avaliacoes','Avaliações','Notas e comentários de clientes.','available',false,false,ARRAY['/admin/reviews']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('galeria','Galeria pública','Portfólio e antes/depois públicos.','available',false,false,ARRAY['/admin/gallery']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('recursos','Salas, equipamentos e recursos','Agenda por sala, cadeira, box ou equipamento.','available',false,false,ARRAY['/admin/resources']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('turmas','Turmas e capacidade','Aulas coletivas com vagas e reposição.','available',false,false,ARRAY['/admin/groups']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('recepcao','Recepção e fila','Check-in, fila de atendimento e painel de chamadas.','available',false,false,ARRAY['/admin/reception']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('lista_espera','Lista de espera inteligente','Oferece horários cancelados a quem espera, com prazo de resposta.','available',false,false,ARRAY['/admin/waitlist']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('crm','CRM e funil','Etiquetas de clientes e tarefas com responsável e prazo (funil e linha do tempo em seguida).','beta',false,false,ARRAY['/admin/crm']::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('formularios','Formulários','Construtor de formulários e anamneses.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('documentos','Documentos','Modelos, termos, recibos e assinatura.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('orcamentos','Orçamentos','Propostas com itens, versões e aprovação.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('ordens_servico','Ordens de serviço','Execução, checklist e entrega.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('financeiro_completo','Financeiro completo','Contas a pagar/receber, caixa e razão.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('estoque','Estoque e compras','Insumos, lotes, validade e fichas técnicas.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('automacoes','Automações','Construtor de fluxos com gatilhos e ações.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('pets','Pets','Tutor e animais com histórico individual.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('veiculos','Veículos','Proprietário e veículos com histórico.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('matriculas','Matrículas e mensalidades','Planos recorrentes, frequência e acesso.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('projetos','Projetos e tarefas','Entregáveis, prazos e horas.','planned',false,false,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('prontuario','Prontuário profissional','Registros por atendimento com autoria, versões e auditoria.','restricted',false,true,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('odontograma','Odontograma','Mapa dentário interativo e plano de tratamento.','restricted',false,true,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();
INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES ('convenios','Convênios','Planos de saúde, autorizações e faturamento.','restricted',false,true,ARRAY[]::text[])
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();

-- Dependências (recriadas do catálogo)
DELETE FROM public.module_dependencies WHERE module_key IN ('agenda','clientes','equipe','servicos','configuracoes','financeiro','retornos','pacotes','cupons','produtos','multiunidades','fidelidade','whatsapp','marketing','avaliacoes','galeria','recursos','turmas','recepcao','lista_espera','crm','formularios','documentos','orcamentos','ordens_servico','financeiro_completo','estoque','automacoes','pets','veiculos','matriculas','projetos','prontuario','odontograma','convenios');
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('financeiro','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('retornos','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('retornos','servicos') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('pacotes','servicos') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('cupons','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('fidelidade','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('whatsapp','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('marketing','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('avaliacoes','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('recursos','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('turmas','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('turmas','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('recepcao','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('lista_espera','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('lista_espera','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('crm','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('formularios','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('documentos','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('orcamentos','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('orcamentos','servicos') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('ordens_servico','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('financeiro_completo','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('estoque','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('pets','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('veiculos','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('matriculas','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('projetos','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('prontuario','clientes') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('prontuario','agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('odontograma','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.module_dependencies(module_key,requires_key) VALUES ('convenios','prontuario') ON CONFLICT DO NOTHING;

-- Segmentos
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('odontologia','dental','Odontologia','Clínicas e consultórios odontológicos de todas as especialidades.','Smile','dentista odonto ortodontia implante clinica dentaria',true,'{"terms":{"client":"Paciente","clients":"Pacientes","appointment":"Consulta","appointments":"Consultas","service":"Procedimento","services":"Procedimentos","professional":"Dentista","professionals":"Dentistas"},"questions":["team","physical","remote","multi_unit","shared_resources","billing_model","records","insurance"],"starter_services":[{"name":"Avaliação odontológica","duration":30,"icon":"🦷"},{"name":"Limpeza (profilaxia)","duration":45,"icon":"🦷"},{"name":"Restauração","duration":60,"icon":"🦷"},{"name":"Manutenção ortodôntica","duration":30,"icon":"🦷"}]}'::jsonb,1)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('clinica_medica','health','Clínicas médicas','Consultórios e clínicas de diversas especialidades.','Stethoscope','medico clinica consultorio consulta exame',true,'{"terms":{"client":"Paciente","clients":"Pacientes","appointment":"Consulta","appointments":"Consultas","service":"Procedimento","services":"Procedimentos","professional":"Médico","professionals":"Médicos"},"questions":["team","physical","remote","multi_unit","shared_resources","billing_model","records","insurance"],"starter_services":[{"name":"Consulta","duration":30,"icon":"🩺"},{"name":"Retorno","duration":20,"icon":"🩺"}]}'::jsonb,2)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('estetica_avancada','beauty','Estética avançada','Estética facial e corporal, depilação a laser e procedimentos autorizados.','Sparkles','estetica facial corporal laser harmonizacao drenagem',true,'{"terms":{"service":"Procedimento","services":"Procedimentos"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products","records"],"starter_services":[{"name":"Avaliação estética","duration":30,"icon":"🧖‍♀️"},{"name":"Limpeza de pele","duration":60,"icon":"🧖‍♀️"},{"name":"Drenagem linfática","duration":50,"icon":"🦵"}]}'::jsonb,3)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('psicologia','health','Psicologia','Atendimento psicológico presencial e on-line.','Brain','psicologo terapia sessao psicoterapia',true,'{"terms":{"client":"Paciente","clients":"Pacientes","appointment":"Sessão","appointments":"Sessões","service":"Atendimento","services":"Atendimentos","professional":"Psicólogo(a)","professionals":"Psicólogos(as)"},"questions":["team","physical","remote","billing_model","records","insurance"],"starter_services":[{"name":"Sessão individual","duration":50,"icon":"🧠"},{"name":"Primeira sessão (acolhimento)","duration":50,"icon":"🧠"}]}'::jsonb,4)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('fisioterapia','health','Fisioterapia','Avaliação funcional, sessões e reavaliações.','Activity','fisio reabilitacao pilates clinico rpg',true,'{"terms":{"client":"Paciente","clients":"Pacientes","appointment":"Sessão","appointments":"Sessões","service":"Procedimento","services":"Procedimentos","professional":"Fisioterapeuta","professionals":"Fisioterapeutas"},"questions":["team","physical","remote","multi_unit","shared_resources","billing_model","records","insurance"],"starter_services":[{"name":"Avaliação fisioterapêutica","duration":60,"icon":"🦴"},{"name":"Sessão de fisioterapia","duration":50,"icon":"🦴"}]}'::jsonb,5)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('nutricao','health','Nutrição','Avaliação nutricional, plano alimentar e acompanhamento.','Apple','nutricionista dieta plano alimentar',true,'{"terms":{"client":"Paciente","clients":"Pacientes","appointment":"Consulta","appointments":"Consultas","service":"Procedimento","services":"Procedimentos","professional":"Nutricionista","professionals":"Nutricionistas"},"questions":["team","physical","remote","billing_model","records","insurance"],"starter_services":[{"name":"Consulta nutricional","duration":60,"icon":"🥗"},{"name":"Retorno","duration":30,"icon":"🥗"}]}'::jsonb,6)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('podologia','health','Podologia','Cuidados com os pés, procedimentos e manutenção.','Footprints','podologo pes unha encravada',true,'{"terms":{"client":"Paciente","clients":"Pacientes","appointment":"Consulta","appointments":"Consultas","service":"Procedimento","services":"Procedimentos","professional":"Podólogo(a)","professionals":"Podólogos(as)"},"questions":["team","physical","remote","multi_unit","shared_resources","billing_model","records","insurance"],"starter_services":[{"name":"Avaliação podológica","duration":30,"icon":"👣"},{"name":"Podologia (procedimento)","duration":45,"icon":"👣"}]}'::jsonb,7)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('massoterapia','health','Massoterapia','Massagens terapêuticas e relaxantes.','HandHeart','massagem massoterapeuta relaxante spa',false,'{"terms":{"appointment":"Sessão","appointments":"Sessões","professional":"Massoterapeuta","professionals":"Massoterapeutas"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Massagem relaxante","duration":60,"icon":"💆"},{"name":"Drenagem linfática","duration":50,"icon":"🦵"}]}'::jsonb,8)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('veterinaria','pet','Veterinária','Consultas, vacinas, exames e internação.','PawPrint','veterinario clinica pet animal vacina',true,'{"terms":{"client":"Tutor","clients":"Tutores","professional":"Veterinário(a)","professionals":"Veterinários(as)","appointment":"Consulta","appointments":"Consultas"},"questions":["team","physical","remote","multi_unit","shared_resources","billing_model","records","insurance"],"starter_services":[{"name":"Consulta veterinária","duration":30,"icon":"🐾"},{"name":"Vacinação","duration":15,"icon":"🐾"}]}'::jsonb,9)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('pet_shop','pet','Pet shop','Banho, tosa, leva e traz e venda de produtos.','Dog','banho tosa petshop cachorro gato',false,'{"terms":{"client":"Tutor","clients":"Tutores"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Banho","duration":60,"icon":"🛁"},{"name":"Banho e tosa","duration":90,"icon":"🐶"}]}'::jsonb,10)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('salao_beleza','beauty','Salão de beleza','Cabelo, coloração, tratamentos e serviços combinados.','Scissors','salao cabeleireiro cabelo coloracao escova',false,'{"terms":{},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Corte feminino","duration":60,"icon":"💇‍♀️"},{"name":"Escova","duration":45,"icon":"💁‍♀️"},{"name":"Coloração","duration":120,"icon":"🎨"}]}'::jsonb,11)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('barbearia','beauty','Barbearia','Corte, barba, combos, fila e clube de assinatura.','Scissors','barbeiro barba corte masculino',false,'{"terms":{"professional":"Barbeiro","professionals":"Barbeiros"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Corte","duration":30,"icon":"💈"},{"name":"Barba","duration":30,"icon":"🧔"},{"name":"Corte + barba","duration":60,"icon":"💈"}]}'::jsonb,12)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('manicure','beauty','Manicure e nail designer','Unhas, alongamentos, manutenção e nail art.','Paintbrush','manicure pedicure unha gel alongamento nail',false,'{"terms":{"professional":"Manicure","professionals":"Manicures"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Manicure","duration":45,"icon":"💅"},{"name":"Pedicure","duration":45,"icon":"🦶"},{"name":"Alongamento em gel","duration":120,"icon":"💎"}]}'::jsonb,13)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('tatuagem','beauty','Tatuagem e piercing','Projetos, orçamento, sinal, sessões e retoques.','PenTool','tatuador tattoo piercing estudio',false,'{"terms":{"appointment":"Sessão","appointments":"Sessões","professional":"Tatuador(a)","professionals":"Tatuadores(as)"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Avaliação de projeto","duration":30,"icon":"🖋️"},{"name":"Sessão de tatuagem","duration":180,"icon":"🖋️"},{"name":"Piercing","duration":30,"icon":"💍"}]}'::jsonb,14)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('personal_trainer','fitness','Personal trainer','Avaliação física, treinos e sessões individuais ou em grupo.','Dumbbell','personal treino musculacao avaliacao fisica',false,'{"terms":{"client":"Aluno","clients":"Alunos","appointment":"Aula","appointments":"Aulas","professional":"Personal","professionals":"Personais"},"questions":["team","physical","home_service","remote","group_sessions","billing_model"],"starter_services":[{"name":"Avaliação física","duration":60,"icon":"💪"},{"name":"Treino personalizado","duration":60,"icon":"💪"}]}'::jsonb,15)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('pilates','fitness','Pilates','Turmas, aparelhos, reposições e mensalidades.','PersonStanding','pilates studio aparelho solo reposicao',false,'{"terms":{"client":"Aluno","clients":"Alunos","appointment":"Aula","appointments":"Aulas","professional":"Instrutor","professionals":"Instrutores"},"questions":["team","physical","multi_unit","shared_resources","group_sessions","billing_model","records"],"starter_services":[{"name":"Aula experimental","duration":50,"icon":"🧘"},{"name":"Aula de pilates","duration":50,"icon":"🧘"}]}'::jsonb,16)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('academia','fitness','Academia','Matrículas, planos, check-in, turmas e frequência.','Dumbbell','academia musculacao matricula aula coletiva',false,'{"terms":{"client":"Aluno","clients":"Alunos","appointment":"Aula","appointments":"Aulas","professional":"Instrutor","professionals":"Instrutores"},"questions":["team","multi_unit","group_sessions","billing_model","sells_products"],"starter_services":[{"name":"Avaliação física","duration":45,"icon":"💪"},{"name":"Aula coletiva","duration":60,"icon":"💪"}]}'::jsonb,17)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('estetica_automotiva','auto','Estética automotiva','Lavagem, polimento, vitrificação e detalhamento.','Car','lava jato lavagem polimento vitrificacao detalhamento',false,'{"terms":{"appointment":"Serviço agendado","appointments":"Serviços agendados"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Lavagem completa","duration":60},{"name":"Polimento","duration":180},{"name":"Higienização interna","duration":120}]}'::jsonb,18)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('oficina','auto','Oficina mecânica','Diagnóstico, orçamento, peças, ordem de serviço e garantia.','Wrench','mecanico oficina revisao manutencao carro',false,'{"terms":{"appointment":"Entrada","appointments":"Entradas","professional":"Mecânico","professionals":"Mecânicos"},"questions":["team","physical","home_service","multi_unit","shared_resources","billing_model","sells_products"],"starter_services":[{"name":"Avaliação/diagnóstico","duration":60},{"name":"Revisão","duration":120},{"name":"Troca de óleo","duration":45}]}'::jsonb,19)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('consultoria','business','Consultoria','Reuniões, propostas, contratos, projetos e horas.','Briefcase','consultor consultoria reuniao projeto assessoria',false,'{"terms":{"appointment":"Reunião","appointments":"Reuniões","professional":"Consultor(a)","professionals":"Consultores(as)"},"questions":["team","physical","remote","multi_unit","billing_model"],"starter_services":[{"name":"Reunião de diagnóstico","duration":60},{"name":"Reunião de acompanhamento","duration":60}]}'::jsonb,20)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('professor','business','Professores particulares','Aulas individuais e em turma, frequência e mensalidades.','GraduationCap','professor aula particular reforco idioma musica',false,'{"terms":{"client":"Aluno","clients":"Alunos","appointment":"Aula","appointments":"Aulas","professional":"Professor(a)","professionals":"Professores(as)"},"questions":["team","physical","home_service","remote","group_sessions","billing_model"],"starter_services":[{"name":"Aula individual","duration":60},{"name":"Aula experimental","duration":30}]}'::jsonb,21)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('fotografo','business','Fotógrafos','Eventos, ensaios, contratos, sinal e entrega de galerias.','Camera','fotografo ensaio evento casamento book',false,'{"terms":{"appointment":"Sessão","appointments":"Sessões","professional":"Fotógrafo(a)","professionals":"Fotógrafos(as)"},"questions":["team","physical","home_service","billing_model"],"starter_services":[{"name":"Ensaio fotográfico","duration":120},{"name":"Cobertura de evento","duration":240}]}'::jsonb,22)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('prestador_servicos','business','Prestadores de serviços','Assistência técnica, limpeza, instalação e manutenção.','Hammer','assistencia tecnica limpeza instalacao manutencao jardinagem',false,'{"terms":{"appointment":"Visita","appointments":"Visitas","professional":"Técnico(a)","professionals":"Técnicos(as)"},"questions":["team","home_service","multi_unit","billing_model","sells_products"],"starter_services":[{"name":"Visita técnica","duration":60},{"name":"Manutenção","duration":120}]}'::jsonb,23)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('locacao_espacos','business','Locação de espaços','Salas, quadras, coworking, estúdios e auditórios.','Building2','locacao sala quadra coworking estudio auditorio aluguel',false,'{"terms":{"client":"Locatário","clients":"Locatários","appointment":"Reserva","appointments":"Reservas","service":"Espaço","services":"Espaços","professional":"Responsável","professionals":"Responsáveis"},"questions":["team","multi_unit","shared_resources","billing_model"],"starter_services":[{"name":"Reserva por hora","duration":60}]}'::jsonb,24)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;
INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES ('outros','business','Outros serviços','Monte a configuração do seu jeito: nomes, módulos e regras.','Settings2','outro personalizado diferente',false,'{"terms":{},"questions":["team","physical","home_service","remote","multi_unit","shared_resources","group_sessions","billing_model","sells_products"],"starter_services":[]}'::jsonb,25)
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;

-- Módulos sugeridos por segmento (recriados do catálogo)
DELETE FROM public.segment_modules WHERE segment_key IN ('odontologia','clinica_medica','estetica_avancada','psicologia','fisioterapia','nutricao','podologia','massoterapia','veterinaria','pet_shop','salao_beleza','barbearia','manicure','tatuagem','personal_trainer','pilates','academia','estetica_automotiva','oficina','consultoria','professor','fotografo','prestador_servicos','locacao_espacos','outros');
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','odontograma') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','convenios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('odontologia','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','recepcao') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('clinica_medica','convenios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','cupons') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','marketing') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','galeria') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_avancada','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('psicologia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('psicologia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('psicologia','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('psicologia','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('psicologia','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('psicologia','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fisioterapia','convenios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('nutricao','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('podologia','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','cupons') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('massoterapia','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','prontuario') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','pets') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('veterinaria','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','pets') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pet_shop','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','cupons') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','marketing') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','galeria') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('salao_beleza','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','cupons') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','marketing') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','galeria') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('barbearia','matriculas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','retornos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','cupons') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','marketing') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','galeria') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('manicure','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','galeria') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('tatuagem','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','matriculas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','turmas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('personal_trainer','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','matriculas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','turmas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('pilates','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','matriculas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','turmas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','formularios') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('academia','produtos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','veiculos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','ordens_servico') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('estetica_automotiva','fidelidade') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','veiculos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','ordens_servico') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('oficina','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','crm') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('consultoria','projetos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','matriculas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','turmas') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('professor','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','projetos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('fotografo','galeria') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','orcamentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','ordens_servico') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','estoque') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('prestador_servicos','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','lista_espera') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','recursos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','documentos') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('locacao_espacos','pacotes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('outros','financeiro') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('outros','whatsapp') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('outros','avaliacoes') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key,module_key) VALUES ('outros','lista_espera') ON CONFLICT DO NOTHING;

COMMIT;
