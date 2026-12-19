CREATE TABLE public.clientes (phone text PRIMARY KEY, name text NOT NULL, cancelamentos bigint[] NOT NULL DEFAULT '{}', bloqueado_ate bigint, criado_em bigint NOT NULL);
GRANT ALL ON public.clientes TO service_role;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.agendamentos (id text PRIMARY KEY, phone text NOT NULL REFERENCES public.clientes(phone), name text NOT NULL, service text NOT NULL, price integer NOT NULL, date date NOT NULL, time text NOT NULL, status text NOT NULL DEFAULT 'ativo', criado_em bigint NOT NULL, cancelado_em bigint);
GRANT ALL ON public.agendamentos TO service_role;
ALTER TABLE public.agendamentos ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX agendamentos_active_phone ON public.agendamentos(phone) WHERE status = 'ativo';
CREATE UNIQUE INDEX agendamentos_active_slot ON public.agendamentos(date,time) WHERE status = 'ativo';
CREATE INDEX agendamentos_phone_status ON public.agendamentos(phone,status);
CREATE TABLE public.chat_sessions (id uuid PRIMARY KEY, phone text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.chat_sessions TO service_role;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.chat_identify(p_phone text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.clientes; a public.agendamentos;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
IF p_phone !~ '^\d{10,11}$' THEN RAISE EXCEPTION 'Invalid phone'; END IF;
INSERT INTO public.chat_sessions(id,phone) VALUES(auth.uid(),p_phone) ON CONFLICT(id) DO UPDATE SET phone=excluded.phone;
SELECT * INTO c FROM public.clientes WHERE phone=p_phone;
SELECT * INTO a FROM public.agendamentos WHERE phone=p_phone AND status='ativo' LIMIT 1;
RETURN jsonb_build_object('customer',CASE WHEN c.phone IS NOT NULL THEN to_jsonb(c) ELSE NULL END,'appointment',CASE WHEN a.id IS NOT NULL THEN to_jsonb(a) ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION public.chat_identify(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_identify(text) TO authenticated;
CREATE FUNCTION public.chat_slots(p_date date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; available jsonb;
BEGIN
IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.chat_sessions WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Unauthorized'; END IF;
IF p_date < today OR p_date > today+2 THEN RAISE EXCEPTION 'Invalid date'; END IF;
SELECT coalesce(jsonb_agg(t ORDER BY t),'[]'::jsonb) INTO available FROM unnest(ARRAY['09:00','09:30','10:00','10:30','11:00','11:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00','17:30']) t
WHERE (p_date::text || ' ' || t)::timestamp AT TIME ZONE 'America/Sao_Paulo' > now()
AND NOT EXISTS(SELECT 1 FROM public.agendamentos a WHERE a.date=p_date AND a.time=t AND a.status='ativo');
RETURN available;
END $$;
REVOKE ALL ON FUNCTION public.chat_slots(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_slots(date) TO authenticated;
CREATE FUNCTION public.chat_book(p_service text,p_date date,p_time text,p_name text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ph text; c public.clientes; a public.agendamentos; ms bigint := floor(extract(epoch FROM clock_timestamp())*1000); cost integer; today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
SELECT phone INTO ph FROM public.chat_sessions WHERE id=auth.uid() FOR UPDATE;
IF ph IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
PERFORM pg_advisory_xact_lock(hashtext(ph));
SELECT * INTO c FROM public.clientes WHERE phone=ph FOR UPDATE;
IF c.bloqueado_ate > ms THEN RETURN jsonb_build_object('kind','blocked','until',c.bloqueado_ate); END IF;
SELECT * INTO a FROM public.agendamentos WHERE phone=ph AND status='ativo' LIMIT 1;
IF a.id IS NOT NULL THEN RETURN jsonb_build_object('kind','active','appointment',to_jsonb(a)); END IF;
cost := CASE p_service WHEN 'Corte' THEN 40 WHEN 'Barba' THEN 25 WHEN 'Corte + Barba' THEN 60 ELSE NULL END;
IF cost IS NULL OR p_date < today OR p_date > today+2 OR NOT(p_time=ANY(ARRAY['09:00','09:30','10:00','10:30','11:00','11:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00','17:30'])) THEN RAISE EXCEPTION 'Invalid booking'; END IF;
PERFORM pg_advisory_xact_lock(hashtext(p_date::text||p_time));
IF (p_date::text||' '||p_time)::timestamp AT TIME ZONE 'America/Sao_Paulo' <= now() OR EXISTS(SELECT 1 FROM public.agendamentos WHERE date=p_date AND time=p_time AND status='ativo') THEN RETURN jsonb_build_object('kind','occupied'); END IF;
IF c.phone IS NULL THEN
IF length(trim(p_name))>60 OR trim(p_name) !~ '^\S+\s+\S+' THEN RAISE EXCEPTION 'Invalid name'; END IF;
INSERT INTO public.clientes(phone,name,criado_em) VALUES(ph,trim(p_name),ms) RETURNING * INTO c;
END IF;
INSERT INTO public.agendamentos(id,phone,name,service,price,date,time,criado_em) VALUES('ag-'||ms||'-'||substr(gen_random_uuid()::text,1,8),ph,c.name,p_service,cost,p_date,p_time,ms) RETURNING * INTO a;
RETURN jsonb_build_object('kind','booked','appointment',to_jsonb(a));
END $$;
REVOKE ALL ON FUNCTION public.chat_book(text,date,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_book(text,date,text,text) TO authenticated;
CREATE FUNCTION public.chat_cancel() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ph text; c public.clientes; a public.agendamentos; ms bigint := floor(extract(epoch FROM clock_timestamp())*1000); history bigint[]; blocked bigint;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
SELECT phone INTO ph FROM public.chat_sessions WHERE id=auth.uid() FOR UPDATE;
IF ph IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
PERFORM pg_advisory_xact_lock(hashtext(ph));
SELECT * INTO c FROM public.clientes WHERE phone=ph FOR UPDATE;
IF c.bloqueado_ate > ms THEN RETURN jsonb_build_object('kind','blocked','until',c.bloqueado_ate); END IF;
SELECT * INTO a FROM public.agendamentos WHERE phone=ph AND status='ativo' FOR UPDATE;
IF a.id IS NULL THEN RETURN jsonb_build_object('kind','missing'); END IF;
IF (a.date::text||' '||a.time)::timestamp AT TIME ZONE 'America/Sao_Paulo' < now()+interval '2 hours' THEN RETURN jsonb_build_object('kind','late'); END IF;
SELECT coalesce(array_agg(t),'{}'::bigint[]) INTO history FROM unnest(c.cancelamentos) t WHERE t>=ms-2592000000;
history := array_append(history,ms);
blocked := CASE WHEN cardinality(history)>=3 THEN ms+2592000000 ELSE NULL END;
UPDATE public.agendamentos SET status='cancelado',cancelado_em=ms WHERE id=a.id;
UPDATE public.clientes SET cancelamentos=history,bloqueado_ate=blocked WHERE phone=ph;
RETURN jsonb_build_object('kind','cancelled','count',cardinality(history),'until',blocked);
END $$;
REVOKE ALL ON FUNCTION public.chat_cancel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_cancel() TO authenticated;