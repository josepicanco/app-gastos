# Gastos

Controle de gastos em dinheiro, contas e cartões, separado em pessoal e empresa. React, TypeScript e Supabase, instalável no celular.

- `npm ci`, `npm run dev`, `npm test`, `npm run build`
- Variáveis em `.env.production`: endereço do banco e chave publicável, que não dá acesso a nenhum dado sem login.
- Banco: rode `supabase/schema.sql` e depois `supabase/002_empresa_viagens.sql`. Os testes de isolamento ficam em `supabase/testes`, para um Postgres descartável.
- Não há cadastro no app. Cada login precisa ser liberado no painel do banco.
- Cada envio para `main` publica no GitHub Pages.
- Nunca guarde extratos, faturas ou valores neste repositório. Os testes usam dados inventados.
