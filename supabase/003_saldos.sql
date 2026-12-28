-- Saldos: o que o extrato (ou você) diz que havia em cada conta no fim de um dia, para conferir com os lançamentos. Só mexe no que começa com gastos_.
create table public.gastos_saldos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  conta_id uuid not null,
  data date not null, -- saldo no fim deste dia
  valor numeric(14,2) not null, -- em cartão, negativo: o total da fatura que fechou neste dia
  fonte text not null default 'manual' check (fonte in ('extrato','manual','banco')),
  importacao_id uuid references public.gastos_importacoes(id) on delete cascade, -- desfazer o arquivo leva o saldo junto
  criado_em timestamptz not null default now(),
  unique (user_id, conta_id, data),
  foreign key (user_id, conta_id) references public.gastos_contas(user_id, id) on delete cascade
);
create index on public.gastos_saldos (importacao_id);
alter table public.gastos_saldos enable row level security;
alter table public.gastos_saldos force row level security;
revoke all on public.gastos_saldos from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.gastos_saldos to authenticated;
create policy dono on public.gastos_saldos for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())));

-- De qual conta sai o pagamento deste cartão: assim a fatura em aberto diminui antes de a próxima fatura chegar.
alter table public.gastos_contas add column paga_por uuid,
  add constraint gastos_contas_paga_por_fkey foreign key (user_id, paga_por) references public.gastos_contas(user_id, id) on delete set null (paga_por);

-- Guarda os saldos lidos de um arquivo. Um extrato mais completo substitui o saldo parcial que caía no meio do período dele.
create function public.gastos_guardar_saldos(p_conta uuid, p_referencia text, p_saldos jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_imp uuid; v_ini date; v_fim date;
begin
  select id, inicio, fim into v_imp, v_ini, v_fim from public.gastos_importacoes where user_id = v_user and conta_id = p_conta and referencia = p_referencia;
  if v_imp is null then raise exception 'Importação não encontrada.'; end if;
  delete from public.gastos_saldos s using public.gastos_importacoes i
    where s.user_id = v_user and s.conta_id = p_conta and s.importacao_id = i.id and i.id <> v_imp and i.inicio >= v_ini and i.fim < v_fim and s.data >= v_ini and s.data < v_fim;
  insert into public.gastos_saldos (user_id, conta_id, data, valor, fonte, importacao_id)
    select v_user, p_conta, (x->>'data')::date, (x->>'valor')::numeric, 'extrato', v_imp from jsonb_array_elements(p_saldos) x where not coalesce((x->>'inicial')::boolean, false)
    on conflict (user_id, conta_id, data) do update set valor = excluded.valor, fonte = excluded.fonte, importacao_id = excluded.importacao_id;
  insert into public.gastos_saldos (user_id, conta_id, data, valor, fonte, importacao_id)
    select v_user, p_conta, (x->>'data')::date, (x->>'valor')::numeric, 'extrato', v_imp from jsonb_array_elements(p_saldos) x where coalesce((x->>'inicial')::boolean, false)
    on conflict (user_id, conta_id, data) do nothing;
end $$;

-- Saldo de cada conta no fim de um dia: parte do saldo informado mais próximo e soma (ou desfaz) os lançamentos entre as duas datas. Sem saldo informado, volta nulo.
create function public.gastos_posicao(p_ate date default current_date)
returns table (conta_id uuid, base_data date, base_valor numeric, fonte text, movimento numeric, saldo numeric)
language sql stable security invoker set search_path = '' as $$
  select c.id, b.data, b.valor, b.fonte, m.v, b.valor + m.v
  from public.gastos_contas c
  left join lateral (select s.data, s.valor, s.fonte, s.importacao_id from public.gastos_saldos s where s.conta_id = c.id
    order by (s.data > p_ate), case when s.data <= p_ate then p_ate - s.data else s.data - p_ate end limit 1) b on true
  left join lateral (select
      -- a fatura pode trazer uma linha com data depois do fechamento, e ela já está no total
      coalesce(sum(l.valor) filter (where l.conta_id = c.id and l.data > b.data and l.data <= p_ate and (c.tipo <> 'cartao' or l.importacao_id is distinct from b.importacao_id)), 0)
      - coalesce(sum(l.valor) filter (where l.conta_id = c.id and l.data > p_ate and l.data <= b.data), 0)
      -- pagamento que já saiu da conta e ainda não apareceu numa fatura
      - coalesce(sum(l.valor) filter (where c.tipo = 'cartao' and l.conta_id = c.paga_por and l.valor < 0 and l.data > b.data and l.data <= p_ate
          and l.natureza in ('transferencia','repasse') and lower(l.descricao) ~ 'fatura|cart[aã]o'
          and not exists (select 1 from public.gastos_lancamentos k where k.conta_id = c.id and k.valor = -l.valor and k.data > b.data and k.data between l.data - 4 and l.data + 4)), 0) as v
    from public.gastos_lancamentos l where l.conta_id in (c.id, c.paga_por)) m on b.data is not null
$$;

-- De um saldo informado até o seguinte, os lançamentos têm de explicar a diferença. Fatura é conferida pelas linhas dela, porque a parcela leva a data do fechamento.
create function public.gastos_conferencia()
returns table (conta_id uuid, de date, ate date, inicial numeric, movimento numeric, final numeric, diferenca numeric)
language sql stable security invoker set search_path = '' as $$
  with p as (select s.conta_id, s.data, s.valor, s.importacao_id, c.tipo,
      lag(s.data) over w as antes, lag(s.valor) over w as valor_antes
    from public.gastos_saldos s join public.gastos_contas c on c.id = s.conta_id window w as (partition by s.conta_id order by s.data))
  select p.conta_id, p.antes, p.data, p.valor_antes, m.v, p.valor, p.valor - p.valor_antes - m.v
  from p cross join lateral (select coalesce(sum(l.valor), 0) as v from public.gastos_lancamentos l
    where l.conta_id = p.conta_id and case when p.tipo = 'cartao' and p.importacao_id is not null then l.importacao_id = p.importacao_id else l.data > p.antes and l.data <= p.data end) m
  where p.antes is not null order by p.conta_id, p.data
$$;

revoke all on function public.gastos_guardar_saldos(uuid,text,jsonb), public.gastos_posicao(date), public.gastos_conferencia() from public, anon, authenticated, service_role;
grant execute on function public.gastos_guardar_saldos(uuid,text,jsonb), public.gastos_posicao(date), public.gastos_conferencia() to authenticated;
