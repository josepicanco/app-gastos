-- Rodar depois de schema.sql e 002 a 008, num banco vazio de teste. Dados inventados. Cada linha "esperado" vem antes do resultado.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000d1','d1@x.com'),('00000000-0000-0000-0000-0000000000e1','e1@x.com');
select public.gastos_liberar('00000000-0000-0000-0000-0000000000d1'); select public.gastos_liberar('00000000-0000-0000-0000-0000000000e1');
set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000d1"}';
insert into public.gastos_contas(nome,tipo,moeda) values ('Conta P','conta','BRL');
select id as c from public.gastos_contas where nome='Conta P' \gset
select id as pet from public.gastos_categorias where nome='Pet' \gset
insert into public.gastos_lancamentos(conta_id,data,descricao,valor,natureza,categoria_id) values (:'c','2026-05-01','Compra única',-500,'gasto',:'pet');
select id as l from public.gastos_lancamentos where descricao='Compra única' \gset
insert into public.gastos_planos(categoria_id,descricao,valor,inicio,meses,tipo) values (:'pet','Banho',80,'2027-01-01',12,'certo'),(null,'Cliente',900,'2027-01-01',12,'suposicao');
insert into public.gastos_pontuais(lancamento_id,motivo) values (:'l','Uma vez só'); insert into public.gastos_pontuais(categoria_id,motivo) values (:'pet','Teste');
insert into public.gastos_previstos(conta_id,descricao,valor,inicio,categoria_id) values (:'c','Ração',-100,'2027-01-05',:'pet');
\echo 'esperado 2|2|1'
select (select count(*) from public.gastos_planos),(select count(*) from public.gastos_pontuais),(select count(*) from public.gastos_previstos where categoria_id is not null);
\echo 'esperado: 4 erros (sem alvo, dia 15, tipo, entrada com direto)'
insert into public.gastos_pontuais(motivo) values ('x');
insert into public.gastos_planos(categoria_id,descricao,valor,inicio,tipo) values (:'pet','x',1,'2027-01-15','certo');
insert into public.gastos_planos(categoria_id,descricao,valor,inicio,tipo) values (:'pet','x',1,'2027-01-01','outro');
insert into public.gastos_planos(descricao,valor,inicio,tipo,direto) values ('x',1,'2027-01-01','certo',true);
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000e1"}';
\echo 'esperado 0|0 e 2 erros: outro login não vê nem usa categoria alheia'
select (select count(*) from public.gastos_planos),(select count(*) from public.gastos_pontuais);
insert into public.gastos_planos(categoria_id,descricao,valor,inicio,tipo) values (:'pet','x',1,'2027-01-01','certo');
insert into public.gastos_planos(user_id,descricao,valor,inicio,tipo) values ('00000000-0000-0000-0000-0000000000d1','x',1,'2027-01-01','certo');
reset role; set role anon;
\echo 'esperado: 2 erros para anônimo'
select count(*) from public.gastos_planos; select count(*) from public.gastos_pontuais;
reset role; set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-0000000000d1"}';
delete from public.gastos_lancamentos where id=:'l'; delete from public.gastos_categorias where id=:'pet';
\echo 'esperado 1|0|1|0: apagar o lançamento e a categoria limpa o que dependia deles, e o previsto fica'
select (select count(*) from public.gastos_planos),(select count(*) from public.gastos_pontuais),(select count(*) from public.gastos_previstos),(select count(*) from public.gastos_previstos where categoria_id is not null);
reset role;
