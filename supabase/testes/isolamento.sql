\set ON_ERROR_STOP 0
\set QUIET on
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.com'),('00000000-0000-0000-0000-00000000000b','b@x.com'),('00000000-0000-0000-0000-00000000000c','c@x.com');
select 'nada em auth.users', count(*) from pg_trigger where tgrelid='auth.users'::regclass;
select public.gastos_liberar('00000000-0000-0000-0000-00000000000a'); select public.gastos_liberar('00000000-0000-0000-0000-00000000000b'); select public.gastos_liberar('00000000-0000-0000-0000-00000000000a');
select 'privilegios indevidos', count(*) from information_schema.role_table_grants where table_name like 'gastos%' and (grantee in ('anon','PUBLIC','service_role') or (grantee='authenticated' and privilege_type not in ('SELECT','INSERT','UPDATE','DELETE')));
set role anon;
\echo 'ANON: 3 erros esperados'
select count(*) from public.gastos_contas; select public.gastos_registrar_saque(gen_random_uuid(), current_date, 1); select public.gastos_liberar(gen_random_uuid());
reset role; set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000a"}';
select 'A: contas e categorias', (select count(*) from public.gastos_contas), (select count(*) from public.gastos_categorias);
select id as conta from public.gastos_contas where nome='Nubank conta' \gset
select id as cat from public.gastos_categorias where nome='Mercado' \gset
insert into public.gastos_lancamentos(conta_id,data,descricao,valor,natureza,categoria_id) values (:'conta','2026-09-10','padaria',-12.50,'gasto',:'cat');
select public.gastos_registrar_saque(:'conta','2026-09-11',200);
\set itens '[{"data":"2026-09-11","descricao":"Padaria X","valor":"-12.50","natureza":"gasto","chave":"k1"},{"data":"2026-09-12","descricao":"Saque","valor":"-200.00","natureza":"transferencia","chave":"k2","saque":true},{"data":"2026-09-13","descricao":"Saque","valor":"-50.00","natureza":"transferencia","chave":"k3","saque":true},{"data":"2026-09-13","descricao":"Cafe","valor":"-5.00","natureza":"gasto","chave":"k4"},{"data":"2026-09-13","descricao":"Cafe","valor":"-5.00","natureza":"gasto","chave":"k5"}]'
\echo 'importa 2x: 3 novos + 2 ligados, depois 5 repetidos'
select public.gastos_importar(:'conta','extrato:x','ofx','2026-09-01','2026-09-30',:'itens');
select public.gastos_importar(:'conta','extrato:x','csv','2026-09-01','2026-09-30',:'itens');
select id as cafe from public.gastos_lancamentos where chave='k4' \gset
select 'classificar', public.gastos_classificar(:'cafe',:'cat','gasto','cafe');
\echo 'A tenta se incluir ou incluir outro (2 erros esperados)'
insert into public.gastos_acessos(user_id) values ('00000000-0000-0000-0000-00000000000c'); select public.gastos_liberar('00000000-0000-0000-0000-00000000000c');
\echo 'B, com acesso: ve 0 de A; 4 erros esperados'
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000b"}';
select 'B ve de A', count(*) from public.gastos_lancamentos; select 'B ve acessos', count(*) from public.gastos_acessos;
update public.gastos_lancamentos set valor=1; delete from public.gastos_lancamentos; select 'B classifica', public.gastos_classificar(:'cafe',null,'receita','cafe');
insert into public.gastos_lancamentos(conta_id,data,descricao,valor,natureza) values (:'conta','2026-01-01','x',-1,'gasto');
insert into public.gastos_lancamentos(user_id,conta_id,data,descricao,valor,natureza) values ('00000000-0000-0000-0000-00000000000a',:'conta','2026-01-01','x',-1,'gasto');
select public.gastos_importar(:'conta','e','ofx','2026-01-01','2026-01-31','[]'); select public.gastos_registrar_saque(:'conta','2026-01-01',5);
\echo 'C, usuario do outro sistema sem acesso: tudo 0; 3 erros esperados'
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000c"}';
select 'C ve', (select count(*) from public.gastos_lancamentos), (select count(*) from public.gastos_contas), (select count(*) from public.gastos_categorias), (select count(*) from public.gastos_importacoes), (select count(*) from public.gastos_regras), (select count(*) from public.gastos_limites), (select count(*) from public.gastos_acessos);
insert into public.gastos_contas(nome,tipo,moeda) values ('x','conta','BRL'); insert into public.gastos_categorias(nome) values ('x'); insert into public.gastos_acessos(user_id) values ('00000000-0000-0000-0000-00000000000c');
reset role; select 'A continua com 7 e -22.50', count(*), sum(valor) from public.gastos_lancamentos;
select 'tabelas sem RLS', count(*) from pg_class where relname like 'gastos%' and relkind='r' and not relrowsecurity;
