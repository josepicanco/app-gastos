-- Rodar depois de schema.sql, 002, 003 e 004, num banco vazio de teste. Dados inventados. Cada linha "esperado" vem antes do resultado.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000d','d@x.com'),('00000000-0000-0000-0000-00000000000e','e@x.com');
select public.gastos_liberar('00000000-0000-0000-0000-00000000000d'); select public.gastos_liberar('00000000-0000-0000-0000-00000000000e');
set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000d"}';
insert into public.gastos_contas(nome,tipo,moeda) values ('Banco T','conta','BRL'),('Cartao T','cartao','BRL');
select id as b from public.gastos_contas where nome='Banco T' \gset
select id as c from public.gastos_contas where nome='Cartao T' \gset
select id as mer from public.gastos_categorias where nome='Mercado' \gset
select id as pet from public.gastos_categorias where nome='Pet' \gset
update public.gastos_contas set paga_por=:'b' where id=:'c';
-- extrato tirado no meio do dia 26: duas compras iguais no dia 25 e uma no dia 26
select public.gastos_importar(:'b','extrato:dez','ofx','2026-12-01','2026-12-26','[{"data":"2026-12-25","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"a"},{"data":"2026-12-25","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"b"},{"data":"2026-12-26","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"c"}]');
select public.gastos_guardar_saldos(:'b','extrato:dez','[{"data":"2026-11-30","valor":1000,"inicial":true},{"data":"2026-12-26","valor":970}]');
select public.gastos_importar(:'c','fatura:dez','pdf','2026-11-18','2026-12-18',jsonb_build_array('{"data":"2026-12-17","descricao":"Loja A","valor":"-80.00","natureza":"gasto","chave":"f1"}'::jsonb,'{"data":"2026-12-18","descricao":"Loja B - Parcela 2/3","valor":"-50.00","natureza":"gasto","chave":"f2"}'::jsonb));
select public.gastos_guardar_saldos(:'c','fatura:dez','[{"data":"2026-12-18","valor":-130}]');
\echo 'corte: esperado 2026-12-26 e 2026-12-18'
select public.gastos_ligar(:'b','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Banco T'), public.gastos_ligar(:'c','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Cartao T');
\set i1 '{"externo":"a0000000-0000-0000-0000-000000000001","data":"2026-12-25","descricao":"PADARIA","valor":"-10.00","natureza":"gasto"}'
\set i2 '{"externo":"a0000000-0000-0000-0000-000000000002","data":"2026-12-26","descricao":"PADARIA","valor":"-10.00","natureza":"gasto"}'
\set i3 '{"externo":"a0000000-0000-0000-0000-000000000003","data":"2026-12-26","descricao":"PADARIA","valor":"-10.00","natureza":"gasto"}'
\set i4 '{"externo":"a0000000-0000-0000-0000-000000000004","data":"2026-12-26","descricao":"PADARIA","valor":"-10.00","natureza":"gasto"}'
\set i5 '{"externo":"a0000000-0000-0000-0000-000000000005","data":"2026-12-27","descricao":"Pagamento de fatura","valor":"-130.00","natureza":"transferencia"}'
\set i6 '{"externo":"a0000000-0000-0000-0000-000000000006","data":"2026-12-21","descricao":"Só no banco","valor":"-7.00","natureza":"gasto"}'
\echo 'primeira leitura: novos 2 (uma padaria do dia 26 e a fatura), ligados 3 (uma das do dia 25 vem com um dia de diferença), antes 1'
select public.gastos_sincronizar(:'b','2026-12-19',jsonb_build_array(:'i1'::jsonb,:'i2'::jsonb,:'i3'::jsonb,:'i4'::jsonb,:'i5'::jsonb,:'i6'::jsonb),830,'2026-12-28');
\echo 'conferencia: esperado 0 e 0'
select string_agg(diferenca::text, ' ' order by ate) from public.gastos_conferencia() where conta_id=:'b';
\echo 'ler de novo não muda nada: novos 0, ligados 0'
select public.gastos_sincronizar(:'b','2026-12-19',jsonb_build_array(:'i1'::jsonb,:'i2'::jsonb,:'i3'::jsonb,:'i4'::jsonb,:'i5'::jsonb,:'i6'::jsonb),830,'2026-12-28');
\echo 'categoria mudada à mão e lançamento apagado continuam assim depois de outra leitura: esperado Pet e 4 lançamentos'
select public.gastos_classificar((select lancamento_id from public.gastos_banco where externo='a0000000-0000-0000-0000-000000000003'),:'pet','gasto',null);
delete from public.gastos_lancamentos where id=(select lancamento_id from public.gastos_banco where situacao='novo' and descricao='PADARIA');
select public.gastos_sincronizar(:'b','2026-12-19',jsonb_build_array(:'i1'::jsonb,:'i2'::jsonb,:'i3'::jsonb,:'i4'::jsonb,:'i5'::jsonb,:'i6'::jsonb),830,'2026-12-28');
select (select k.nome from public.gastos_lancamentos l join public.gastos_categorias k on k.id=l.categoria_id where l.conta_id=:'b' and k.nome='Pet'), (select count(*) from public.gastos_lancamentos where conta_id=:'b');
\echo 'banco religado, todos os identificadores novos: novos 0, ligados 4, e ainda 4 lançamentos'
select public.gastos_ligar(:'b','10000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000009','Banco T');
select public.gastos_sincronizar(:'b','2026-12-19',(select jsonb_agg(jsonb_set(x,'{externo}',to_jsonb(replace(x->>'externo','a0000000','b0000000')))) from jsonb_array_elements(jsonb_build_array(:'i1'::jsonb,:'i2'::jsonb,:'i3'::jsonb,:'i4'::jsonb,:'i5'::jsonb,:'i6'::jsonb)) x),830,'2026-12-28');
select count(*) from public.gastos_lancamentos where conta_id=:'b';
\echo 'extrato inteiro de dezembro depois do banco: novos 0 além da padaria apagada (1), ligados 1 (a fatura), repetidos 3'
select public.gastos_importar(:'b','extrato:dez2','ofx','2026-12-01','2026-12-31','[{"data":"2026-12-25","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"a"},{"data":"2026-12-25","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"b"},{"data":"2026-12-26","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"c"},{"data":"2026-12-26","descricao":"Padaria","valor":"-10.00","natureza":"gasto","chave":"d"},{"data":"2026-12-27","descricao":"Pagamento de fatura","valor":"-130.00","natureza":"transferencia","chave":"e"}]') - 'desfazer';
\echo 'cartão: Loja A e a parcela 2/3 ligadas; entram a compra do dia 17 que ficou para a próxima fatura, a pendente e a parcela 3/3; o pagamento entra uma vez. novos 4, ligados 2'
\set k1 '{"externo":"c0000000-0000-0000-0000-000000000001","data":"2026-12-17","descricao":"LOJA A","valor":"-80.00","natureza":"gasto"}'
\set k2 '{"externo":"c0000000-0000-0000-0000-000000000002","data":"2026-12-10","descricao":"LOJA B - Parcela 2/3","valor":"-50.00","natureza":"gasto"}'
\set k3 '{"externo":"c0000000-0000-0000-0000-000000000003","data":"2026-12-17","descricao":"LOJA C","valor":"-33.00","natureza":"gasto","aberta":true}'
\set k4 '{"externo":"c0000000-0000-0000-0000-000000000004","data":"2026-12-26","descricao":"POSTO","valor":"-200.00","natureza":"gasto","aberta":true,"pendente":true}'
\set k5 '{"externo":"c0000000-0000-0000-0000-000000000005","data":"2026-12-27","descricao":"LOJA B - Parcela 3/3","valor":"-50.00","natureza":"gasto","aberta":true}'
\set k6 '{"externo":"c0000000-0000-0000-0000-000000000006","data":"2026-12-27","descricao":"Pagamento recebido","valor":"130.00","natureza":"transferencia","aberta":true}'
select public.gastos_sincronizar(:'c','2026-12-08',jsonb_build_array(:'k1'::jsonb,:'k2'::jsonb,:'k3'::jsonb,:'k4'::jsonb,:'k5'::jsonb,:'k6'::jsonb),-999,'2026-12-28');
\echo 'devo no cartão: esperado -283 (33 + 200 + 50, a fatura de 130 já foi paga)'
select saldo from public.gastos_posicao('2026-12-28') where conta_id=:'c';
\echo 'a pendente é confirmada com outro valor: esperado -180.00'
select public.gastos_sincronizar(:'c','2026-12-08',jsonb_build_array(:'k1'::jsonb,:'k2'::jsonb,:'k3'::jsonb,jsonb_set(:'k4'::jsonb,'{valor}','"-180.00"') - 'pendente',:'k5'::jsonb,:'k6'::jsonb)) - 'x' is not null;
select valor from public.gastos_lancamentos where descricao='POSTO';
\echo 'fatura de janeiro em PDF depois do banco, com outras datas: novos 0, ligados 4; na conferência, 0'
select public.gastos_importar(:'c','fatura:jan','pdf','2026-12-18','2027-01-18','[{"data":"2026-12-17","descricao":"Loja C","valor":"-33.00","natureza":"gasto","chave":"g1"},{"data":"2026-12-28","descricao":"Posto","valor":"-180.00","natureza":"gasto","chave":"g2"},{"data":"2027-01-18","descricao":"Loja B - Parcela 3/3","valor":"-50.00","natureza":"gasto","chave":"g3"},{"data":"2026-12-27","descricao":"Pagamento em 27 DEZ","valor":"130.00","natureza":"transferencia","chave":"g4"}]') - 'desfazer';
select public.gastos_guardar_saldos(:'c','fatura:jan','[{"data":"2027-01-18","valor":-263}]');
select string_agg(diferenca::text, ' ') from public.gastos_conferencia() where conta_id=:'c';
\echo 'pendente cancelada pelo banco sai depois de 3 dias; confirmada que some, não: sairam 1, sumidos 1'
select public.gastos_sincronizar(:'c','2026-12-08','[{"externo":"c0000000-0000-0000-0000-000000000007","data":"2026-12-28","descricao":"HOTEL","valor":"-500.00","natureza":"gasto","aberta":true,"pendente":true},{"externo":"c0000000-0000-0000-0000-000000000008","data":"2026-12-28","descricao":"BAR","valor":"-60.00","natureza":"gasto","aberta":true}]') is not null;
select public.gastos_sincronizar(:'c','2026-12-20','[]') is not null;
update public.gastos_banco set sumiu_em = now() - interval '4 days' where descricao in ('HOTEL','BAR');
select public.gastos_sincronizar(:'c','2026-12-28','[]') - 'antes';
select string_agg(descricao, ' ') from public.gastos_lancamentos where descricao in ('HOTEL','BAR');
\echo 'outro login não vê nem mexe: esperado 0, 0 e erro'
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000e"}';
select (select count(*) from public.gastos_banco), (select count(*) from public.gastos_ligacoes);
select public.gastos_sincronizar(:'b','2026-12-19','[]');
set role anon;
select count(*) from public.gastos_banco;
