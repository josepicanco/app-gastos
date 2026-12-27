import type { TextItem } from 'pdfjs-dist/types/src/display/api'

/**
 * Algumas faturas saem com a letra ligada "fi" fora da tabela de letras da fonte, e tudo o que vem depois dela troca pela letra seguinte:
 * "Valor em R$" vira "Valor em $M". As letras entram na tabela na ordem em que aparecem no texto, então dá para desfazer a troca.
 */
export function consertarLetras(pedacos: string[]): string[] {
  const tudo = pedacos.join('')
  if (tudo.includes('R$')) return pedacos
  const ordem = [...new Set(tudo)]
  for (let fi = 1; fi < ordem.length; fi++) {
    const troca = new Map(ordem.slice(fi).map((c, i) => [c, i ? ordem[fi + i - 1] : 'fi']))
    const certos = pedacos.map(p => [...p].map(c => troca.get(c) ?? c).join(''))
    const t = certos.join('')
    if (t.includes('Valor em R$') && t.includes('Movimentações') && /\bfi[nc]a/.test(t)) return certos
  }
  return pedacos
}

/** Junta os pedaços de texto de cada página em linhas, de cima para baixo e da esquerda para a direita. */
export async function linhasDoPDF(pdfjs: typeof import('pdfjs-dist'), dados: Uint8Array): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: dados }).promise
  const saida: string[] = [], paginas: TextItem[][] = []
  for (let n = 1; n <= doc.numPages; n++) paginas.push((await (await doc.getPage(n)).getTextContent()).items.filter((i): i is TextItem => 'str' in i))
  const todos = paginas.flat()
  for (const fonte of new Set(todos.map(i => i.fontName))) {
    const itens = todos.filter(i => i.fontName === fonte)
    consertarLetras(itens.map(i => i.str)).forEach((t, k) => { itens[k].str = t })
  }
  for (const pagina of paginas) {
    const itens = pagina.filter(i => i.str.trim() !== '')
      .map(i => ({ x: i.transform[4] as number, y: i.transform[5] as number, w: i.width, s: i.str }))
      .sort((a, b) => b.y - a.y || a.x - b.x)
    const linhas: { y: number; itens: typeof itens }[] = []
    for (const i of itens) {
      const l = linhas.find(l => Math.abs(l.y - i.y) < 3)
      if (l) l.itens.push(i); else linhas.push({ y: i.y, itens: [i] })
    }
    for (const l of linhas) {
      l.itens.sort((a, b) => a.x - b.x)
      let t = '', fim = -Infinity
      for (const i of l.itens) { t += (t && i.x - fim > 1 ? ' ' : '') + i.s; fim = i.x + i.w }
      saida.push(t)
    }
  }
  await doc.loadingTask.destroy()
  return saida
}
