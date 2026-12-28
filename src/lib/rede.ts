/** Erro já escrito para quem usa o app. */
export class ErroApp extends Error {}

const ESPERAS = [1000, 2000, 3000]
/** Logo depois do login, um servidor com o relógio atrasado pode recusar o acesso recém-criado. A recusa vem antes de
 *  qualquer consulta ou gravação rodar, então dá para repetir o mesmo pedido sem risco de gravar duas vezes. */
export const comEspera = (buscar: typeof fetch, esperar = (ms: number) => new Promise<void>(r => setTimeout(r, ms))): typeof fetch =>
  async (url, opcoes) => {
    for (let i = 0; ; i++) {
      const r = await buscar(url, opcoes)
      if (r.status !== 401 || i >= ESPERAS.length || !/issued at future/i.test(await r.clone().text().catch(() => ''))) return r
      await esperar(ESPERAS[i])
    }
  }

/** Mensagem em português para o erro que vier do servidor. */
export function traduzir({ message, code }: { message: string; code?: string }): string {
  if (code === 'P0001') return message // aviso escrito nas funções do próprio app
  if (code === '23505') return 'Já existe com esse nome.'
  if (/fetch|network|load failed|connection|timed? ?out/i.test(message)) return 'Sem conexão. Tente de novo.'
  if (/issued at future/i.test(message)) return 'O servidor ainda não reconheceu a sua entrada. Tente de novo em alguns segundos.'
  if (/jwt/i.test(message)) return 'Sua entrada expirou. Saia e entre de novo.'
  return `Algo deu errado. Tente de novo.${code ? ` (código ${code})` : ''}`
}
