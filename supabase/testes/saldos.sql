-- Rodar depois de schema.sql, 002 e 003, num banco vazio de teste. Dados inventados.
\set QUIET on
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000d','d@x.com'),('00000000-0000-0000-0000-00000000000e','e@x.com');
select public.gastos_liberar('00000000-0000-0000-0000-00000000000d'); select public.gastos_liberar('00000000-0000-0000-0000-00000000000e');
set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000d"}';
insert into public.gastos_contas(nome,tipo,moeda) values ('Banco T','conta','BRL'),('Cartao T','cartao','BRL'),('Sem extrato','conta','BRL');
select id as b from public.gastos_contas where nome='Banco T' \gset
select id as c from public.gastos_contas where nome='Cartao T' \gset
update public.gastos_contas set paga_por=:'b' where id=:'c';
select public.gastos_importar(:'b','extrato:jan','ofx','2026-01-01','2026-01-31','[{"data":"2026-01-05","descricao":"Entrou","valor":"100.00","natureza":"receita","chave":"a"},{"data":"2026-01-20","descricao":"Pagamento de fatura","valor":"-30.00","natureza":"transferencia","chave":"b"}]');
select public.gastos_guardar_saldos(:'b','extrato:jan','[{"data":"2025-12-31","valor":10,"inicial":true},{"data":"2026-01-31","valor":80}]');
select public.gastos_importar(:'b','extrato:fev','ofx','2026-02-01','2026-02-10','[{"data":"2026-02-02","descricao":"Pagamento de fatura","valor":"-50.00","natureza":"transferencia","chave":"c"}]');
select public.gastos_guardar_saldos(:'b','extrato:fev','[{"data":"2026-01-31","valor":80,"inicial":true},{"data":"2026-02-10","valor":29}]');
select public.gastos_importar(:'c','fatura:jan','pdf','2025-12-25','2026-01-25','[{"data":"2026-01-10","descricao":"Loja","valor":"-90.00","natureza":"gasto","chave":"d"},{"data":"2026-01-20","descricao":"Pagamento em 20 JAN","valor":"30.00","natureza":"transferencia","chave":"e"}]');
select public.gastos_guardar_saldos(:'c','fatura:jan','[{"data":"2025-12-25","valor":-30,"inicial":true},{"data":"2026-01-25","valor":-90}]');
\echo 'conferencia: Banco 0 e -1 (extrato diz 29, lancamentos dao 30); Cartao 0'
select co.nome, x.ate, x.diferenca from public.gastos_conferencia() x join public.gastos_contas co on co.id=x.conta_id order by 1,2;
\echo 'posicao em 15/02: Banco 29, Cartao -40 (pagou 50), Sem extrato nulo; em 31/12: 10, -30, nulo'
select co.nome, x.base_data, x.saldo from public.gastos_posicao('2026-02-15') x join public.gastos_contas co on co.id=x.conta_id where co.nome in ('Banco T','Cartao T','Sem extrato') order by 1;
select co.nome, x.base_data, x.saldo from public.gastos_posicao('2025-12-31') x join public.gastos_contas co on co.id=x.conta_id where co.nome in ('Banco T','Cartao T','Sem extrato') order by 1;
\echo 'extrato de fevereiro inteiro substitui o parcial: fica 31/12, 31/01 e 28/02'
select public.gastos_importar(:'b','extrato:fev2','ofx','2026-02-01','2026-02-28','[{"data":"2026-02-02","descricao":"Pagamento de fatura","valor":"-50.00","natureza":"transferencia","chave":"c"},{"data":"2026-02-10","descricao":"Padaria","valor":"-5.00","natureza":"gasto","chave":"f"}]');
select public.gastos_guardar_saldos(:'b','extrato:fev2','[{"data":"2026-02-28","valor":25}]');
select x.de, x.ate, x.diferenca from public.gastos_conferencia() x where x.conta_id=:'b';
\echo 'proxima fatura traz o pagamento de 50: a posicao nao desconta duas vezes (-60)'
select public.gastos_importar(:'c','fatura:fev','pdf','2026-01-25','2026-02-25','[{"data":"2026-02-02","descricao":"Pagamento em 02 FEV","valor":"50.00","natureza":"transferencia","chave":"g"},{"data":"2026-02-25","descricao":"Loja - Parcela 2/2","valor":"-20.00","natureza":"gasto","chave":"h"}]');
select public.gastos_guardar_saldos(:'c','fatura:fev','[{"data":"2026-02-25","valor":-60}]');
select x.saldo from public.gastos_posicao('2026-03-01') x where x.conta_id=:'c';
select x.ate, x.diferenca from public.gastos_conferencia() x where x.conta_id=:'c';
\echo 'desfazer leva o saldo junto: 2 saldos no cartao'
select id as i from public.gastos_importacoes where referencia='fatura:fev' \gset
select public.gastos_desfazer_importacao(:'i'); select count(*) from public.gastos_saldos where conta_id=:'c';
\echo 'E nao ve nada de D e nao grava na conta dele (2 erros)'
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000e"}';
select (select count(*) from public.gastos_saldos),(select count(*) from public.gastos_conferencia());
insert into public.gastos_saldos(conta_id,data,valor) values (:'b','2026-01-01',1);
select public.gastos_guardar_saldos(:'b','extrato:jan','[]');
reset role; set role anon;
\echo 'anon: 2 erros'
select count(*) from public.gastos_saldos; select * from public.gastos_posicao();
