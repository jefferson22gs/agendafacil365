-- CRM 2.0, parte 2 (módulo universal 3): linha do tempo unificada do cliente.
-- Somente leitura: junta eventos que já existem (agendamentos, check-ins da recepção, lista de espera e ofertas,
-- tarefas e etiquetas do CRM) num único histórico, do mais recente para o mais antigo.
--  * Só a equipe do salão (dono, admin, profissional) consulta; cliente de outro salão = client_not_found.
--  * Registros antigos sem client_id (agendamentos, lista de espera) só entram pelo telefone quando ele é inequívoco:
--    chave normalizada portal_phone_key (sem DDI 55, só dígitos, 10–11 dígitos) igual e o telefone pertence a UM ÚNICO
--    cliente deste salão. Telefone compartilhado ou reutilizado = nada é associado e o histórico avisa com um evento
--    'phone_ambiguous' (contagem) para conferência manual. Nunca cruza salões.
--  * Não expõe dados clínicos: nenhuma tabela de prontuário é lida.
-- Aditiva: nenhuma tabela nova, nenhuma alteração de dados.
BEGIN;

CREATE OR REPLACE FUNCTION public.crm_client_timeline(p_salon uuid, p_client uuid, p_limit int DEFAULT 100)
RETURNS TABLE(occurred_at timestamptz, kind text, title text, detail text, status text, ref_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c clients; v_digits text; v_owners int; v_tz text; v_lim int := greatest(1, least(coalesce(p_limit, 100), 500));
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM clients WHERE id = p_client AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'client_not_found'; END IF;
  v_digits := public.portal_phone_key(c.phone);
  IF v_digits !~ '^[1-9][0-9]{9,10}$' THEN v_digits := NULL; END IF;
  IF v_digits IS NOT NULL THEN
    SELECT count(*) INTO v_owners FROM clients x WHERE x.salon_id = p_salon AND public.portal_phone_key(x.phone) = v_digits;
    IF v_owners <> 1 THEN v_digits := NULL; END IF; -- telefone compartilhado: não associa automaticamente
  END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;

  RETURN QUERY
  WITH appts AS (
    SELECT a.* FROM appointments a
     WHERE a.salon_id = p_salon
       AND (a.client_id = p_client
            OR (a.client_id IS NULL AND v_digits IS NOT NULL
                AND public.portal_phone_key(a.client_phone) = v_digits))
  ), ev AS (
    SELECT ((a.date + coalesce(a.start_time, '00:00'::time)) AT TIME ZONE v_tz) AS t, 'appointment'::text AS k,
           coalesce(s.name, 'Atendimento') AS ti,
           concat_ws(' · ', to_char(a.date, 'DD/MM/YYYY') || ' ' || to_char(a.start_time, 'HH24:MI'), p.name,
                     CASE WHEN a.final_price IS NOT NULL THEN 'R$ ' || to_char(a.final_price, 'FM999G990D00') END) AS de,
           a.status::text AS st, a.id AS r
      FROM appts a LEFT JOIN services s ON s.id = a.service_id LEFT JOIN professionals p ON p.id = a.professional_id
    UNION ALL
    SELECT ch.arrived_at, 'checkin', 'Chegada registrada na recepção', NULL, ch.stage, ch.appointment_id
      FROM appointment_checkins ch JOIN appts a ON a.id = ch.appointment_id WHERE ch.arrived_at IS NOT NULL
    UNION ALL
    SELECT w.created_at, 'waitlist', 'Entrou na lista de espera', nullif(concat_ws(' · ', s.name, to_char(w.preferred_date, 'DD/MM/YYYY')), ''),
           w.status::text, w.id
      FROM waitlist w LEFT JOIN services s ON s.id = w.service_id
     WHERE w.salon_id = p_salon AND (w.client_id = p_client
           OR (w.client_id IS NULL AND v_digits IS NOT NULL AND public.portal_phone_key(w.client_phone) = v_digits))
    UNION ALL
    SELECT o.created_at, 'waitlist_offer', 'Vaga oferecida da lista de espera',
           to_char(o.offer_date, 'DD/MM/YYYY') || ' ' || to_char(o.start_time, 'HH24:MI'), o.status, o.id
      FROM waitlist_offers o JOIN waitlist w ON w.id = o.waitlist_id
     WHERE o.salon_id = p_salon AND (w.client_id = p_client
           OR (w.client_id IS NULL AND v_digits IS NOT NULL AND public.portal_phone_key(w.client_phone) = v_digits))
    UNION ALL
    SELECT t.created_at, 'task', t.title, CASE WHEN t.due_at IS NOT NULL THEN 'Prazo ' || to_char(t.due_at AT TIME ZONE v_tz, 'DD/MM HH24:MI') END,
           t.status, t.id
      FROM crm_tasks t WHERE t.salon_id = p_salon AND t.client_id = p_client
    UNION ALL
    SELECT t.done_at, 'task_done', 'Tarefa concluída: ' || t.title, NULL, 'done', t.id
      FROM crm_tasks t WHERE t.salon_id = p_salon AND t.client_id = p_client AND t.status = 'done' AND t.done_at IS NOT NULL
    UNION ALL
    SELECT ct.created_at, 'tag', 'Etiqueta aplicada: ' || g.name, NULL, NULL, g.id
      FROM crm_client_tags ct JOIN crm_tags g ON g.id = ct.tag_id WHERE ct.salon_id = p_salon AND ct.client_id = p_client
    UNION ALL
    SELECT c.created_at, 'client_created', 'Cadastro do cliente', NULL, NULL, c.id
    UNION ALL
    -- Aviso de conferência: telefone do cliente é de mais de um cadastro e há registros sem vínculo com esse número.
    SELECT now(), 'phone_ambiguous', 'Registros antigos com este telefone não foram associados',
           n::text || ' registro(s) sem cadastro usam um telefone compartilhado por mais de um cliente. Confira e vincule manualmente.', NULL, NULL::uuid
      FROM (SELECT count(*) n FROM appointments a2
             WHERE a2.salon_id = p_salon AND a2.client_id IS NULL AND coalesce(v_owners, 0) > 1
               AND public.portal_phone_key(a2.client_phone) = public.portal_phone_key(c.phone)) amb
     WHERE amb.n > 0
  )
  SELECT ev.t, ev.k, ev.ti, ev.de, ev.st, ev.r FROM ev WHERE ev.t IS NOT NULL
   ORDER BY ev.t DESC, ev.k LIMIT v_lim;
END $$;

REVOKE ALL ON FUNCTION public.crm_client_timeline(uuid, uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_client_timeline(uuid, uuid, int) TO authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP FUNCTION IF EXISTS public.crm_client_timeline(uuid, uuid, int);
