-- Rodar depois de schema.sql e 002 a 006, num banco vazio de teste. Dados inventados. Cada linha "esperado" vem antes do resultado.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000d','d@x.com'),('00000000-0000-0000-0000-00000000000e','e@x.com');
select public.gastos_liberar('00000000-0000-0000-0000-00000000000d'); select public.gastos_liberar('00000000-0000-0000-0000-00000000000e');
set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000d"}';
insert into public.gastos_contas(nome,tipo,moeda) values ('Conta T','conta','BRL'),('Cartao N','cartao','BRL'),('Cartao M','cartao','BRL');
select id as b from public.gastos_contas where nome='Conta T' \gset
select id as n from public.gastos_contas where nome='Cartao N' \gset
select id as m from public.gastos_contas where nome='Cartao M' \gset
select id as pet from public.gastos_categorias where nome='Pet' \gset
insert into public.gastos_regras(padrao,categoria_id,natureza) values ('*fulana jose',null,'transferencia'),('loja azul',:'pet',null);
update public.gastos_contas set paga_por=:'b' where id=:'n';
select (now() at time zone 'America/Sao_Paulo')::date as h \gset
select :'h'::date - 2 as corte, :'h'::date - 1 as ontem, :'h'::date - 10 as fecha, :'h'::date - 20 as desde \gset
select public.gastos_importar(:'b','extrato:1','ofx',:'desde',:'corte',jsonb_build_array(jsonb_build_object('data',:'corte','descricao','Conversão para Conta Global','valor','-50.00','natureza','transferencia','chave','a')));
select public.gastos_guardar_saldos(:'b','extrato:1',jsonb_build_array(jsonb_build_object('data',:'corte','valor',100)));
select public.gastos_importar(:'n','fatura:1','csv',:'desde',:'fecha',jsonb_build_array(
  jsonb_build_object('data',:'fecha','descricao','Loja B*123456789 - Parcela 2/6','valor','-30.00','natureza','gasto','chave','f1'),
  jsonb_build_object('data',:'fecha','descricao','Loja C - Parcela 3/3','valor','-20.00','natureza','gasto','chave','f2')));
select public.gastos_importar(:'m','fatura:1','pdf',:'desde',:'fecha',jsonb_build_array(
  jsonb_build_object('data',:'fecha','descricao','Loja D - Parcela 6/10','valor','-70.00','natureza','gasto','chave','g1')));
select public.gastos_ligar(:'b','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Nubank, conta') = :'corte', public.gastos_ligar(:'n','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Nubank, cartão') = :'fecha', public.gastos_ligar(:'m','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','Outro Banco, cartão') = :'fecha';

select jsonb_build_array(
  jsonb_build_array('a0000000-0000-0000-0000-000000000001',:'corte','Transferência enviada pelo Pix',-50,'D','F'),
  jsonb_build_array('a0000000-0000-0000-0000-000000000002',:'ontem','Transferência Recebida|FULANA JOSÉ',500,'C','F'),
  jsonb_build_array('a0000000-0000-0000-0000-000000000003',:'ontem','Compra no débito|PADARIA EXEMPLO 12',-12.5,'D','F'),
  jsonb_build_array('a0000000-0000-0000-0000-000000000004',:'ontem','Pagamento agendado',-99,'D','P'),
  jsonb_build_array('a0000000-0000-0000-0000-000000000005',:'ontem','Pagamento de fatura',-50,'D','F')) as conta \gset
\echo 'ensaio: esperado 3 novos, 1 ligado, 0 mudaria, diferença 0, não gravou; e nada no banco'
select r->'novos', r->'ligados', r->'mudaria_existente', r->'diferenca', r->'gravou', r->'lista_novos' from public.gastos_receber(:'b',:'desde',:'conta',537.5) r;
select count(*) from public.gastos_banco; select count(*) from public.gastos_lancamentos where conta_id=:'b';
\echo 'saldo diferente não grava: esperado -1.00 false 0'
select r->'diferenca', r->'gravou' from public.gastos_receber(:'b',:'desde',:'conta',536.5,true) r; select count(*) from public.gastos_banco;
\echo 'gravar, e repetir não muda nada: esperado 3 true, depois 0 true'
select r->'novos', r->'gravou' from public.gastos_receber(:'b',:'desde',:'conta',537.5,true) r;
select r->'novos', r->'gravou' from public.gastos_receber(:'b',:'desde',:'conta',537.5,true) r;
\echo 'cartão com parcela: a 2/6 (com o número da fatura) e a 3/3 já existem; a 3/6 escondida fica para o mês que vem; esperado 2 novos (Pet e Compras/Outros), 0 ligados, 1 por vir, false'
select jsonb_build_array(
  jsonb_build_array('c0000000-0000-0000-0000-000000000001',:'fecha','Loja B*••••••••• •/•',30.02,'D','P'),
  jsonb_build_array('c0000000-0000-0000-0000-000000000002',:'ontem','LOJA AZUL',10,'D','P'),
  jsonb_build_array('c0000000-0000-0000-0000-000000000003',:'ontem','Pagamento recebido',-50,'C','P')) as cn \gset
select r->'novos', r->'ligados', r->'parcelas_por_vir', r->'mudaria_existente', r->'lista_novos' from public.gastos_receber(:'n',:'fecha',:'cn') r;
\echo 'a parcela do ciclo passado, que o Nubank data um mês antes, casa com a da fatura: esperado 0 novos e 2 ligados'
select r->'novos', r->'ligados' from public.gastos_receber(:'n',:'desde',jsonb_build_array(
  jsonb_build_array('c0000000-0000-0000-0000-000000000011',(:'fecha'::date - interval '1 month')::date,'Loja B*••••••••• 2/6',30,'D','F'),
  jsonb_build_array('c0000000-0000-0000-0000-000000000012',(:'fecha'::date - interval '1 month')::date,'Loja C 3/3',20,'D','F'))) r;
\echo 'cartão que não diz a parcela: esperado 1 novo, 1 ligado, e nada diferente'
select r->'novos', r->'ligados', r->'lista_ligados' from public.gastos_receber(:'m',:'desde',jsonb_build_array(
  jsonb_build_array('d0000000-0000-0000-0000-000000000001',:'fecha','LOJA D',70,'D','F'),
  jsonb_build_array('d0000000-0000-0000-0000-000000000002',:'ontem','Débito compulsório',-24,'C','P'))) r;
\echo 'a mesma linha duas vezes é erro'
select public.gastos_receber(:'b',:'desde',jsonb_build_array(:'conta'::jsonb->0,:'conta'::jsonb->0));
\echo 'outro login: esperado erro'
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000e"}';
select public.gastos_receber(:'b',:'desde','[]');
set role anon;
select public.gastos_receber(:'b',:'desde','[]');
