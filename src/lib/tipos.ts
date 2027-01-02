export type Moeda = 'BRL' | 'ARS' | 'USD' | 'UYU'
export type Natureza = 'gasto' | 'receita' | 'transferencia' | 'repasse'
export type Titular = 'pessoal' | 'empresa'
export type TipoConta = 'conta' | 'cartao' | 'dinheiro'
export interface Conta { id: string; nome: string; tipo: TipoConta; moeda: Moeda; titular: Titular; marcas: string[]; paga_por: string | null }
export interface Categoria { id: string; nome: string; ordem: number; grupo?: string | null }
export interface Limite { categoria_id: string; moeda: Moeda; valor: number }
export interface Regra { padrao: string; categoria_id: string | null; natureza: Natureza | null; titular: Titular | null }
/** cotacoes: quanto vale em reais uma unidade de cada moeda */
export interface Viagem { id: string; nome: string; inicio: string; fim: string; cotacoes: Partial<Record<Moeda, number>>; nota: string | null }
export interface Importacao { id: string; conta_id: string; referencia: string; formato: string; inicio: string; fim: string; novos: number }
export interface Lancamento {
  id: string; conta_id: string; data: string; descricao: string; valor: number
  natureza: Natureza; categoria_id: string | null; chave: string | null; par_id: string | null; nota: string | null
  viagem_id: string | null; aguarda: string | null
  importacao_id?: string | null
}
/** Saldo de uma conta num dia: parte do último saldo informado e soma os lançamentos depois dele. */
export interface Posicao { conta_id: string; base_data: string | null; base_valor: number | null; fonte: 'extrato' | 'manual' | 'banco' | null; saldo: number | null }
/** Conta do app ligada a uma conta no banco. O corte é o último dia que veio de extrato. */
export interface Ligacao { conta_id: string; item: string; externa: string; nome: string; corte: string; lida_em: string | null }
/** O que se espera que entre ou saia. Não é lançamento e não conta em total nenhum. */
export interface Previsto {
  id: string; conta_id: string; para_conta_id: string | null; descricao: string; valor: number; tipo: 'fixo' | 'estimativa'
  inicio: string; mensal: boolean; vezes: number | null; fim: string | null; pulados: string[]; padrao: string | null; situacao: 'ativo' | 'recusado'
  /** com categoria, entra no plano do ano como valor certo */
  categoria_id?: string | null
}
/** Uma parte do plano do ano, com valor por mês. Sem categoria, é entrada de dinheiro. */
export interface Plano {
  id: string; categoria_id: string | null; descricao: string; valor: number; inicio: string; meses: number
  tipo: 'certo' | 'suposicao' | 'fora'; troca_media: boolean; padrao: string | null; direto: boolean; na_meta: boolean; nota: string | null
}
/** O que aconteceu uma vez só e fica fora da comparação: uma subcategoria inteira ou um lançamento. */
export interface Pontual { categoria_id: string | null; lancamento_id: string | null; motivo: string }
/** Entre dois saldos informados, o que os lançamentos não explicam. */
export interface Conferencia { conta_id: string; de: string; ate: string; diferenca: number }
/** Linha lida de um arquivo, antes de receber categoria. Valor em centavos: negativo sai, positivo entra. */
export interface Linha { data: string; descricao: string; centavos: number; chave: string; natureza?: Natureza; saque?: boolean; nota?: string }
/** Saldo no fim de um dia, em centavos. O inicial só entra se ainda não houver saldo nesse dia. Em cartão, é negativo: o total da fatura. */
export interface SaldoLido { data: string; centavos: number; inicial?: boolean }
export interface Arquivo {
  formato: 'ofx' | 'csv' | 'pdf'; tipoConta: 'conta' | 'cartao'; moeda: Moeda
  referencia: string; inicio: string; fim: string; linhas: Linha[]
  /** diferença, em centavos, entre as linhas lidas e o total impresso no arquivo; 0 quer dizer que confere */
  diferenca?: number
  /** o que identifica a conta dentro do arquivo; só o hash disto é guardado */
  marcas: string[]
  saldos?: SaldoLido[]
  /** o mesmo arquivo pode trazer outra conta ou moeda */
  mais?: Arquivo[]
}
