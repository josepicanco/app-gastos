-- Previstos: o que você espera que entre ou saia. Fica separado dos lançamentos, então nunca entra nos totais de gasto. Só mexe no que começa com gastos_.
create table public.gastos_previstos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gastos_acessos(user_id) on delete cascade,
  conta_id uuid not null, -- de onde sai ou onde entra; em cartão, vai para a fatura
  para_conta_id uuid, -- passagem entre contas suas: sai de conta_id e entra aqui
  descricao text not null check (length(btrim(descricao)) between 1 and 120),
  valor numeric(14,2) not null check (valor <> 0), -- negativo sai, positivo entra
  tipo text not null default 'fixo' check (tipo in ('fixo','estimativa')), -- estimativa: quanto se costuma gastar no mês, sem data certa
  inicio date not null,
  mensal boolean not null default true,
  vezes smallint check (vezes between 1 and 480), -- quantas ainda vêm, contando a de inicio
  fim date, -- encerrado: nada depois deste dia
  pulados date[] not null default '{}', -- datas tiradas uma a uma
  padrao text check (length(padrao) between 3 and 120), -- como aparece no extrato, para saber que já aconteceu
  situacao text not null default 'ativo' check (situacao in ('ativo','recusado')), -- recusado: sugestão que não deve voltar
  criado_em timestamptz not null default now(),
  check (para_conta_id is null or (valor < 0 and para_conta_id <> conta_id)),
  foreign key (user_id, conta_id) references public.gastos_contas(user_id, id) on delete cascade,
  foreign key (user_id, para_conta_id) references public.gastos_contas(user_id, id) on delete cascade
);
create index on public.gastos_previstos (user_id, conta_id);
create index on public.gastos_previstos (user_id, para_conta_id);
alter table public.gastos_previstos enable row level security;
alter table public.gastos_previstos force row level security;
revoke all on public.gastos_previstos from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.gastos_previstos to authenticated;
create policy dono on public.gastos_previstos for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.gastos_acessos a where a.user_id = (select auth.uid())));
