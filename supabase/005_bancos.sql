-- Ligação com os bancos (Open Finance, pelo Pluggy). As chaves de acesso ficam só no servidor, nos segredos da função gastos-bancos. Só mexe no que começa com gastos_.
create table public.gastos_ligacoes (
  conta_id uuid primary key, -- uma conta do app recebe de um lugar só
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  item uuid not null,    -- a ligação com o banco, no Pluggy
  externa uuid not null, -- a conta ou o cartão dentro dela
  nome text not null check (length(nome) between 1 and 80),
  corte date not null,   -- até aqui vale o extrato; daqui em diante vale o banco
  lida_em timestamptz,
  criada_em timestamptz not null default now(),
  unique (user_id, externa),
  foreign key (user_id, conta_id) references public.gastos_contas(user_id, id) on delete cascade
);
-- O que o banco mandou e a qual lançamento corresponde. Sem lançamento: apagado por você ou anterior ao corte.
create table public.gastos_banco (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  conta_id uuid not null,
  externo uuid not null,
  lancamento_id uuid references public.gastos_lancamentos(id) on delete set null,
  data date not null, descricao text not null, valor numeric(14,2) not null,
  pendente boolean not null default false,
  situacao text not null default 'ligado' check (situacao in ('ligado','novo','antes')), -- antes: é de antes do corte e não está no extrato
  sumiu_em timestamptz,
  unique (user_id, conta_id, externo),
  foreign key (user_id, conta_id) references public.gastos_contas(user_id, id) on delete cascade
);
create index on public.gastos_banco (lancamento_id);
do $$ declare t text; begin
  foreach t in array array['gastos_ligacoes','gastos_banco'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy dono on public.%I for all to authenticated
      using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
      with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))', t);
  end loop;
end $$;

-- A parcela que se lê na descrição, como "2/10". O banco e a fatura podem datar a mesma parcela em dias bem diferentes.
create function public.gastos_parcela(p text) returns text language sql immutable set search_path = '' as $$ select substring(p from ' - Parcela (\d+/\d+)$') $$;
-- Dias de distância aceitos para dizer que duas linhas do mesmo valor são a mesma movimentação; nulo quando não podem ser.
create function public.gastos_folga(p_a text, p_b text, p_cartao boolean) returns int language sql immutable set search_path = '' as $$
  select case when public.gastos_parcela(p_a) is distinct from public.gastos_parcela(p_b) then null
    when public.gastos_parcela(p_a) is not null then 35 when p_cartao then 5 else 3 end $$;

-- Recebe tudo o que o banco mostra de p_desde em diante. itens: [{externo, data, descricao, valor, natureza, categoria_id, nota, saque, pendente, aberta}]
-- 1) o que já veio antes só é atualizado; 2) o que já está no app, por extrato ou à mão, é ligado; 3) o resto entra, se for do corte em diante.
create function public.gastos_sincronizar(p_conta uuid, p_desde date, p_itens jsonb, p_saldo numeric default null, p_dia date default current_date) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := (select auth.uid()); v_lig record; v_cartao boolean; v_titular text; v_moeda text; i jsonb; m record; v_l uuid; d int; v_cart record;
  v_novos int := 0; v_ligados int := 0; v_sairam int := 0;
begin
  if v_user is null then raise exception 'Entre na sua conta.'; end if;
  if jsonb_array_length(p_itens) > 5000 then raise exception 'O banco mandou lançamentos demais de uma vez.'; end if;
  select * into v_lig from public.gastos_ligacoes where conta_id = p_conta and user_id = v_user for update;
  if v_lig.conta_id is null then raise exception 'Esta conta não está ligada a um banco.'; end if;
  select tipo = 'cartao', titular, moeda into v_cartao, v_titular, v_moeda from public.gastos_contas where id = p_conta;

  -- quem não veio desta vez pode ter trocado de identificador ou ter sido cancelado
  update public.gastos_banco b set sumiu_em = case when x.veio then null else coalesce(b.sumiu_em, now()) end
    from (select g.id, exists (select 1 from jsonb_array_elements(p_itens) j where (j->>'externo')::uuid = g.externo) as veio
      from public.gastos_banco g where g.user_id = v_user and g.conta_id = p_conta and g.data >= p_desde) x where b.id = x.id;

  -- 1) já conhecido: o banco pode corrigir data, valor ou nome. Categoria e tipo ficam como você deixou, e o que veio de extrato não muda.
  for i in select * from jsonb_array_elements(p_itens) loop
    select * into m from public.gastos_banco where user_id = v_user and conta_id = p_conta and externo = (i->>'externo')::uuid;
    continue when m.id is null;
    if m.lancamento_id is not null and (m.data, m.valor, m.descricao) is distinct from ((i->>'data')::date, (i->>'valor')::numeric, left(i->>'descricao', 300)) then
      update public.gastos_lancamentos set data = (i->>'data')::date, valor = (i->>'valor')::numeric,
          descricao = case when descricao = m.descricao then left(i->>'descricao', 300) else descricao end
        where id = m.lancamento_id and chave is null and m.situacao = 'novo';
    end if;
    update public.gastos_banco set data = (i->>'data')::date, valor = (i->>'valor')::numeric, descricao = left(i->>'descricao', 300), pendente = coalesce((i->>'pendente')::boolean, false) where id = m.id;
  end loop;

  -- 2) do par mais próximo para o mais distante, para uma compra não tomar o lugar de outra igual
  for d in 0..35 loop
    for i in select j from jsonb_array_elements(p_itens) j where not exists (select 1 from public.gastos_banco b where b.user_id = v_user and b.conta_id = p_conta and b.externo = (j->>'externo')::uuid) loop
      select l.id into v_l from public.gastos_lancamentos l
        where l.user_id = v_user and l.conta_id = p_conta and l.valor = (i->>'valor')::numeric and abs(l.data - (i->>'data')::date) = d
          and d <= case when l.chave is null and not exists (select 1 from public.gastos_banco b where b.lancamento_id = l.id) then 3 else public.gastos_folga(l.descricao, i->>'descricao', v_cartao) end
          and not exists (select 1 from public.gastos_banco b where b.lancamento_id = l.id and b.sumiu_em is null)
        order by lower(l.descricao) <> lower(i->>'descricao'), l.criado_em limit 1;
      continue when v_l is null;
      -- mesmo lançamento com identificador novo: fica só o novo
      select b.situacao into m from public.gastos_banco b where b.lancamento_id = v_l limit 1;
      insert into public.gastos_banco (user_id, conta_id, externo, lancamento_id, data, descricao, valor, pendente, situacao)
        values (v_user, p_conta, (i->>'externo')::uuid, v_l, (i->>'data')::date, left(i->>'descricao', 300), (i->>'valor')::numeric, coalesce((i->>'pendente')::boolean, false), coalesce(m.situacao, 'ligado'));
      delete from public.gastos_banco where lancamento_id = v_l and externo <> (i->>'externo')::uuid;
      v_ligados := v_ligados + 1;
    end loop;
  end loop;

  -- 3) novidade. No cartão, a compra de poucos dias antes do corte que não está em fatura fechada também é novidade.
  for i in select j from jsonb_array_elements(p_itens) j where not exists (select 1 from public.gastos_banco b where b.user_id = v_user and b.conta_id = p_conta and b.externo = (j->>'externo')::uuid) order by j->>'data' loop
    v_l := null;
    -- você apagou este lançamento e o banco só trocou o identificador: continua apagado
    if exists (select 1 from public.gastos_banco b where b.user_id = v_user and b.conta_id = p_conta and b.sumiu_em is not null and b.lancamento_id is null and b.situacao <> 'antes' and b.valor = (i->>'valor')::numeric and b.data = (i->>'data')::date and b.descricao = left(i->>'descricao', 300)) then
      update public.gastos_banco set externo = (i->>'externo')::uuid, sumiu_em = null where id = (select b.id from public.gastos_banco b where b.user_id = v_user and b.conta_id = p_conta and b.sumiu_em is not null and b.lancamento_id is null and b.situacao <> 'antes' and b.valor = (i->>'valor')::numeric and b.data = (i->>'data')::date and b.descricao = left(i->>'descricao', 300) limit 1);
      continue;
    end if;
    if (i->>'data')::date >= v_lig.corte or (v_cartao and coalesce((i->>'aberta')::boolean, false) and (i->>'data')::date >= v_lig.corte - 10) then
      insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, categoria_id, nota)
        values (v_user, p_conta, (i->>'data')::date, left(i->>'descricao', 300), (i->>'valor')::numeric, i->>'natureza', nullif(i->>'categoria_id','')::uuid, i->>'nota') returning id into v_l;
      v_novos := v_novos + 1;
      -- o extrato foi tirado no meio do último dia dele: o saldo daquele dia passa a contar com o que faltava
      if not v_cartao then update public.gastos_saldos set valor = valor + (i->>'valor')::numeric where user_id = v_user and conta_id = p_conta and data = (i->>'data')::date and data = v_lig.corte and fonte = 'extrato'; end if;
      if coalesce((i->>'saque')::boolean, false) then
        select id, titular into v_cart from public.gastos_contas where user_id = v_user and tipo = 'dinheiro' and moeda = v_moeda order by titular <> v_titular, criado_em limit 1;
        if v_cart.id is not null then
          insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, par_id)
            values (v_user, v_cart.id, (i->>'data')::date, 'Saque', -(i->>'valor')::numeric, case when v_cart.titular = v_titular then 'transferencia' else 'repasse' end, v_l);
          update public.gastos_lancamentos p set par_id = l.id, natureza = l.natureza from public.gastos_lancamentos l where p.id = v_l and l.par_id = v_l;
        end if;
      end if;
    end if;
    insert into public.gastos_banco (user_id, conta_id, externo, lancamento_id, data, descricao, valor, pendente, situacao)
      values (v_user, p_conta, (i->>'externo')::uuid, v_l, (i->>'data')::date, left(i->>'descricao', 300), (i->>'valor')::numeric, coalesce((i->>'pendente')::boolean, false), case when v_l is null then 'antes' else 'novo' end);
  end loop;

  -- compra pendente que o banco cancelou: sai depois de 3 dias sem aparecer. O que já tinha sido confirmado nunca sai sozinho.
  with fora as (delete from public.gastos_lancamentos l using public.gastos_banco b
    where b.lancamento_id = l.id and b.user_id = v_user and b.conta_id = p_conta and b.pendente and b.situacao = 'novo' and l.chave is null and b.sumiu_em < now() - interval '3 days' returning l.id)
    select count(*) into v_sairam from fora;

  -- só o último saldo do banco fica: ele é do meio do dia, então não serve de marco para o passado
  if p_saldo is not null and not v_cartao then
    delete from public.gastos_saldos where user_id = v_user and conta_id = p_conta and fonte = 'banco';
    insert into public.gastos_saldos (user_id, conta_id, data, valor, fonte) values (v_user, p_conta, p_dia, p_saldo, 'banco') on conflict (user_id, conta_id, data) do nothing;
  end if;
  update public.gastos_ligacoes set lida_em = now() where conta_id = p_conta;
  perform public.gastos_reconciliar();
  return jsonb_build_object('novos', v_novos, 'ligados', v_ligados, 'sairam', v_sairam,
    'antes', (select count(*) from public.gastos_banco where user_id = v_user and conta_id = p_conta and situacao = 'antes' and sumiu_em is null),
    'sumidos', (select count(*) from public.gastos_banco where user_id = v_user and conta_id = p_conta and lancamento_id is not null and not pendente and sumiu_em < now() - interval '3 days'));
end $$;

-- Liga uma conta do app a uma conta do banco. O corte é o último dia coberto por extrato; sem extrato, tudo o que o banco tiver entra.
create function public.gastos_ligar(p_conta uuid, p_item uuid, p_externa uuid, p_nome text) returns date
language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_corte date;
begin
  if not exists (select 1 from public.gastos_contas where id = p_conta and user_id = v_user and tipo <> 'dinheiro') then raise exception 'Conta não encontrada.'; end if;
  select coalesce(max(fim), date '2026-01-01') into v_corte from public.gastos_importacoes where user_id = v_user and conta_id = p_conta;
  delete from public.gastos_ligacoes where user_id = v_user and externa = p_externa and conta_id <> p_conta;
  insert into public.gastos_ligacoes (conta_id, user_id, item, externa, nome, corte) values (p_conta, v_user, p_item, p_externa, left(p_nome, 80), v_corte)
    on conflict (conta_id) do update set item = excluded.item, externa = excluded.externa, nome = excluded.nome, lida_em = null; -- religar mantém o corte
  select corte into v_corte from public.gastos_ligacoes where conta_id = p_conta;
  return v_corte;
end $$;

-- No cartão, a compra que ficou fora da fatura fechada conta mesmo com data de antes do fechamento.
create or replace function public.gastos_posicao(p_ate date default current_date)
returns table (conta_id uuid, base_data date, base_valor numeric, fonte text, movimento numeric, saldo numeric)
language sql stable security invoker set search_path = '' as $$
  select c.id, b.data, b.valor, b.fonte, m.v, b.valor + m.v
  from public.gastos_contas c
  left join lateral (select s.data, s.valor, s.fonte, s.importacao_id from public.gastos_saldos s where s.conta_id = c.id
    order by (s.data > p_ate), case when s.data <= p_ate then p_ate - s.data else s.data - p_ate end limit 1) b on true
  left join lateral (select
      -- a fatura pode trazer uma linha com data depois do fechamento, e ela já está no total
      coalesce(sum(l.valor) filter (where l.conta_id = c.id and l.data <= p_ate and case when c.tipo <> 'cartao' then l.data > b.data else l.importacao_id is distinct from b.importacao_id
        and (l.data > b.data or (b.data <= p_ate and l.importacao_id is null and exists (select 1 from public.gastos_banco k where k.lancamento_id = l.id and k.situacao = 'novo'))) end), 0)
      - coalesce(sum(l.valor) filter (where l.conta_id = c.id and l.data > p_ate and l.data <= b.data), 0)
      -- pagamento que já saiu da conta e ainda não apareceu numa fatura
      - coalesce(sum(l.valor) filter (where c.tipo = 'cartao' and l.conta_id = c.paga_por and l.valor < 0 and l.data > b.data and l.data <= p_ate
          and l.natureza in ('transferencia','repasse') and lower(l.descricao) ~ 'fatura|cart[aã]o'
          and not exists (select 1 from public.gastos_lancamentos k where k.conta_id = c.id and k.valor = -l.valor and k.data > b.data and k.data between l.data - 4 and l.data + 4)), 0) as v
    from public.gastos_lancamentos l where l.conta_id in (c.id, c.paga_por)) m on b.data is not null
$$;

-- A mesma função de importar arquivo, agora reconhecendo também o que chegou antes pelo banco.
create or replace function public.gastos_importar(
  p_conta uuid, p_referencia text, p_formato text, p_inicio date, p_fim date, p_itens jsonb, p_marcas text[] default '{}'
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_moeda text; v_titular text; v_imp uuid; v_formato text; i jsonb; v_id uuid; v_manual uuid; v_par uuid;
  v_carteira uuid; v_dono text; v_criada boolean := false; v_cartao boolean; v_prov record;
  v_novos int := 0; v_rep int := 0; v_ligados int := 0;
begin
  if v_user is null then raise exception 'Entre na sua conta.'; end if;
  if jsonb_array_length(p_itens) > 5000 then raise exception 'Arquivo grande demais.'; end if;
  select moeda, titular, tipo = 'cartao' into v_moeda, v_titular, v_cartao from public.gastos_contas where id = p_conta and user_id = v_user;
  if v_moeda is null then raise exception 'Conta não encontrada.'; end if;

  select id, formato into v_imp, v_formato from public.gastos_importacoes
    where user_id = v_user and conta_id = p_conta and referencia = p_referencia for update;
  if v_imp is not null and p_referencia like 'fatura:%' and v_formato <> p_formato then
    raise exception 'Esta fatura já foi importada em %.', upper(v_formato);
  end if;
  if v_imp is null then
    insert into public.gastos_importacoes (user_id, conta_id, referencia, formato, inicio, fim)
      values (v_user, p_conta, p_referencia, p_formato, p_inicio, p_fim) returning id into v_imp;
    v_criada := true;
  end if;
  if cardinality(p_marcas) > 0 then
    update public.gastos_contas set marcas = (select array_agg(distinct m) from unnest(marcas || p_marcas) m) where id = p_conta and not marcas @> p_marcas;
  end if;

  for i in select * from jsonb_array_elements(p_itens) loop
    if exists (select 1 from public.gastos_lancamentos where user_id = v_user and conta_id = p_conta and chave = i->>'chave') then
      v_rep := v_rep + 1; continue;
    end if;
    -- lançamento digitado à mão que é a mesma movimentação: liga em vez de duplicar
    select l.id, l.par_id into v_manual, v_par from public.gastos_lancamentos l
      where l.user_id = v_user and l.conta_id = p_conta and l.chave is null
        and l.valor = (i->>'valor')::numeric
        and abs(l.data - (i->>'data')::date) <= case when exists (select 1 from public.gastos_banco b where b.lancamento_id = l.id) then public.gastos_folga(l.descricao, i->>'descricao', v_cartao) else 3 end
      order by abs(l.data - (i->>'data')::date), lower(l.descricao) <> lower(i->>'descricao'), l.criado_em limit 1;
    if v_manual is not null then
      update public.gastos_lancamentos set chave = i->>'chave', importacao_id = v_imp, data = (i->>'data')::date, ligado = true, aguarda = null where id = v_manual;
      v_ligados := v_ligados + 1; continue;
    end if;
    insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, categoria_id, chave, importacao_id, nota)
      values (v_user, p_conta, (i->>'data')::date, left(i->>'descricao', 300), (i->>'valor')::numeric, i->>'natureza',
              nullif(i->>'categoria_id','')::uuid, i->>'chave', v_imp, i->>'nota')
      returning id into v_id;
    v_novos := v_novos + 1;
    -- o valor de verdade chegou: sai o provisório, mesmo que estivesse em outra conta ou moeda
    if i->>'natureza' = 'gasto' then
      select l.id, l.viagem_id, l.categoria_id into v_prov from public.gastos_lancamentos l join public.gastos_contas c on c.id = l.conta_id
        where l.user_id = v_user and l.aguarda is not null and c.titular = v_titular and lower(i->>'descricao') ~ l.aguarda
          and l.data between (i->>'data')::date - 20 and (i->>'data')::date + 20
        order by abs(l.data - (i->>'data')::date) limit 1;
      if v_prov.id is not null then
        update public.gastos_lancamentos set viagem_id = coalesce(viagem_id, v_prov.viagem_id), categoria_id = coalesce(v_prov.categoria_id, categoria_id) where id = v_id;
        delete from public.gastos_lancamentos where id = v_prov.id;
      end if;
    end if;
    -- saque: o dinheiro entra na carteira da mesma moeda
    if coalesce((i->>'saque')::boolean, false) then
      select id, titular into v_carteira, v_dono from public.gastos_contas where user_id = v_user and tipo = 'dinheiro' and moeda = v_moeda order by titular <> v_titular, criado_em limit 1;
      if v_carteira is null then
        insert into public.gastos_contas (user_id, nome, tipo, moeda) values (v_user, 'Dinheiro', 'dinheiro', v_moeda) returning id, titular into v_carteira, v_dono;
      end if;
      insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, chave, importacao_id, par_id)
        values (v_user, v_carteira, (i->>'data')::date, 'Saque', -(i->>'valor')::numeric, case when v_dono = v_titular then 'transferencia' else 'repasse' end, 'saque:' || (i->>'chave'), v_imp, v_id);
      update public.gastos_lancamentos p set par_id = l.id, natureza = l.natureza from public.gastos_lancamentos l where p.id = v_id and l.par_id = v_id;
    end if;
  end loop;

  update public.gastos_importacoes set novos = novos + v_novos, repetidos = v_rep,
    inicio = least(inicio, p_inicio), fim = greatest(fim, p_fim) where id = v_imp;
  perform public.gastos_reconciliar();
  return jsonb_build_object('novos', v_novos, 'repetidos', v_rep, 'ligados', v_ligados, 'desfazer', case when v_criada then v_imp end);
end $$;

-- Desfazer um arquivo não pode esconder o que o banco mostra.
create or replace function public.gastos_desfazer_importacao(p_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_conta uuid;
begin
  select conta_id into v_conta from public.gastos_importacoes where id = p_id and user_id = v_user;
  if v_conta is null then raise exception 'Importação não encontrada.'; end if;
  -- o que este arquivo trouxe e o banco também mostra volta a ser avaliado na próxima leitura do banco
  delete from public.gastos_banco b using public.gastos_lancamentos l where b.lancamento_id = l.id and l.user_id = v_user and l.importacao_id = p_id and not l.ligado;
  update public.gastos_lancamentos set chave = null, importacao_id = null, ligado = false where user_id = v_user and importacao_id = p_id and ligado;
  delete from public.gastos_lancamentos where user_id = v_user and importacao_id = p_id;
  delete from public.gastos_importacoes where id = p_id;
  if not exists (select 1 from public.gastos_importacoes where conta_id = v_conta) then
    update public.gastos_contas set marcas = '{}' where id = v_conta;
  end if;
end $$;

revoke all on function public.gastos_parcela(text), public.gastos_folga(text,text,boolean), public.gastos_sincronizar(uuid,date,jsonb,numeric,date), public.gastos_ligar(uuid,uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.gastos_parcela(text), public.gastos_folga(text,text,boolean), public.gastos_sincronizar(uuid,date,jsonb,numeric,date), public.gastos_ligar(uuid,uuid,uuid,text) to authenticated;
