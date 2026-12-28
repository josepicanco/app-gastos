-- Leitura dos bancos sem chave nenhuma no app: o Claude lê pelo Pluggy (só leitura) e entrega aqui as linhas como vieram. Só mexe no que começa com gastos_.
-- Este arquivo só cria funções; nenhuma tabela muda.

-- Os mesmos palpites de src/lib/classificar.ts, para quando nenhuma regra serve. Mudou lá, muda aqui.
create function public.gastos_palpite(p text) returns text language sql immutable set search_path = '' as $$
  select case
    when p ~ 'mercado libre|^mercado ?livre|^mercado\*|^cr[ée]dito concedido' then 'Compras'
    when p ~ 'empr[ée]stimo' then 'Empréstimos'
    when p ~ 'receita federal|minist[ée]rio da fazenda|simples nacional|sefaz|prefeitura|\ypref mun|detran|conselho regional|\ycrea\y|\ydarf\y|tesouro' then 'Impostos'
    when p ~ '^(iof|juros|multa|cesta de servi[çc]os|encerramento de d[ií]vida|estorno de juros|ajuste a cr[ée]dito)\y|anuidade' then 'Taxas e juros'
    when p ~ 'netflix|spotify|youtube|amazon ?prime|prime canais|disney|hbo|globoplay|apple\.com|google|microsoft|anthropic|openai|ifood club|vivo|\ytim\y|claro|academia|smiles clube?|melimais|meli\+|pagamento de assinatura' then 'Assinaturas'
    when p ~ 'hotmart|escola|faculdade|curso|udemy|alura|livraria|papelaria|kalunga' then 'Educação'
    when p ~ 'farm[aá]cia|drogaria|\ydrog|cl[ií]nica|laborat|odonto|hospital|medic|radiologia|\yraia ?\d' then 'Saúde'
    when p ~ 'petz|cobasi|petlove|pet ?shop|pet center|\yvet|agropet' then 'Pet'
    when p ~ 'posto|uber|\y99\y|combust|estaciona|parking|ped[áa]gio|sem parar|mecanic|\yauto\y|pneu|localiza' then 'Transporte'
    when p ~ 'latam|\ygol\y|azul|aerolin|decolar|booking|airbnb|hotel|pousada' then 'Viagem'
    when p ~ 'ifood|\yifd\*|restaurante?|restaur?$|starbucks|sbux|costelaria|pizza|lanche|burger|hamburg|caf[eé]|panific|padaria|confeitaria|churras|parrill?a|sushi|grill|sorvet|choperia|chopp|cervejaria|gelat|mc donald|foods?\y|hot ?dog|pastelaria|lanchonete|\ybar\y|doces?\y|salgados|chocolat|coffee' then 'Restaurante e lanche'
    when p ~ 'mercado(?!\s?(livre|pago)|\*|livre|pago)|atacad|supermerc|carrefour|hortifruti|a[çc]ougue|market|mercadinho|carne\y|verdureira|emporio|varejao|queijo' then 'Mercado'
    when p ~ 'brinquedo|baby|beb[eê]|kids|infantil|ri happy' then 'Filhos'
    when p ~ 'leroy|havan|m[oó]veis|material|materiais|constru|tok ?stok|condom[ií]nio' then 'Casa'
    when p ~ 'cinema|ingresso|teatro|museu|parque|esport|sympla|ticket|eventos|\yfestas?\y' then 'Lazer'
    when p ~ 'optical|[oó]culos|chilli beans|mercado ?livre|mercado\*|amazon(?!as)|shopee|shein|aliexpress|magalu|kabum|renner|riachuelo|\ycea\y|centauro|netshoes|loja|store|adidas' then 'Compras'
    when p ~ '^boleto ' then 'Boletos'
    when p ~ '^(pix|transfer[êe]ncia) (para|no cr[ée]dito)' then 'Pix e transferências'
    else 'Outros' end $$;

-- Do texto do banco para o nome que os extratos usam, sem CPF, número de conta nem o que o Pluggy esconde com pontos.
create function public.gastos_nome_do_banco(p_texto text, p_cartao boolean, p_nubank boolean) returns text language plpgsql immutable set search_path = '' as $$
declare t text; n text;
begin
  t := regexp_replace(p_texto, '\d{2,3}\.\d{3}\.\d{3}([-/]\d+(-\d+)?)?|\y\d{6,}(-\d+)?\y|[•*]*•[\d.*•-]*', ' ', 'g');
  t := btrim(regexp_replace(t, '\s+', ' ', 'g'), ' :-');
  if p_cartao then return case when t = '' then 'Compra' when t ~ '[A-Z]{4}' then initcap(t) else t end; end if;
  n := btrim(regexp_replace(t, '^[^|]*\|?', ''), ' :-');
  if n ~ '[A-Z]{3}|^[^A-Z]*$' then n := initcap(n); end if;
  return case
    when t ~* '^transfer[êe]ncia enviada pelo pix' then case when n <> '' then 'Pix para ' || n when p_nubank then 'Conversão para Conta Global' else 'Pix enviado' end
    when t ~* '^transfer[êe]ncia recebida pelo pix' and n <> '' then 'Pix de ' || n
    when t ~* '^transfer[êe]ncia (enviada|recebida)' and n <> '' then case when t ~* '^\S+ enviada' then 'Transferência para ' else 'Transferência de ' end || n
    when t ~* '^pix (recebido|enviado) \S' then case when t ~* '^pix recebido' then 'Pix de ' else 'Pix para ' end || initcap(regexp_replace(t, '^\S+ \S+ ', ''))
    when t ~* '^compra no d[ée]bito' and n <> '' then n
    when t ~* '^pagamento efetuado\|' and n <> '' then 'Boleto ' || n
    when t = '' then 'Movimentação'
    when t !~ '[a-z]' then upper(left(t, 1)) || lower(substr(t, 2))
    else replace(t, '|', ' ') end;
end $$;

-- p_linhas: [[id, dia, texto, valor, 'D' saiu | 'C' entrou, 'P' pendente | 'F' firme, 'M' se for da mesma pessoa], ...], tudo o que o banco mostra de p_desde em diante.
-- O valor vem na moeda da conta. Sem p_gravar, faz a conta e desfaz. Com p_gravar, só fica gravado se nada que já existia mudar e se o saldo bater (até 50 centavos: a conta que rende sozinha varia centavos de um dia para o outro).
create function public.gastos_receber(p_conta uuid, p_desde date, p_linhas jsonb, p_saldo numeric default null, p_gravar boolean default false) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := (select auth.uid()); v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_lig record; c record; r record; x jsonb;
  v_itens jsonb := '[]'; v_nome text; v_base text; v_par text; v_n int; v_t int; v_data date; v_valor numeric; v_nat text; v_cat uuid; v_rcat uuid; v_rnat text; v_fut int := 0; v_nubank boolean;
  v_foto jsonb; v_res jsonb; v_mudou int; v_app numeric; v_dif numeric; v_ok boolean := false; v_achou boolean;
begin
  if v_user is null then raise exception 'Entre na sua conta.'; end if;
  select * into v_lig from public.gastos_ligacoes where conta_id = p_conta and user_id = v_user;
  select tipo = 'cartao' as cartao, titular, moeda, nome into c from public.gastos_contas where id = p_conta and user_id = v_user;
  if v_lig.conta_id is null then raise exception 'Esta conta não está ligada a um banco.'; end if;
  if (select count(distinct j->>0) from jsonb_array_elements(p_linhas) j) <> jsonb_array_length(p_linhas) then raise exception 'A leitura trouxe o mesmo lançamento duas vezes.'; end if;
  v_nubank := v_lig.nome ilike 'nubank%';

  for x in select j from jsonb_array_elements(p_linhas) j loop
    if x->>4 not in ('D','C') or x->>5 not in ('P','F') then raise exception 'Linha da leitura fora do formato: %', x->>0; end if;
    v_data := (x->>1)::date; v_valor := round((x->>3)::numeric, 2);
    continue when v_valor = 0 or (not c.cartao and x->>5 = 'P'); -- agendado na conta ainda não saiu do saldo
    v_valor := case when x->>4 = 'D' then -abs(v_valor) else abs(v_valor) end;
    v_nome := x->>2; v_par := null; v_n := null; v_t := null; v_achou := false; -- v_n de v_t: a parcela
    if c.cartao then
      v_par := substring(v_nome from '\s*([0-9•]{1,2}/[0-9•]{1,2})\s*$');
      v_base := public.gastos_nome_do_banco(regexp_replace(v_nome, '\s*[0-9•]{1,2}/[0-9•]{1,2}\s*$', ''), true, v_nubank);
      if v_par !~ '•' then v_n := split_part(v_par, '/', 1); v_t := split_part(v_par, '/', 2); end if; -- escondida: fica só em v_par
      -- a parcela já está no app: o cartão que não diz o número usa o da fatura
      if v_valor < 0 and v_par is null then
        select l.descricao, null::text as p into r from public.gastos_lancamentos l where l.user_id = v_user and l.conta_id = p_conta and l.valor = v_valor and abs(l.data - v_data) <= 5 and public.gastos_parcela(l.descricao) is not null
          and starts_with(regexp_replace(lower(l.descricao), '[^a-z0-9]', '', 'g'), left(regexp_replace(lower(v_base), '[^a-z0-9]', '', 'g'), 4))
          and not exists (select 1 from public.gastos_banco b where b.lancamento_id = l.id and b.externo <> (x->>0)::uuid) order by abs(l.data - v_data) limit 1;
        if found then v_base := r.descricao; v_achou := true; end if;
      end if;
      -- da segunda parcela em diante, o nome e o número vêm da parcela anterior
      if v_valor < 0 and not v_achou and coalesce(v_n, 2) > 1 then
        select l.descricao, public.gastos_parcela(l.descricao) as p into r from public.gastos_lancamentos l where l.user_id = v_user and l.conta_id = p_conta and abs(l.valor - v_valor) <= 0.10 and l.data between v_data - 75 and v_data + 3
          and split_part(public.gastos_parcela(l.descricao), '/', 1)::int < split_part(public.gastos_parcela(l.descricao), '/', 2)::int
          and starts_with(regexp_replace(lower(l.descricao), '[^a-z0-9]', '', 'g'), left(regexp_replace(lower(v_base), '[^a-z0-9]', '', 'g'), 4))
          and (v_n is null or public.gastos_parcela(l.descricao) = (v_n - 1) || '/' || v_t) order by l.data desc limit 1;
        if found and (v_par is not null or v_data - (select max(l.data) from public.gastos_lancamentos l where l.conta_id = p_conta and l.descricao = r.descricao) between 20 and 45) then
          v_base := split_part(r.descricao, ' - Parcela ', 1); v_n := split_part(r.p, '/', 1)::int + 1; v_t := split_part(r.p, '/', 2);
        end if;
      end if;
      v_nome := v_base || case when v_t > 1 then ' - Parcela ' || v_n || '/' || v_t else '' end;
      -- o Nubank data a parcela no dia em que a fatura abre; no app ela fica no dia em que a fatura dela fecha
      if v_nubank and split_part(coalesce(public.gastos_parcela(v_nome), '1/1'), '/', 1)::int > 1 then v_data := (v_data + interval '1 month')::date; end if;
      v_nat := case when v_valor > 0 and lower(v_nome) ~ '^(pagamento|pgto|d[ée]bito compuls)' then 'transferencia' else 'gasto' end;
    else
      v_nome := public.gastos_nome_do_banco(v_nome, false, v_nubank);
      v_nat := case when x->>6 = 'M' and c.titular = 'pessoal' then 'transferencia' end;
    end if;
    v_nome := left(v_nome, 300);
    if v_data > v_hoje then v_fut := v_fut + 1; continue; end if;
    continue when v_data < p_desde;

    -- a mesma ordem das regras do app: do lado da conta antes das gerais, começo do nome antes de trecho, a mais longa primeiro
    select g.categoria_id, g.natureza into v_rcat, v_rnat from public.gastos_regras g where g.user_id = v_user and (g.titular is null or g.titular = c.titular)
      and case when left(g.padrao, 1) = '*' then strpos(translate(lower(v_nome), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), substr(g.padrao, 2)) > 0 else starts_with(lower(v_nome), g.padrao) end
      order by (g.titular is not null) desc, left(g.padrao, 1) <> '*' desc, length(g.padrao) desc limit 1;
    if v_nat is distinct from 'transferencia' or not c.cartao then v_nat := coalesce(v_rnat, v_nat, case
      when lower(v_nome) ~ '^(d[ée]bito por d[ií]vida )?pagamento (m[ií]nimo )?(d[ea] fatura|cart[ãa]o de cr[ée]dito)|^(valor adicionado|convers[ãa]o para conta global|aplica[çc][ãa]o|resgate)' then 'transferencia'
      when v_valor > 0 and lower(v_nome) !~ 'estorno|reembolso' then 'receita' else 'gasto' end); end if;
    v_cat := case when v_nat = 'gasto' then coalesce(v_rcat, (select id from public.gastos_categorias where user_id = v_user and nome = public.gastos_palpite(regexp_replace(lower(v_nome), '^estorno de "|^reembolso (?!recebido)|^desconto antecipa[çc][ãa]o ', ''))), (select id from public.gastos_categorias where user_id = v_user and nome = 'Outros')) end;
    v_itens := v_itens || jsonb_build_object('externo', x->>0, 'data', v_data, 'descricao', v_nome, 'valor', v_valor::text, 'natureza', v_nat, 'categoria_id', v_cat, 'nota', null,
      'saque', not c.cartao and v_valor < 0 and lower(v_nome) ~ '^saque', 'pendente', x->>5 = 'P', 'aberta', c.cartao and x->>5 = 'P');
  end loop;

  -- tudo daqui para baixo volta atrás se for só ensaio, se algo que já existia mudar ou se o saldo não bater
  begin
    select jsonb_object_agg(l.id, md5(l::text)) into v_foto from public.gastos_lancamentos l where l.user_id = v_user and not exists (select 1 from public.gastos_banco b where b.lancamento_id = l.id and b.situacao = 'novo');
    v_res := public.gastos_sincronizar(p_conta, p_desde, v_itens, null, v_hoje);
    select count(*) into v_mudou from jsonb_each_text(coalesce(v_foto, '{}')) f left join public.gastos_lancamentos l on l.id = f.key::uuid where l.id is null or md5(l::text) <> f.value;
    select round(saldo, 2) into v_app from public.gastos_posicao(v_hoje) where conta_id = p_conta;
    v_dif := case when p_saldo is not null and not c.cartao then p_saldo - v_app end;
    v_ok := p_gravar and v_mudou = 0 and abs(coalesce(v_dif, 0)) <= 0.5;
    v_res := v_res || jsonb_build_object('conta', c.nome, 'lidas', jsonb_array_length(p_linhas), 'parcelas_por_vir', v_fut, 'mudaria_existente', v_mudou, 'saldo_app', v_app, 'saldo_banco', p_saldo, 'diferenca', v_dif, 'gravou', v_ok,
      'lista_novos', (select jsonb_agg(jsonb_build_array(l.data, l.descricao, l.valor, l.natureza, k2.nome, b.pendente) order by l.data, l.descricao) from public.gastos_banco b join public.gastos_lancamentos l on l.id = b.lancamento_id left join public.gastos_categorias k2 on k2.id = l.categoria_id
        where b.user_id = v_user and b.conta_id = p_conta and b.situacao = 'novo' and l.criado_em >= now()),
      'lista_ligados', (select jsonb_agg(jsonb_build_array(b.descricao, l.descricao, l.valor, b.data - l.data) order by l.data) from public.gastos_banco b join public.gastos_lancamentos l on l.id = b.lancamento_id
        where b.user_id = v_user and b.conta_id = p_conta and b.situacao = 'ligado' and lower(b.descricao) <> lower(l.descricao)),
      'lista_antes', (select jsonb_agg(jsonb_build_array(b.data, b.descricao, b.valor)) from public.gastos_banco b where b.user_id = v_user and b.conta_id = p_conta and b.situacao = 'antes'));
    if not v_ok then raise exception using errcode = 'GT001', message = 'desfazer'; end if;
  exception when sqlstate 'GT001' then null; -- as variáveis ficam, o banco volta ao que era
  end;
  return v_res;
end $$;

revoke all on function public.gastos_palpite(text), public.gastos_nome_do_banco(text,boolean,boolean), public.gastos_receber(uuid,date,jsonb,numeric,boolean) from public, anon, authenticated, service_role;
grant execute on function public.gastos_palpite(text), public.gastos_nome_do_banco(text,boolean,boolean), public.gastos_receber(uuid,date,jsonb,numeric,boolean) to authenticated;
