-- Controle de gastos: esquema completo. Sem nenhum dado pessoal neste arquivo.
-- Convive com outro sistema no mesmo projeto: tudo aqui começa com gastos_ e nada de fora é alterado
-- (nenhum gatilho, chave estrangeira ou permissão em auth.users ou nas outras tabelas).

-- Quem pode usar o app. Ter login no projeto não basta; só o administrador do banco inclui alguém.
create table public.gastos_acessos (
  user_id uuid primary key,
  criado_em timestamptz not null default now()
);
alter table public.gastos_acessos enable row level security;
alter table public.gastos_acessos force row level security;
revoke all on public.gastos_acessos from public, anon, authenticated, service_role;
grant select on public.gastos_acessos to authenticated;
create policy proprio on public.gastos_acessos for select to authenticated using (user_id = (select auth.uid()));

create table public.gastos_contas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  nome text not null check (length(nome) between 1 and 60),
  tipo text not null check (tipo in ('conta','cartao','dinheiro')),
  moeda text not null check (moeda in ('BRL','ARS','USD','UYU')),
  criado_em timestamptz not null default now(),
  unique (user_id, nome, moeda),
  unique (user_id, id)
);

create table public.gastos_categorias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  nome text not null check (length(nome) between 1 and 40),
  ordem int not null default 100,
  unique (user_id, nome),
  unique (user_id, id)
);

create table public.gastos_limites (
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  categoria_id uuid not null,
  moeda text not null check (moeda in ('BRL','ARS','USD','UYU')),
  valor numeric(14,2) not null check (valor > 0),
  primary key (categoria_id, moeda),
  foreign key (user_id, categoria_id) references public.gastos_categorias(user_id, id) on delete cascade
);
create index on public.gastos_limites (user_id);

-- Regras aprendidas: trecho da descrição define categoria e/ou natureza.
create table public.gastos_regras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  padrao text not null check (length(padrao) between 2 and 120),
  categoria_id uuid,
  natureza text check (natureza in ('gasto','receita','transferencia')),
  unique (user_id, padrao),
  foreign key (user_id, categoria_id) references public.gastos_categorias(user_id, id) on delete cascade
);

create table public.gastos_importacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  conta_id uuid not null,
  referencia text not null,
  formato text not null,
  inicio date not null,
  fim date not null check (fim >= inicio),
  novos int not null default 0,
  repetidos int not null default 0,
  criado_em timestamptz not null default now(),
  unique (user_id, conta_id, referencia),
  unique (user_id, id),
  foreign key (user_id, conta_id) references public.gastos_contas(user_id, id) on delete cascade
);

create table public.gastos_lancamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  conta_id uuid not null,
  data date not null,
  descricao text not null check (length(descricao) between 1 and 300),
  valor numeric(14,2) not null check (valor <> 0), -- negativo sai, positivo entra
  natureza text not null check (natureza in ('gasto','receita','transferencia')),
  categoria_id uuid,
  chave text,            -- identificador vindo do arquivo; nulo no lançamento manual
  importacao_id uuid,
  par_id uuid,           -- outro lado de um saque
  nota text check (length(nota) <= 300),
  criado_em timestamptz not null default now(),
  unique (user_id, conta_id, chave),
  foreign key (user_id, conta_id) references public.gastos_contas(user_id, id) on delete cascade,
  foreign key (user_id, categoria_id) references public.gastos_categorias(user_id, id) on delete set null (categoria_id),
  foreign key (user_id, importacao_id) references public.gastos_importacoes(user_id, id) on delete set null (importacao_id)
);
create index on public.gastos_lancamentos (user_id, data);
create index on public.gastos_lancamentos (par_id) where par_id is not null;
create index on public.gastos_lancamentos (user_id, categoria_id);
create index on public.gastos_lancamentos (user_id, importacao_id);
create index on public.gastos_regras (user_id, categoria_id);

-- Acesso: só o dono da linha, só com login e só se estiver em gastos_acessos.
do $$
declare t text;
begin
  foreach t in array array['gastos_contas','gastos_categorias','gastos_limites','gastos_regras','gastos_importacoes','gastos_lancamentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy dono on public.%I for all to authenticated
      using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
      with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))$p$, t);
  end loop;
end $$;

-- Importa um arquivo inteiro de uma vez (tudo ou nada), sem duplicar.
-- itens: [{data, descricao, valor, natureza, categoria_id, chave, saque, nota}]
create or replace function public.gastos_importar(
  p_conta uuid, p_referencia text, p_formato text, p_inicio date, p_fim date, p_itens jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_moeda text; v_imp uuid; v_formato text; i jsonb; v_id uuid; v_manual uuid; v_par uuid;
  v_carteira uuid; v_novos int := 0; v_rep int := 0; v_ligados int := 0;
begin
  if v_user is null then raise exception 'Entre na sua conta.'; end if;
  if jsonb_array_length(p_itens) > 5000 then raise exception 'Arquivo grande demais.'; end if;
  select moeda into v_moeda from public.gastos_contas where id = p_conta and user_id = v_user;
  if v_moeda is null then raise exception 'Conta não encontrada.'; end if;

  select id, formato into v_imp, v_formato from public.gastos_importacoes
    where user_id = v_user and conta_id = p_conta and referencia = p_referencia for update;
  if v_imp is not null and p_referencia like 'fatura:%' and v_formato <> p_formato then
    raise exception 'Esta fatura já foi importada em %.', upper(v_formato);
  end if;
  if v_imp is null then
    insert into public.gastos_importacoes (user_id, conta_id, referencia, formato, inicio, fim)
      values (v_user, p_conta, p_referencia, p_formato, p_inicio, p_fim) returning id into v_imp;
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
      update public.gastos_lancamentos set chave = i->>'chave', importacao_id = v_imp, data = (i->>'data')::date where id = v_manual;
      v_ligados := v_ligados + 1; continue;
    end if;
    insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, categoria_id, chave, importacao_id, nota)
      values (v_user, p_conta, (i->>'data')::date, left(i->>'descricao', 300), (i->>'valor')::numeric, i->>'natureza',
              nullif(i->>'categoria_id','')::uuid, i->>'chave', v_imp, i->>'nota')
      returning id into v_id;
    v_novos := v_novos + 1;
    -- saque: o dinheiro entra na carteira da mesma moeda
    if coalesce((i->>'saque')::boolean, false) then
      select id into v_carteira from public.gastos_contas where user_id = v_user and tipo = 'dinheiro' and moeda = v_moeda order by criado_em limit 1;
      if v_carteira is null then
        insert into public.gastos_contas (user_id, nome, tipo, moeda) values (v_user, 'Dinheiro', 'dinheiro', v_moeda) returning id into v_carteira;
      end if;
      insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, chave, importacao_id, par_id)
        values (v_user, v_carteira, (i->>'data')::date, 'Saque', -(i->>'valor')::numeric, 'transferencia', 'saque:' || (i->>'chave'), v_imp, v_id);
      update public.gastos_lancamentos p set par_id = l.id from public.gastos_lancamentos l where p.id = v_id and l.par_id = v_id;
    end if;
  end loop;

  update public.gastos_importacoes set novos = novos + v_novos, repetidos = v_rep,
    inicio = least(inicio, p_inicio), fim = greatest(fim, p_fim) where id = v_imp;
  return jsonb_build_object('novos', v_novos, 'repetidos', v_rep, 'ligados', v_ligados);
end $$;

-- Saque anotado à mão: sai da conta e entra na carteira, sem contar como gasto.
create or replace function public.gastos_registrar_saque(p_conta uuid, p_data date, p_valor numeric)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_moeda text; v_cart uuid; a uuid; b uuid;
begin
  if p_valor <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  select moeda into v_moeda from public.gastos_contas where id = p_conta and user_id = v_user and tipo <> 'dinheiro';
  if v_moeda is null then raise exception 'Escolha a conta de onde saiu o dinheiro.'; end if;
  select id into v_cart from public.gastos_contas where user_id = v_user and tipo = 'dinheiro' and moeda = v_moeda order by criado_em limit 1;
  if v_cart is null then
    insert into public.gastos_contas (user_id, nome, tipo, moeda) values (v_user, 'Dinheiro', 'dinheiro', v_moeda) returning id into v_cart;
  end if;
  insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza) values (v_user, p_conta, p_data, 'Saque', -p_valor, 'transferencia') returning id into a;
  insert into public.gastos_lancamentos (user_id, conta_id, data, descricao, valor, natureza, par_id) values (v_user, v_cart, p_data, 'Saque', p_valor, 'transferencia', a) returning id into b;
  update public.gastos_lancamentos set par_id = b where id = a;
end $$;

-- Muda a categoria de um lançamento e, se pedido, de todos com o mesmo começo de descrição (e dos próximos).
create or replace function public.gastos_classificar(p_id uuid, p_categoria uuid, p_natureza text, p_padrao text)
returns int language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); n int := 1; p text := lower(trim(coalesce(p_padrao,'')));
begin
  update public.gastos_lancamentos set categoria_id = p_categoria, natureza = p_natureza where id = p_id and user_id = v_user;
  if length(p) >= 2 then
    insert into public.gastos_regras (user_id, padrao, categoria_id, natureza) values (v_user, p, p_categoria, p_natureza)
      on conflict (user_id, padrao) do update set categoria_id = excluded.categoria_id, natureza = excluded.natureza;
    update public.gastos_lancamentos l set categoria_id = p_categoria, natureza = p_natureza
      where l.user_id = v_user and l.par_id is null and starts_with(lower(l.descricao), p)
        and sign(l.valor) = (select sign(x.valor) from public.gastos_lancamentos x where x.id = p_id);
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

revoke all on function public.gastos_importar(uuid,text,text,date,date,jsonb), public.gastos_registrar_saque(uuid,date,numeric), public.gastos_classificar(uuid,uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.gastos_importar(uuid,text,text,date,date,jsonb), public.gastos_registrar_saque(uuid,date,numeric), public.gastos_classificar(uuid,uuid,text,text) to authenticated;

-- Libera o app para um login que já existe e cria as categorias e contas iniciais. Só pelo painel do banco.
create or replace function public.gastos_liberar(p_user uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.gastos_acessos (user_id) values (p_user) on conflict do nothing;
  if not found then return; end if;
  insert into public.gastos_categorias (user_id, nome, ordem)
    select p_user, c, o from unnest(array['Mercado','Restaurante e lanche','Transporte','Casa','Saúde','Filhos','Pet','Compras','Assinaturas','Educação','Lazer','Viagem','Pix e transferências','Boletos','Taxas e juros','Outros']) with ordinality x(c,o);
  insert into public.gastos_contas (user_id, nome, tipo, moeda) values
    (p_user, 'Dinheiro', 'dinheiro', 'BRL'), (p_user, 'Dinheiro', 'dinheiro', 'ARS'),
    (p_user, 'Nubank conta', 'conta', 'BRL'), (p_user, 'Nubank cartão', 'cartao', 'BRL'),
    (p_user, 'Conta Global', 'conta', 'ARS');
end $$;
revoke all on function public.gastos_liberar(uuid) from public, anon, authenticated, service_role;
