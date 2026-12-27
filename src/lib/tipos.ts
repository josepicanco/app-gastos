export type Moeda = 'BRL' | 'ARS' | 'USD' | 'UYU'
export type Natureza = 'gasto' | 'receita' | 'transferencia' | 'repasse'
export type Titular = 'pessoal' | 'empresa'
export type TipoConta = 'conta' | 'cartao' | 'dinheiro'
export interface Conta { id: string; nome: string; tipo: TipoConta; moeda: Moeda; titular: Titular; marcas: string[] }
export interface Categoria { id: string; nome: string; ordem: number }
export interface Limite { categoria_id: string; moeda: Moeda; valor: number }
export interface Regra { padrao: string; categoria_id: string | null; natureza: Natureza | null; titular: Titular | null }
/** cotacoes: quanto vale em reais uma unidade de cada moeda */
export interface Viagem { id: string; nome: string; inicio: string; fim: string; cotacoes: Partial<Record<Moeda, number>>; nota: string | null }
export interface Importacao { id: string; conta_id: string; referencia: string; formato: string; inicio: string; fim: string; novos: number }
export interface Lancamento {
  id: string; conta_id: string; data: string; descricao: string; valor: number
  natureza: Natureza; categoria_id: string | null; chave: string | null; par_id: string | null; nota: string | null
  viagem_id: string | null; aguarda: string | null
}
/** Linha lida de um arquivo, antes de receber categoria. Valor em centavos: negativo sai, positivo entra. */
export interface Linha { data: string; descricao: string; centavos: number; chave: string; natureza?: Natureza; saque?: boolean; nota?: string }
export interface Arquivo {
  formato: 'ofx' | 'csv' | 'pdf'; tipoConta: 'conta' | 'cartao'; moeda: Moeda
  referencia: string; inicio: string; fim: string; linhas: Linha[]
  /** diferença, em centavos, entre as linhas lidas e o total impresso no arquivo; 0 quer dizer que confere */
  diferenca?: number
  /** o que identifica a conta dentro do arquivo; só o hash disto é guardado */
  marcas: string[]
  /** o mesmo arquivo pode trazer outra conta ou moeda */
  mais?: Arquivo[]
}
