\pset pager off
-- Roda depois de isolamento.sql. Todos os dados são inventados.
set role authenticated; set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000b"}';
insert into gastos_contas(nome,tipo,moeda,titular) values ('PJ','conta','BRL','empresa'),('Cartão PJ','cartao','BRL','empresa'),('Caixa','conta','BRL','pessoal');
select id as pf from gastos_contas where nome='Nubank conta' \gset
select id as pj from gastos_contas where nome='PJ' \gset
select id as cpj from gastos_contas where nome='Cartão PJ' \gset
select id as cx from gastos_contas where nome='Caixa' \gset
select id as glob from gastos_contas where nome='Conta Global' \gset
insert into gastos_viagens(nome,inicio,fim) values ('Teste','2026-12-20','2026-12-30');
select id as via from gastos_viagens \gset
select gastos_importar(:'pj','e1','ofx','2026-01-01','2026-01-31','[{"data":"2026-01-05","descricao":"Pix para Fulano Dono","valor":"-500.00","natureza":"repasse","chave":"a"},{"data":"2026-01-10","descricao":"Pagamento de fatura","valor":"-300.00","natureza":"gasto","chave":"b","nota":"x"},{"data":"2026-01-11","descricao":"Pagamento de fatura","valor":"-90.00","natureza":"gasto","chave":"c"}]',array['m1'])->>'novos';
select gastos_importar(:'cx','e2','ofx','2026-01-01','2026-01-31','[{"data":"2026-01-06","descricao":"CRED PIX","valor":"500.00","natureza":"receita","chave":"a"},{"data":"2026-01-06","descricao":"CRED PIX","valor":"77.00","natureza":"receita","chave":"z"}]')->>'novos';
select 'Caixa sem nome vira repasse; outro Pix segue entrada', string_agg(natureza,',' order by valor desc) from gastos_lancamentos where conta_id=:'cx';
select gastos_importar(:'cpj','fatura:1','pdf','2026-01-01','2026-01-31','[{"data":"2026-01-10","descricao":"Pagamento recebido","valor":"300.00","natureza":"transferencia","chave":"p"},{"data":"2026-01-08","descricao":"Loja","valor":"-40.00","natureza":"gasto","chave":"q"}]')->>'novos';
select 'pagamento coberto pela fatura deixa de contar; o outro nao', string_agg(natureza||coalesce(nota,''),',' order by valor) from gastos_lancamentos where conta_id=:'pj' and descricao='Pagamento de fatura';
insert into gastos_lancamentos(conta_id,data,descricao,valor,natureza,viagem_id,aguarda) values (:'glob','2026-12-19','Ceia',-1000,'gasto',:'via','bar azul');
select gastos_importar(:'cx','e3','ofx','2026-12-01','2026-12-31','[{"data":"2026-12-22","descricao":"BAR AZUL SRL","valor":"-55.00","natureza":"gasto","chave":"g"},{"data":"2026-12-22","descricao":"AZULEJOS","valor":"-20.00","natureza":"gasto","chave":"h"},{"data":"2026-12-22","descricao":"Voo - Parcela 1/2","valor":"-9.00","natureza":"gasto","chave":"i"}]')->>'novos';
select 'provisorio saiu e so a ceia ficou na viagem', string_agg(descricao||valor,',') from gastos_lancamentos where viagem_id is not null; select 'provisorios', count(*) from gastos_lancamentos where aguarda is not null;
update gastos_lancamentos set viagem_id=:'via' where descricao='Voo - Parcela 1/2';
insert into gastos_lancamentos(conta_id,data,descricao,valor,natureza) values (:'cx','2027-01-22','Voo - Parcela 2/2',-9,'gasto'),(:'glob','2026-12-21','Cafe',-9,'gasto'),(:'glob','2026-12-31','Cafe',-9,'gasto');
select 'viagem: parcela e gasto na moeda de la', string_agg(descricao||data,',' order by data) from gastos_lancamentos where viagem_id is not null;
insert into gastos_lancamentos(conta_id,data,descricao,valor,natureza) values (:'pf','2026-02-02','a mao',-12,'gasto');
select gastos_importar(:'pf','errado','ofx','2026-02-01','2026-02-28','[{"data":"2026-02-02","descricao":"X","valor":"-12.00","natureza":"gasto","chave":"k"},{"data":"2026-02-03","descricao":"SAQUE","valor":"-50.00","natureza":"transferencia","chave":"s","saque":true}]')->>'desfazer' as imp \gset
select gastos_desfazer_importacao(:'imp'); select 'desfazer deixa so o digitado', string_agg(descricao||coalesce(chave,''),',') from gastos_lancamentos where data between '2026-02-01' and '2026-02-28';
select gastos_registrar_saque(:'pj','2026-03-01',10); select 'saque da empresa para a carteira pessoal', string_agg(natureza,',') from gastos_lancamentos where data='2026-03-01';
\echo 'C sem acesso: 2 erros esperados e 0'
set request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000000c"}';
insert into gastos_viagens(nome,inicio,fim) values ('x','2026-01-01','2026-01-02'); select gastos_desfazer_importacao(:'imp'); select count(*) from gastos_viagens;
reset role; set role anon;
\echo 'anon: 2 erros esperados'
select count(*) from gastos_viagens; select gastos_reconciliar();
