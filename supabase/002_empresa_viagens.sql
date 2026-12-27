-- Segunda versão: pessoal e empresa separados, várias contas e cartões, viagens. Só mexe no que começa com gastos_.
alter table public.gastos_contas
  add column titular text not null default 'pessoal' check (titular in ('pessoal','empresa')),
  add column marcas text[] not null default '{}'; -- impressões digitais (hash) que ligam um arquivo à conta

alter table public.gastos_lancamentos drop constraint gastos_lancamentos_natureza_check;
alter table public.gastos_lancamentos
  add constraint gastos_lancamentos_natureza_check check (natureza in ('gasto','receita','transferencia','repasse')), -- repasse: entre pessoal e empresa
  add column viagem_id uuid,
  add column aguarda text check (length(aguarda) between 3 and 80), -- valor provisório: sai quando chegar no extrato algo que combine com este trecho
  add column revisado boolean not null default false,  -- classificado à mão: nada automático muda
  add column ligado boolean not null default false;    -- digitado à mão e depois encontrado em um arquivo

alter table public.gastos_regras drop constraint gastos_regras_natureza_check, drop constraint gastos_regras_user_id_padrao_key;
alter table public.gastos_regras
  add constraint gastos_regras_natureza_check check (natureza in ('gasto','receita','transferencia','repasse')),
  add column titular text check (titular in ('pessoal','empresa')), -- nulo vale para as duas
  add constraint gastos_regras_user_padrao_titular_key unique nulls not distinct (user_id, padrao, titular);

create table public.gastos_viagens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  nome text not null check (length(nome) between 1 and 60),
  inicio date not null,
  fim date not null check (fim >= inicio),
  cotacoes jsonb not null default '{}', -- quanto vale em reais uma unidade de cada moeda
  nota text check (length(nota) <= 500),
  unique (user_id, id)
);
alter table public.gastos_viagens enable row level security;
alter table public.gastos_viagens force row level security;
revoke all on public.gastos_viagens from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.gastos_viagens to authenticated;
create policy dono on public.gastos_viagens for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())));
alter table public.gastos_lancamentos add constraint gastos_lancamentos_viagem_fkey
  foreign key (user_id, viagem_id) references public.gastos_viagens(user_id, id) on delete set null (viagem_id);
create index on public.gastos_lancamentos (user_id, viagem_id);

-- Gasto novo entra na viagem quando é em outra moeda durante ela, ou quando é outra parcela de algo que já está nela.
create function public.gastos_achar_viagem() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.viagem_id is null and new.natureza = 'gasto' then
    select v.id into new.viagem_id from public.gastos_viagens v join public.gastos_contas c on c.id = new.conta_id
      where v.user_id = new.user_id and c.moeda <> 'BRL' and new.data between v.inicio and v.fim limit 1;
    if new.viagem_id is null and new.descricao ~ ' - Parcela \d+/\d+$' then
      select l.viagem_id into new.viagem_id from public.gastos_lancamentos l
        where l.user_id = new.user_id and l.conta_id = new.conta_id and l.viagem_id is not null
          and starts_with(l.descricao, split_part(new.descricao, ' - Parcela ', 1) || ' - Parcela ') limit 1;
    end if;
  end if;
  return new;
end $$;
create trigger gastos_achar_viagem before insert on public.gastos_lancamentos for each row execute function public.gastos_achar_viagem();

-- O mesmo dinheiro visto em dois extratos não conta duas vezes. Nunca muda o que foi classificado à mão.
create function public.gastos_reconciliar() returns void
language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid());
begin
  -- pagamento que aparece na fatura de um cartão já importado: o gasto são as compras da fatura
  update public.gastos_lancamentos u set natureza = x.nova, categoria_id = null, nota = null
    from (select g.id, case when k.titular = cg.titular then 'transferencia' else 'repasse' end as nova
      from public.gastos_lancamentos g join public.gastos_contas cg on cg.id = g.conta_id
      cross join lateral (select ck.titular from public.gastos_lancamentos l join public.gastos_contas ck on ck.id = l.conta_id
        where l.user_id = v_user and ck.tipo = 'cartao' and ck.moeda = cg.moeda and l.natureza = 'transferencia' and l.valor = -g.valor
          and l.data between g.data - 4 and g.data + 4 limit 1) k
      where g.user_id = v_user and cg.tipo = 'conta' and g.valor < 0 and g.natureza = 'gasto' and not g.revisado
        and lower(g.descricao) ~ 'fatura|cart[aã]o|mercado ?pago|boleto|nubank|nu pagamentos') x
    where u.id = x.id;
  -- transferência entre contas do mesmo dono em que um dos bancos não informa o nome
  update public.gastos_lancamentos u set natureza = x.nova, categoria_id = null
    from (select g.id, case when k.titular = cg.titular then 'transferencia' else 'repasse' end as nova
      from public.gastos_lancamentos g join public.gastos_contas cg on cg.id = g.conta_id
      cross join lateral (select ct.titular from public.gastos_lancamentos t join public.gastos_contas ct on ct.id = t.conta_id
        where t.user_id = v_user and ct.tipo = 'conta' and ct.moeda = cg.moeda and t.conta_id <> g.conta_id and t.par_id is null
          and t.natureza in ('transferencia','repasse') and t.valor = -g.valor and t.data between g.data - 1 and g.data + 1
          and lower(t.descricao) ~ '^(pix|transf|ted|doc|tev)'
          and not exists (select 1 from public.gastos_lancamentos o where o.user_id = v_user and o.conta_id <> t.conta_id
            and o.natureza in ('transferencia','repasse') and o.valor = -t.valor and o.data between t.data - 1 and t.data + 1)
        limit 1) k
      where g.user_id = v_user and cg.tipo = 'conta' and g.natureza in ('gasto','receita') and not g.revisado and g.chave is not null
        and lower(g.descricao) ~ 'pix|transf|\mted\M|\mtev\M|\mdoc\M|cr[eé]d|envi'
        and lower(g.descricao) !~ '^(pix|transferência) (de|para) \S') x
    where u.id = x.id;
end $$;

drop function public.gastos_importar(uuid, text, text, date, date, jsonb);
-- itens: [{data, descricao, valor, natureza, categoria_id, chave, saque, nota}]
create function public.gastos_importar(
  p_conta uuid, p_referencia text, p_formato text, p_inicio date, p_fim date, p_itens jsonb, p_marcas text[] default '{}'
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_moeda text; v_titular text; v_imp uuid; v_formato text; i jsonb; v_id uuid; v_manual uuid; v_par uuid;
  v_carteira uuid; v_dono text; v_criada boolean := false; v_prov record;
  v_novos int := 0; v_rep int := 0; v_ligados int := 0;
begin
  if v_user is null then raise exception 'Entre na sua conta.'; end if;
  if jsonb_array_length(p_itens) > 5000 then raise exception 'Arquivo grande demais.'; end if;
  select moeda, titular into v_moeda, v_titular from public.gastos_contas where id = p_conta and user_id = v_user;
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
    select id, par_id into v_manual, v_par from public.gastos_lancamentos
      where user_id = v_user and conta_id = p_conta and chave is null
        and valor = (i->>'valor')::numeric
        and data between (i->>'data')::date - 3 and (i->>'data')::date + 3
      order by abs(data - (i->>'data')::date), criado_em limit 1;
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

-- Tira um arquivo que foi para a conta errada. O que foi digitado à mão volta a ser só digitado.
create function public.gastos_desfazer_importacao(p_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_conta uuid;
begin
  select conta_id into v_conta from public.gastos_importacoes where id = p_id and user_id = v_user;
  if v_conta is null then raise exception 'Importação não encontrada.'; end if;
  update public.gastos_lancamentos set chave = null, importacao_id = null, ligado = false where user_id = v_user and importacao_id = p_id and ligado;
  delete from public.gastos_lancamentos where user_id = v_user and importacao_id = p_id;
  delete from public.gastos_importacoes where id = p_id;
  if not exists (select 1 from public.gastos_importacoes where conta_id = v_conta) then
    update public.gastos_contas set marcas = '{}' where id = v_conta;
  end if;
end $$;

create or replace function public.gastos_registrar_saque(p_conta uuid, p_data date, p_valor numeric)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_moeda text; v_titular text; v_cart uuid; v_dono text; v_nat text; a uuid; b uuid;
begin
  if p_valor <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  select moeda, titular into v_moeda, v_titular from public.gastos_contas where id = p_conta and user_id = v_user and tipo <> 'dinheiro';
  if v_moeda is null then raise exception 'Escolha a conta de onde saiu o dinheiro.'; end if;
  select id, titular into v_cart, v_dono from public.gastos_contas where user_id = v_user and tipo = 'dinheiro' and moeda = v_moeda order by titular <> v_titular, criado_em limit 1;
  if v_cart is null then
    insert into public.gastos_contas (user_id, nome, tipo, moeda) values (v_user, 'Dinheiro', 'dinheiro', v_moeda) returning id, titular into v_cart, v_dono;
  end if;
  v_nat := case when v_dono = v_titular then 'transferencia' else 'repasse' end;
  insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza) values (v_user, p_conta, p_data, 'Saque', -p_valor, v_nat) returning id into a;
  insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, par_id) values (v_user, v_cart, p_data, 'Saque', p_valor, v_nat, a) returning id into b;
  update public.gastos_lancamentos set par_id = b where id = a;
end $$;

-- Muda a categoria de um lançamento e, se pedido, de todos com o mesmo começo de descrição (e dos próximos), do mesmo lado: pessoal ou empresa.
create or replace function public.gastos_classificar(p_id uuid, p_categoria uuid, p_natureza text, p_padrao text)
returns int language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); n int := 1; p text := lower(trim(coalesce(p_padrao,''))); v_titular text; v_sinal numeric;
begin
  select c.titular, sign(l.valor) into v_titular, v_sinal from public.gastos_lancamentos l join public.gastos_contas c on c.id = l.conta_id where l.id = p_id and l.user_id = v_user;
  if v_titular is null then raise exception 'Lançamento não encontrado.'; end if;
  update public.gastos_lancamentos set categoria_id = p_categoria, natureza = p_natureza, revisado = true where id = p_id and user_id = v_user;
  if length(p) >= 2 then
    insert into public.gastos_regras (user_id, padrao, titular, categoria_id, natureza) values (v_user, p, v_titular, p_categoria, p_natureza)
      on conflict (user_id, padrao, titular) do update set categoria_id = excluded.categoria_id, natureza = excluded.natureza;
    update public.gastos_lancamentos l set categoria_id = p_categoria, natureza = p_natureza, revisado = true
      from public.gastos_contas c
      where c.id = l.conta_id and c.titular = v_titular and l.user_id = v_user and l.par_id is null and starts_with(lower(l.descricao), p) and sign(l.valor) = v_sinal;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

revoke all on function public.gastos_achar_viagem(), public.gastos_reconciliar(), public.gastos_importar(uuid,text,text,date,date,jsonb,text[]), public.gastos_desfazer_importacao(uuid) from public, anon, authenticated, service_role;
grant execute on function public.gastos_reconciliar(), public.gastos_importar(uuid,text,text,date,date,jsonb,text[]), public.gastos_desfazer_importacao(uuid) to authenticated;
