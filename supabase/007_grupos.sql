-- Grupo de cada categoria. Na tela, o grupo é a categoria e a categoria do banco é a subcategoria. Vazio: aparece sozinha. Só mexe no que começa com gastos_.
alter table public.gastos_categorias add column if not exists grupo text check (length(btrim(grupo)) between 1 and 40);
