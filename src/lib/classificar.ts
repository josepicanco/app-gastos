import type { Categoria, Linha, Natureza, Regra, Titular } from './tipos'

/** Palpites por palavras comuns e marcas conhecidas. O que é particular de cada um fica nas regras do banco, que têm prioridade. */
const PALPITES: [string, RegExp][] = [
  ['Compras', /mercado libre|^mercado ?livre|^mercado\*|^cr[ée]dito concedido/],
  ['Empréstimos', /empr[ée]stimo/],
  ['Impostos', /receita federal|minist[ée]rio da fazenda|simples nacional|sefaz|prefeitura|\bpref mun|detran|conselho regional|\bcrea\b|\bdarf\b|tesouro/],
  ['Taxas e juros', /^(iof|juros|multa|cesta de servi[çc]os|encerramento de d[ií]vida|estorno de juros|ajuste a cr[ée]dito)\b|anuidade/],
  ['Assinaturas', /netflix|spotify|youtube|amazon ?prime|prime canais|disney|hbo|globoplay|apple\.com|google|microsoft|anthropic|openai|ifood club|vivo|\btim\b|claro|academia|smiles clube?|melimais|meli\+|pagamento de assinatura/],
  ['Educação', /hotmart|escola|faculdade|curso|udemy|alura|livraria|papelaria|kalunga/],
  ['Saúde', /farm[aá]cia|drogaria|\bdrog|cl[ií]nica|laborat|odonto|hospital|medic|radiologia|\braia ?\d/],
  ['Pet', /petz|cobasi|petlove|pet ?shop|pet center|\bvet|agropet/],
  ['Transporte', /posto|uber|\b99\b|combust|estaciona|parking|ped[áa]gio|sem parar|mecanic|\bauto\b|pneu|localiza/],
  ['Viagem', /latam|\bgol\b|azul|aerolin|decolar|booking|airbnb|hotel|pousada/],
  ['Restaurante e lanche', /ifood|\bifd\*|restaurante?|restaur?$|starbucks|sbux|costelaria|pizza|lanche|burger|hamburg|caf[eé]|panific|padaria|confeitaria|churras|parrill?a|sushi|grill|sorvet|choperia|chopp|cervejaria|gelat|mc donald|foods?\b|hot ?dog|pastelaria|lanchonete|\bbar\b|doces?\b|salgados|chocolat|coffee/],
  ['Mercado', /mercado(?!\s?(livre|pago)|\*|livre|pago)|atacad|supermerc|carrefour|hortifruti|a[çc]ougue|market|mercadinho|carne\b|verdureira|emporio|varejao|queijo/],
  ['Filhos', /brinquedo|baby|beb[eê]|kids|infantil|ri happy/],
  ['Casa', /leroy|havan|m[oó]veis|material|materiais|constru|tok ?stok|condom[ií]nio/],
  ['Lazer', /cinema|ingresso|teatro|museu|parque|esport|sympla|ticket|eventos|\bfestas?\b/],
  ['Compras', /optical|[oó]culos|chilli beans|mercado ?livre|mercado\*|amazon(?!as)|shopee|shein|aliexpress|magalu|kabum|renner|riachuelo|\bcea\b|centauro|netshoes|loja|store|adidas/],
  ['Boletos', /^boleto /],
  ['Pix e transferências', /^(pix|transfer[êe]ncia) (para|no cr[ée]dito)/],
]

export interface Classificada extends Linha { natureza: Natureza; categoria_id: string | null }

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '')
const PAGA_CARTAO = /^(d[ée]bito por d[ií]vida )?pagamento (m[ií]nimo )?(d[ea] fatura|cart[ãa]o de cr[ée]dito)/
const SEM_FATURA = 'Fatura sem detalhe'

/** Regra com * no começo vale em qualquer parte da descrição; as do lado da conta (pessoal ou empresa) vêm antes das gerais. */
export function classificar(linhas: Linha[], regras: Regra[], categorias: Categoria[], titular: Titular, temFatura: boolean): Classificada[] {
  const porNome = new Map(categorias.map(c => [c.nome, c.id]))
  const peso = (r: Regra) => (r.titular ? 1000 : 0) + (r.padrao[0] === '*' ? 0 : 500) + r.padrao.length
  const ordem = regras.filter(r => !r.titular || r.titular === titular).sort((a, b) => peso(b) - peso(a))
  return linhas.map(l => {
    const d = l.descricao.toLowerCase()
    const r = ordem.find(r => r.padrao[0] === '*' ? semAcento(d).includes(r.padrao.slice(1)) : d.startsWith(r.padrao))
    // sem a fatura do cartão, o pagamento é a única pista do gasto; quando ela for importada, ele deixa de contar
    if (!r && !temFatura && !l.natureza && l.centavos < 0 && PAGA_CARTAO.test(d))
      return { ...l, natureza: 'gasto', categoria_id: porNome.get(SEM_FATURA) ?? porNome.get('Outros') ?? null, nota: 'Deixa de contar quando a fatura deste cartão for importada.' }
    const natureza: Natureza = l.saque ? 'transferencia' : l.natureza === 'transferencia' ? 'transferencia'
      : r?.natureza ?? l.natureza ?? (
        PAGA_CARTAO.test(d) || /^(valor adicionado|convers[ãa]o para conta global|aplica[çc][ãa]o|resgate)/.test(d) ? 'transferencia'
        : l.centavos > 0 ? (/estorno|reembolso/.test(d) ? 'gasto' : 'receita') : 'gasto')
    if (natureza !== 'gasto') return { ...l, natureza, categoria_id: null }
    const alvo = d.replace(/^estorno de "|^reembolso (?!recebido)|^desconto antecipa[çc][ãa]o /, '')
    const palpite = PALPITES.find(([, re]) => re.test(alvo))?.[0] ?? 'Outros'
    return { ...l, natureza, categoria_id: r?.categoria_id ?? porNome.get(palpite) ?? porNome.get('Outros') ?? null }
  })
}

/** Começo da descrição que identifica o estabelecimento, sem a parcela. */
export const padraoDe = (descricao: string) => descricao.replace(/ - Parcela \d+\/\d+$/, '').trim().toLowerCase()
