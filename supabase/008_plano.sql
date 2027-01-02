-- Plano do ano: o que se espera gastar em cada mês, por subcategoria, e o que se espera receber. Aparece ao lado do ano anterior e da meta. A meta é o limite da subcategoria (gastos_limites). Só acrescenta; nada daqui é lançamento.
create table public.gastos_planos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  categoria_id uuid, -- vazio: é entrada de dinheiro
  descricao text not null check (length(btrim(descricao)) between 1 and 120),
  valor numeric(14,2) not null check (valor > 0), -- por mês
  inicio date not null check (extract(day from inicio) = 1), -- primeiro mês
  meses smallint not null default 1 check (meses between 1 and 120),
  tipo text not null check (tipo in ('certo','suposicao','fora')), -- fora: ainda não decidido, aparece à parte e não soma
  troca_media boolean not null default false, -- a subcategoria deixa de usar a média do ano anterior e vale só o que está aqui
  padrao text check (length(padrao) between 3 and 200), -- como aparece no extrato, com | entre os nomes: o que combina sai da média, para não contar duas vezes
  direto boolean not null default false, -- descontado antes de o dinheiro chegar: não aparece no extrato e conta como gasto do mês
  na_meta boolean not null default false, -- item fora do plano que entra na conta de quanto é preciso ganhar a mais
  nota text check (length(nota) <= 300),
  criado_em timestamptz not null default now(),
  check (categoria_id is not null or not (troca_media or direto or na_meta)),
  foreign key (user_id, categoria_id) references public.gastos_categorias(user_id, id) on delete cascade
);
create index on public.gastos_planos (user_id, categoria_id);
-- O que aconteceu uma vez só e não deve entrar na comparação: uma subcategoria inteira ou um lançamento.
create table public.gastos_pontuais (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  categoria_id uuid,
  lancamento_id uuid references public.gastos_lancamentos(id) on delete cascade,
  motivo text not null check (length(btrim(motivo)) between 1 and 120),
  check (num_nonnulls(categoria_id, lancamento_id) = 1),
  foreign key (user_id, categoria_id) references public.gastos_categorias(user_id, id) on delete cascade,
  unique (user_id, categoria_id), unique (user_id, lancamento_id)
);
create index on public.gastos_pontuais (lancamento_id);
alter table public.gastos_planos enable row level security;
alter table public.gastos_planos force row level security;
alter table public.gastos_pontuais enable row level security;
alter table public.gastos_pontuais force row level security;
revoke all on public.gastos_planos, public.gastos_pontuais from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.gastos_planos, public.gastos_pontuais to authenticated;
create policy dono on public.gastos_planos for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())));
create policy dono on public.gastos_pontuais for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())));
-- Um previsto com categoria (aluguel, empréstimo) entra no plano como valor certo, e quando ele é encerrado na Previsão sai daqui também.
alter table public.gastos_previstos add column if not exists categoria_id uuid;
alter table public.gastos_previstos add foreign key (user_id, categoria_id) references public.gastos_categorias(user_id, id) on delete set null (categoria_id);
