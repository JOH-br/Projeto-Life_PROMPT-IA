/**
 * 25_Casa.js — casa, guarda-roupa, livros, carro e viagens (puro).
 *
 *  - Casa: cômodos → móveis (geladeira, armário, estante…) → itens com quantidade, unidade (un, g, ml)
 *    e validade. Cada "acabou" registra quanto o item durou; com isso o app prevê quando vai acabar
 *    o que está em uso e o estoque, e manda para a lista de compras antes.
 *  - Look: monta uma roupa com as peças cadastradas pela ocasião, o clima e o que foi usado há pouco.
 *  - Rodízio: proibição por final de placa, dia e horário (padrão: São Paulo), sem feriados.
 *  - Viagem: checklist (antes de ir e o que levar), custo estimado e distância.
 *  - Livros: ritmo de leitura e previsão de término.
 */

const UNIDADES_CASA = { un: 'un.', g: 'g', kg: 'kg', ml: 'ml', l: 'L', m: 'm', cx: 'cx', pct: 'pct' };
/** Tipos de móvel. guarda: dá para cadastrar itens dentro. estrutura: abertura na parede (porta, janela…), não guarda nada;
 *  abre: dá para passar por ela. decor: decoração (não conta como móvel de inventário); naParede: presa na parede;
 *  chao: no chão, sem colisão (tapete). alt: altura no 3D (m). Cada quadrado do mapa = 0,5 m. */
const TIPOS_MOVEL = {
  geladeira: { nome: 'Geladeira', icone: '🧊', guarda: true, alt: 1.8 }, freezer: { nome: 'Freezer', icone: '❄️', guarda: true, alt: 0.9 },
  despensa: { nome: 'Despensa', icone: '🥫', guarda: true, alt: 2 }, armario: { nome: 'Armário', icone: '🗄️', guarda: true, alt: 0.9 },
  estante: { nome: 'Estante', icone: '📚', guarda: true, alt: 1.8 }, guardaRoupa: { nome: 'Guarda-roupa', icone: '👕', guarda: true, alt: 2.1 },
  banheiro: { nome: 'Armário do banheiro', icone: '🧴', guarda: true, alt: 0.85 }, gaveta: { nome: 'Gaveta', icone: '🗃️', guarda: true, alt: 0.8 },
  sapateira: { nome: 'Sapateira', icone: '👟', guarda: true, alt: 1 },
  cama: { nome: 'Cama', icone: '🛏️', guarda: true, alt: 0.55 }, sofa: { nome: 'Sofá', icone: '🛋️', alt: 0.85 },
  mesa: { nome: 'Mesa', icone: '🍽️', alt: 0.75 }, escrivaninha: { nome: 'Escrivaninha', icone: '💻', guarda: true, alt: 0.75 },
  rack: { nome: 'Rack e TV', icone: '📺', guarda: true, alt: 0.5 }, pia: { nome: 'Pia', icone: '🚰', guarda: true, alt: 0.9 },
  fogao: { nome: 'Fogão', icone: '🔥', alt: 0.9 }, lavar: { nome: 'Máquina de lavar', icone: '🫧', alt: 0.9 },
  vaso: { nome: 'Vaso sanitário', icone: '🚽', alt: 0.8 }, chuveiro: { nome: 'Box / chuveiro', icone: '🚿', alt: 2 },
  outro: { nome: 'Outro', icone: '📦', guarda: true, alt: 0.8 },
  // decoração
  planta: { nome: 'Planta', icone: '🪴', decor: true, alt: 1.1 }, tapete: { nome: 'Tapete', icone: '🟫', decor: true, chao: true, alt: 0.02 },
  quadro: { nome: 'Quadro', icone: '🖼️', decor: true, naParede: true, alt: 0.6 }, espelho: { nome: 'Espelho', icone: '🪞', decor: true, naParede: true, alt: 1.1 },
  prateleira: { nome: 'Prateleira', icone: '📏', decor: true, naParede: true, guarda: true, alt: 0.3 }, cortina: { nome: 'Cortina', icone: '🎐', decor: true, naParede: true, alt: 2.2 },
  luminaria: { nome: 'Luminária', icone: '💡', decor: true, alt: 1.6 },
  // aberturas na parede
  porta: { nome: 'Porta', icone: '🚪', estrutura: true, abre: true }, portaCorrer: { nome: 'Porta de correr', icone: '🚪', estrutura: true, abre: true },
  passagem: { nome: 'Passagem (sem porta)', icone: '⬜', estrutura: true, abre: true },
  janela: { nome: 'Janela', icone: '🪟', estrutura: true }, janelao: { nome: 'Janelão (até o chão)', icone: '🪟', estrutura: true },
  parede: { nome: 'Parede fechada', icone: '🧱', estrutura: true }
};
/** Pisos do 3D. Sem escolha: porcelanato nas áreas molhadas, madeira no resto. */
const PISOS_CASA = { madeira: 'Madeira', porcelanato: 'Porcelanato', cimento: 'Cimento queimado', carpete: 'Carpete' };
const CATEGORIAS_CASA = ['Alimento', 'Bebida', 'Limpeza', 'Higiene', 'Perfumaria', 'Remédio', 'Pet', 'Ferramenta', 'Eletrônico', 'Outros'];

const Casa = {
  /** Linha do item com o estoque e a previsão, a partir dos eventos (abriu / acabou / entrou). */
  situacao(item, eventos, hoje) {
    const evs = (eventos || []).filter(e => e.ItemID === item.ID).sort((a, b) => (a.Data < b.Data ? -1 : a.Data > b.Data ? 1 : String(a.CriadoEm || '') < String(b.CriadoEm || '') ? -1 : 1));
    // estoque: o informado no último ajuste + entradas − o que acabou depois dele
    const ajuste = String(item.AjusteEm || item.CriadoEm || '0000');
    const depois = evs.filter(e => String(e.CriadoEm || e.Data) >= ajuste);
    const estoque = Math.max(0, U.num(item.Quantidade) + depois.filter(e => e.Tipo === 'entrou').reduce((s, e) => s + (U.num(e.Qtd) || 1), 0)
      - depois.filter(e => e.Tipo === 'acabou').reduce((s, e) => s + (U.num(e.Qtd) || 1), 0));
    // durações: de "abriu" (ou do "acabou" anterior) até "acabou"
    const duracoes = [];
    let inicio = null, doAcabou = false;
    evs.forEach(e => {
      if (e.Tipo === 'abriu') { inicio = e.Data; doAcabou = false; }
      else if (e.Tipo === 'acabou') {
        // dois "acabou" no mesmo dia (sem "abriu" no meio) não medem nada: o segundo é outra unidade ou correção
        if (inicio && e.Data >= inicio && !(doAcabou && e.Data === inicio)) duracoes.push(Math.max(1, U.diffDays(inicio, e.Data)));
        inicio = e.Data; doAcabou = true;     // o próximo começa quando este acaba (se ninguém marcar "abriu")
      }
    });
    const ult = duracoes.slice(-5);
    const media = ult.length ? ult.reduce((s, d) => s + d, 0) / ult.length : (U.num(item.DuracaoDias) || null);
    const emUso = evs.filter(e => e.Tipo === 'abriu' || e.Tipo === 'acabou').pop();
    const abertoEm = emUso && emUso.Tipo === 'abriu' ? emUso.Data : (emUso && emUso.Tipo === 'acabou' && estoque > 0 ? emUso.Data : null);
    const out = {
      estoque, duracoes: ult, mediaDias: media ? Math.round(media * 10) / 10 : null, fonteMedia: ult.length ? ult.length + ' vez(es)' : (item.DuracaoDias ? 'estimativa' : ''),
      abertoEm, ultimoAcabou: (evs.filter(e => e.Tipo === 'acabou').pop() || {}).Data || null,
      validade: item.Validade || '', venceEm: item.Validade ? U.diffDays(hoje, item.Validade) : null
    };
    if (media && abertoEm) {
      // o em uso acaba em abertoEm + média; o estoque fechado dura mais (estoque − 1) × média
      const atual = U.addDays(abertoEm, Math.round(media));
      out.acabaAtual = atual < hoje ? hoje : atual;
      out.acabaEstoque = U.addDays(out.acabaAtual, Math.round(media * Math.max(0, estoque - 1)));
    } else if (media && estoque > 0) {
      out.acabaEstoque = U.addDays(hoje, Math.round(media * estoque));
    }
    out.diasParaAcabar = out.acabaEstoque ? U.diffDays(hoje, out.acabaEstoque) : null;
    const minimo = U.num(item.Minimo);
    const antecedencia = U.num(item.Antecedencia) || 5;
    out.status = estoque <= 0 ? 'acabou'
      : (minimo && estoque <= minimo) || (out.diasParaAcabar !== null && out.diasParaAcabar <= antecedencia) ? 'acabando'
      : out.venceEm !== null && out.venceEm <= 3 ? 'vencendo' : 'ok';
    out.comprar = out.status === 'acabou' || out.status === 'acabando';
    return out;
  },

  /** "500 g", "2 L", "6 un." */
  medida(item) {
    const t = U.num(item.Tamanho), u = UNIDADES_CASA[item.Unidade] || '';
    return t ? String(t).replace('.', ',') + ' ' + u : '';
  },

  /** Preço por kg/L para comparar embalagens. */
  precoPorUnidade(preco, tamanho, unidade) {
    const p = U.num(preco), t = U.num(tamanho);
    if (!p || !t) return null;
    if (unidade === 'g') return { valor: U.round2(p / t * 1000), un: 'kg' };
    if (unidade === 'ml') return { valor: U.round2(p / t * 1000), un: 'L' };
    if (unidade === 'kg' || unidade === 'l') return { valor: U.round2(p / t), un: unidade === 'kg' ? 'kg' : 'L' };
    return { valor: U.round2(p / t), un: 'un.' };
  },

  /** Planta pronta para começar (cômodos e móveis num grid de 24 × 16). */
  /**
   * Planta para o 3D, em quadrados do mapa (1 quadrado = 0,5 m).
   * - Parede em toda divisa entre cômodos diferentes (ou cômodo e rua).
   * - Porta/janela: móvel do tipo porta ou janela em cima da linha da parede.
   * - Sem nenhuma porta cadastrada: abre uma passagem no meio de cada parede entre cômodos vizinhos
   *   e uma porta de entrada na sala (ou no primeiro cômodo), para dar para andar pela casa.
   * - Móveis: para que lado está a frente (as costas ficam na parede mais perto).
   */
  planta3d(locais) {
    const n = v => Math.round(U.num(v));
    const R = (locais || []).filter(l => l.Tipo === 'comodo').map(c => {
      const d = String(c.Destaque || '').split(':');
      return { id: c.ID, nome: c.Nome || '', cor: c.Cor || '',
        x0: n(c.X), y0: n(c.Y), x1: n(c.X) + Math.max(1, n(c.L)), y1: n(c.Y) + Math.max(1, n(c.A)),
        piso: PISOS_CASA[c.Piso] ? c.Piso : (/banh|cozinha|lavand|servi|varanda|area/.test(U.fold(c.Nome || '')) ? 'porcelanato' : 'madeira'),
        parede: c.Parede || '', teto: c.Teto || '', destaque: /^[nslo]$/.test(d[0]) && d[1] ? { lado: d[0], cor: d[1] } : null };
    });
    if (!R.length) return null;
    const minX = Math.min(...R.map(r => r.x0)), minY = Math.min(...R.map(r => r.y0));
    const maxX = Math.max(...R.map(r => r.x1)), maxY = Math.max(...R.map(r => r.y1));
    const W = maxX - minX, grade = new Array(W * (maxY - minY)).fill(-1);
    R.forEach((r, i) => { for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) grade[(y - minY) * W + x - minX] = i; });
    const dono = (x, y) => (x < minX || y < minY || x >= maxX || y >= maxY ? -1 : grade[(y - minY) * W + x - minX]);
    const ar = [];
    for (let c = minX; c <= maxX; c++) for (let j = minY; j < maxY; j++) { const a = dono(c - 1, j), b = dono(c, j); if (a !== b) ar.push({ o: 'v', c, j, a, b, tipo: 'parede' }); }
    for (let c = minY; c <= maxY; c++) for (let j = minX; j < maxX; j++) { const a = dono(j, c - 1), b = dono(j, c); if (a !== b) ar.push({ o: 'h', c, j, a, b, tipo: 'parede' }); }
    const moveis = (locais || []).filter(l => l.Tipo === 'movel');
    // porta/janela em cima de uma "parede fechada" ganha dela
    const est = moveis.filter(m => (TIPOS_MOVEL[m.Movel] || {}).estrutura).sort((p, q) => (p.Movel === 'parede') - (q.Movel === 'parede'));
    // abertura fina (L ou A = 0) fica só na linha dela; a antiga (retângulo em cima da linha) cobre as linhas que toca
    const cobre = (e, m) => {
      const X = n(m.X), Y = n(m.Y), L = Math.max(0, n(m.L)), A = Math.max(0, n(m.A));
      if ((L === 0 && e.o !== 'v') || (A === 0 && e.o !== 'h')) return false;
      return e.o === 'v' ? X <= e.c && e.c <= X + L && e.j >= Y && e.j + 1 <= Y + A : Y <= e.c && e.c <= Y + A && e.j >= X && e.j + 1 <= X + L;
    };
    ar.forEach(e => { const m = est.find(x => cobre(e, x)); if (m) { e.tipo = TIPOS_MOVEL[m.Movel] ? m.Movel : 'porta'; e.ref = m.ID; e.marcada = true; } });
    // "parede fechada" é só uma marca: continua parede (e impede a passagem automática ali)
    ar.forEach(e => { if (e.tipo === 'parede') delete e.ref; });
    const auto = !est.some(m => (TIPOS_MOVEL[m.Movel] || {}).abre);
    if (auto) {
      const pares = {};
      ar.filter(e => e.a >= 0 && e.b >= 0).forEach(e => { const k = Math.min(e.a, e.b) + '|' + Math.max(e.a, e.b); (pares[k] = pares[k] || []).push(e); });
      Object.keys(pares).filter(k => !pares[k].some(e => e.marcada)).forEach(k => Casa.abrirMeio_(pares[k]));
      const iEnt = Math.max(0, R.findIndex(r => /sala|entrada|hall|varanda|living/.test(U.fold(r.nome))));
      Casa.abrirMeio_(ar.filter(e => !e.marcada && ((e.a === iEnt && e.b < 0) || (e.b === iEnt && e.a < 0))));
    }
    // junta as arestas em segmentos
    const fora = e => (e.a < 0 ? -1 : e.b < 0 ? 1 : 0);
    ar.sort((p, q) => (p.o < q.o ? -1 : p.o > q.o ? 1 : p.c - q.c || p.j - q.j));
    const segs = [];
    ar.forEach(e => {
      const s = segs[segs.length - 1];
      // a/b: cômodo de cada lado (a: x ou y menor), para pintar cada face com a cor do seu cômodo
      const a = e.a >= 0 ? R[e.a].id : '', b = e.b >= 0 ? R[e.b].id : '';
      if (s && s.o === e.o && s.c === e.c && s.j1 === e.j && s.tipo === e.tipo && s.fora === fora(e) && s.ref === e.ref && s.a === a && s.b === b) s.j1++;
      else segs.push({ o: e.o, c: e.c, j0: e.j, j1: e.j + 1, tipo: e.tipo, fora: fora(e), ref: e.ref, a, b });
    });
    const ent = segs.find(s => (TIPOS_MOVEL[s.tipo] || {}).abre && s.fora);
    const entrada = ent ? { o: ent.o, c: ent.c, m: (ent.j0 + ent.j1) / 2, fora: ent.fora } : null;
    const comodoEm = (x, y) => R[dono(Math.floor(x), Math.floor(y))] || null;
    const mv = moveis.filter(m => !(TIPOS_MOVEL[m.Movel] || {}).estrutura).map(m => {
      const x0 = U.num(m.X), y0 = U.num(m.Y), x1 = x0 + Math.max(1, U.num(m.L)), y1 = y0 + Math.max(1, U.num(m.A));
      const r = comodoEm((x0 + x1) / 2, (y0 + y1) / 2) || { x0: minX, y0: minY, x1: maxX, y1: maxY };
      const largo = (x1 - x0) >= (y1 - y0);
      // costas na parede mais perto; empate: o lado comprido do móvel
      const lados = [['s', y0 - r.y0, !largo], ['n', r.y1 - y1, !largo], ['l', x0 - r.x0, largo], ['o', r.x1 - x1, largo]]
        .sort((p, q) => p[1] - q[1] || p[2] - q[2]);
      const t = TIPOS_MOVEL[m.Movel] || TIPOS_MOVEL.outro;
      // encosto: quanto falta (em quadrados) da parte de trás até a parede — decoração de parede gruda nela
      return { id: m.ID, nome: m.Nome || '', movel: TIPOS_MOVEL[m.Movel] ? m.Movel : 'outro', x0, y0, x1, y1, frente: lados[0][0], comodo: r.id || '',
        encosto: Math.max(0, lados[0][1]), cor: m.Cor || '', decor: !!t.decor, naParede: !!t.naParede };
    });
    return { minX, minY, maxX, maxY, comodos: R, segs, entrada, moveis: mv, auto };
  },
  /** Abre (porta) o meio do trecho reto mais comprido da lista de arestas. */
  abrirMeio_(lista) {
    const ordem = lista.slice().sort((p, q) => (p.o < q.o ? -1 : p.o > q.o ? 1 : p.c - q.c || p.j - q.j));
    const trechos = [];
    ordem.forEach(e => { const t = trechos[trechos.length - 1]; const u = t && t[t.length - 1]; if (u && u.o === e.o && u.c === e.c && u.j + 1 === e.j) t.push(e); else trechos.push([e]); });
    const t = trechos.sort((p, q) => q.length - p.length)[0];
    if (!t) return;
    const k = Math.min(2, t.length), i0 = Math.floor((t.length - k) / 2);
    for (let i = i0; i < i0 + k; i++) t[i].tipo = 'porta';
  },
  plantaInicial() {
    return [
      { ref: 'sala', Tipo: 'comodo', Nome: 'Sala', X: 0, Y: 0, L: 12, A: 8, Cor: '#e0f2fe' },
      { ref: 'cozinha', Tipo: 'comodo', Nome: 'Cozinha', X: 12, Y: 0, L: 8, A: 8, Cor: '#fef3c7' },
      { ref: 'quarto', Tipo: 'comodo', Nome: 'Quarto', X: 0, Y: 8, L: 12, A: 8, Cor: '#ede9fe' },
      { ref: 'banheiro', Tipo: 'comodo', Nome: 'Banheiro', X: 12, Y: 8, L: 8, A: 8, Cor: '#dcfce7' },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'geladeira', Nome: 'Geladeira', X: 13, Y: 0, L: 2, A: 2 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'fogao', Nome: 'Fogão', X: 15, Y: 0, L: 2, A: 1 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'armario', Nome: 'Armário da cozinha', X: 17, Y: 0, L: 3, A: 1 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'pia', Nome: 'Pia', X: 19, Y: 1, L: 1, A: 3 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'despensa', Nome: 'Despensa', X: 18, Y: 6, L: 2, A: 2 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'mesa', Nome: 'Mesa', X: 14, Y: 4, L: 3, A: 2 },
      { pai: 'sala', Tipo: 'movel', Movel: 'estante', Nome: 'Estante', X: 1, Y: 0, L: 3, A: 1 },
      { pai: 'sala', Tipo: 'movel', Movel: 'rack', Nome: 'Rack e TV', X: 5, Y: 0, L: 4, A: 1 },
      { pai: 'sala', Tipo: 'movel', Movel: 'sofa', Nome: 'Sofá', X: 4, Y: 6, L: 5, A: 2 },
      { pai: 'sala', Tipo: 'movel', Movel: 'planta', Nome: 'Planta', X: 1, Y: 6, L: 1, A: 1 },
      { pai: 'quarto', Tipo: 'movel', Movel: 'guardaRoupa', Nome: 'Guarda-roupa', X: 1, Y: 8, L: 5, A: 1 },
      { pai: 'quarto', Tipo: 'movel', Movel: 'sapateira', Nome: 'Sapateira', X: 6, Y: 8, L: 2, A: 1 },
      { pai: 'quarto', Tipo: 'movel', Movel: 'cama', Nome: 'Cama', X: 4, Y: 12, L: 3, A: 4 },
      { pai: 'banheiro', Tipo: 'movel', Movel: 'banheiro', Nome: 'Armário do banheiro', X: 13, Y: 15, L: 3, A: 1 },
      { pai: 'banheiro', Tipo: 'movel', Movel: 'vaso', Nome: 'Vaso', X: 19, Y: 9, L: 1, A: 2 },
      { pai: 'banheiro', Tipo: 'movel', Movel: 'chuveiro', Nome: 'Box', X: 17, Y: 13, L: 3, A: 3 },
      // portas e janelas: finas, em cima da linha da parede (L = 0: parede em pé; A = 0: parede deitada)
      { Tipo: 'movel', Movel: 'porta', Nome: 'Porta de entrada', X: 0, Y: 2, L: 0, A: 2 },
      { Tipo: 'movel', Movel: 'porta', Nome: 'Porta da cozinha', X: 12, Y: 3, L: 0, A: 2 },
      { Tipo: 'movel', Movel: 'porta', Nome: 'Porta do quarto', X: 9, Y: 8, L: 2, A: 0 },
      { Tipo: 'movel', Movel: 'porta', Nome: 'Porta do banheiro', X: 12, Y: 10, L: 0, A: 2 },
      { Tipo: 'movel', Movel: 'janela', Nome: 'Janela da sala', X: 9, Y: 0, L: 2, A: 0 },
      { Tipo: 'movel', Movel: 'janela', Nome: 'Janela do quarto', X: 0, Y: 11, L: 0, A: 3 },
      { Tipo: 'movel', Movel: 'janela', Nome: 'Janela da cozinha', X: 20, Y: 5, L: 0, A: 1 }
    ];
  }
};

// ── Guarda-roupa ─────────────────────────────────────────────
const GRUPO_ROUPA = {
  cima: ['camiseta', 'camisa', 'blusa', 'regata', 'polo', 'cropped', 'top'],
  baixo: ['calca', 'bermuda', 'short', 'saia', 'legging'],
  inteira: ['vestido', 'macacao'],
  pes: ['tenis', 'sapato', 'sandalia', 'chinelo', 'bota', 'sapatenis', 'mocassim'],
  fora: ['casaco', 'jaqueta', 'moletom', 'blazer', 'cardigan', 'sueter'],
  extra: ['bone', 'cinto', 'relogio', 'oculos', 'bolsa', 'mochila', 'cachecol', 'acessorio']
};
const OCASIOES = {
  trabalho: { nome: 'Trabalho', estilos: ['trabalho', 'social', 'casual'] },
  casual: { nome: 'Passeio / dia a dia', estilos: ['casual', 'esporte'] },
  social: { nome: 'Festa / evento', estilos: ['social', 'festa'] },
  encontro: { nome: 'Encontro', estilos: ['casual', 'social', 'festa'] },
  esporte: { nome: 'Academia / esporte', estilos: ['esporte'] },
  casa: { nome: 'Ficar em casa', estilos: ['casa', 'casual', 'esporte'] }
};
const CORES_NEUTRAS = ['preto', 'branco', 'cinza', 'bege', 'jeans', 'azul-marinho', 'marinho', 'caqui', 'off-white', 'nude', 'marrom'];

const Look = {
  grupo(tipo) {
    const t = U.fold(tipo || '');
    return Object.keys(GRUPO_ROUPA).find(g => GRUPO_ROUPA[g].some(x => t.indexOf(x) === 0)) || 'extra';
  },
  neutra(cor) { const c = U.fold(cor || ''); return !c || CORES_NEUTRAS.some(n => c.indexOf(n) >= 0); },

  /**
   * Sugere um look. pecas: ROUPAS; ctx: { ocasiao, tempMax, tempMin, chuva (%), hoje, evitar: [IDs] }.
   * Regras: estilo da ocasião, clima (frio = calça + casaco; calor = sem casaco, peças de calor),
   * peça usada há menos tempo fica por último, e cor viva só com neutra.
   */
  sugerir(pecas, ctx) {
    ctx = ctx || {};
    const hoje = ctx.hoje || Db.today();
    const oc = OCASIOES[ctx.ocasiao] || OCASIOES.casual;
    const temp = ctx.tempMax !== undefined && ctx.tempMax !== null ? U.num(ctx.tempMax) : null;
    const frio = temp !== null && temp < 19, calor = temp !== null && temp >= 27;
    const evitar = ctx.evitar || [];
    const ativas = (pecas || []).filter(p => p.Ativo !== false && U.num(p.Quantidade || 1) > 0 && evitar.indexOf(p.ID) < 0);
    const nota = p => {
      let n = 0;
      const est = U.fold(p.Estilo || 'casual');
      const ie = oc.estilos.indexOf(est);
      n += ie === 0 ? 30 : ie > 0 ? 18 : -40;
      const estacao = U.fold(p.Estacao || 'todas');
      if (frio && estacao === 'calor') n -= 25;
      if (calor && estacao === 'frio') n -= 25;
      if ((frio && estacao === 'frio') || (calor && estacao === 'calor')) n += 8;
      const dias = p.UltimoUso ? U.diffDays(p.UltimoUso, hoje) : 60;
      n += Math.min(30, dias);          // usada há mais tempo sobe
      if (dias <= 1) n -= 30;
      return n;
    };
    const todas = (pecas || []).filter(p => p.Ativo !== false && U.num(p.Quantidade || 1) > 0);
    const melhorEm = (lista, grupo, filtro) => lista.filter(p => Look.grupo(p.Tipo) === grupo && (!filtro || filtro(p))).map(p => ({ p, n: nota(p) })).sort((a, b) => b.n - a.n)[0];
    // "outro look": evita as peças do anterior, mas repete se o grupo não tiver alternativa
    const melhor = (grupo, filtro) => melhorEm(ativas, grupo, filtro) || (evitar.length ? melhorEm(todas, grupo, filtro) : undefined);
    const motivos = [];
    let pecasLook = [];
    const inteira = melhor('inteira');
    const cima = melhor('cima');
    const baixoF = p => { const t = U.fold(p.Tipo); if (frio && /^(bermuda|short)/.test(t)) return false; if (calor && /^calca/.test(t) && oc !== OCASIOES.trabalho && oc !== OCASIOES.social) return false; return true; };
    if (inteira && (!cima || inteira.n > cima.n + 5)) { pecasLook.push(inteira.p); }
    else if (cima) {
      pecasLook.push(cima.p);
      const viva = !Look.neutra(cima.p.Cor);
      const baixo = melhor('baixo', p => baixoF(p) && (!viva || Look.neutra(p.Cor))) || melhor('baixo', baixoF) || melhor('baixo');
      if (baixo) pecasLook.push(baixo.p);
      if (viva) motivos.push('Peça de cima colorida com a de baixo neutra.');
    }
    if (frio || (ctx.chuva && ctx.chuva >= 60)) { const f = melhor('fora'); if (f) { pecasLook.push(f.p); motivos.push(frio ? 'Frio (máx. ' + Math.round(temp) + '°C): leve o ' + U.fold(f.p.Tipo) + '.' : 'Chance de chuva: algo por cima.'); } }
    const pes = melhor('pes', p => !(ctx.chuva >= 60 && /^(chinelo|sandalia)/.test(U.fold(p.Tipo))));
    if (pes) pecasLook.push(pes.p);
    if (calor) motivos.push('Calor (máx. ' + Math.round(temp) + '°C): peças leves.');
    if (ctx.chuva >= 60) motivos.push('Chuva provável (' + Math.round(ctx.chuva) + '%): guarda-chuva.');
    pecasLook = pecasLook.filter(Boolean);
    const faltam = [];
    if (!pecasLook.some(p => ['cima', 'inteira'].indexOf(Look.grupo(p.Tipo)) >= 0)) faltam.push('parte de cima');
    if (!pecasLook.some(p => ['baixo', 'inteira'].indexOf(Look.grupo(p.Tipo)) >= 0)) faltam.push('parte de baixo');
    if (!pecasLook.some(p => Look.grupo(p.Tipo) === 'pes')) faltam.push('calçado');
    return { ocasiao: oc.nome, pecas: pecasLook, ids: pecasLook.map(p => p.ID), motivos, faltam };
  },

  /** Peças paradas (sem uso há 6 meses ou nunca usadas depois de cadastradas há 3 meses): doar/vender? */
  paradas(pecas, hoje) {
    return (pecas || []).filter(p => p.Ativo !== false).filter(p => (p.UltimoUso ? U.diffDays(p.UltimoUso, hoje) > 180 : (p.CriadoEm && U.diffDays(String(p.CriadoEm).slice(0, 10), hoje) > 90)));
  }
};

// ── Rodízio ──────────────────────────────────────────────────
/** São Paulo (centro expandido): final 1-2 seg, 3-4 ter, 5-6 qua, 7-8 qui, 9-0 sex, 7h–10h e 17h–20h, sem feriados. */
const RODIZIO_SP = { cidade: 'São Paulo', finais: { 1: [1, 2], 2: [3, 4], 3: [5, 6], 4: [7, 8], 5: [9, 0] }, horarios: [['07:00', '10:00'], ['17:00', '20:00']], area: 'centro expandido' };

const Rodizio = {
  regra(carro) { return Object.assign({}, RODIZIO_SP, (carro && carro.regra) || {}); },
  final(placa) { const d = String(placa || '').replace(/[^0-9]/g, ''); return d ? Number(d[d.length - 1]) : null; },

  /** { restrito, horarios, texto } para o carro na data (iso). fer: mapa de feriados. */
  dia(carro, iso, fer) {
    if (!carro || carro.rodizio === false) return { restrito: false };
    const r = Rodizio.regra(carro), f = Rodizio.final(carro.placa);
    if (f === null) return { restrito: false };
    const wd = U.weekday(iso);
    const finais = r.finais[wd] || [];
    if (finais.indexOf(f) < 0) return { restrito: false };
    if (fer && fer[iso]) return { restrito: false, feriado: true, texto: 'Feriado: sem rodízio.' };
    const h = r.horarios.map(x => x[0] + '–' + x[1]).join(' e ');
    return { restrito: true, horarios: r.horarios, texto: (carro.apelido || 'Carro') + ' (final ' + f + ') no rodízio: ' + h + (r.area ? ' no ' + r.area : '') + '.' };
  },

  /** Está no horário proibido agora (hh:mm)? */
  agora(carro, iso, hhmm, fer) {
    const d = Rodizio.dia(carro, iso, fer);
    return !!(d.restrito && d.horarios.some(([a, b]) => hhmm >= a && hhmm < b));
  },

  /** Regra da sua cidade, do formulário: d1..d6 = finais de placa de segunda a sábado ("1,2"),
   *  horarios = "07:00-10:00, 17:00-20:00" (vazio = o dia todo). */
  montarRegra(p) {
    const finais = {};
    for (let wd = 1; wd <= 6; wd++) {
      const v = String(p['d' + wd] || '').split(/[^0-9]+/).filter(x => x !== '').map(Number).filter(n => n >= 0 && n <= 9);
      if (v.length) finais[wd] = v.filter((n, i) => v.indexOf(n) === i);
    }
    if (!Object.keys(finais).length) throw new Error('Informe os finais de placa de pelo menos um dia (ex.: segunda 1,2).');
    const hh = (h, m) => String(Math.min(23, Number(h))).padStart(2, '0') + ':' + String(Math.min(59, Number(m || 0))).padStart(2, '0');
    const horarios = [];
    String(p.horarios || '').replace(/(\d{1,2})(?:[:h](\d{2}))?h?\s*(?:-|–|a|às|as|até|ate)\s*(\d{1,2})(?:[:h](\d{2}))?h?/gi, (m, h1, m1, h2, m2) => { horarios.push([hh(h1, m1), hh(h2, m2)]); return m; });
    return { cidade: String(p.cidade || '').trim() || 'Minha cidade', finais, horarios: horarios.length ? horarios : [['00:00', '23:59']], area: String(p.area || '').trim() };
  },
  /** "seg 1 e 2 · ter 3 e 4 · … · 07:00–10:00 e 17:00–20:00" */
  descrever(regra) {
    const r = Object.assign({}, RODIZIO_SP, regra || {});
    const dias = ['', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
    return Object.keys(r.finais).sort().map(wd => dias[wd] + ' ' + r.finais[wd].join(' e ')).join(' · ') + ' · ' +
      r.horarios.map(x => x[0] + '–' + x[1]).join(' e ') + (r.area ? ' · ' + r.area : '');
  },

  proximos(carro, hoje, dias, fer) {
    const out = [];
    for (let i = 0; i < (dias || 14); i++) { const d = U.addDays(hoje, i); const r = Rodizio.dia(carro, d, fer); if (r.restrito) out.push({ data: d, texto: r.texto }); }
    return out;
  }
};

// ── Viagens ──────────────────────────────────────────────────
const Viagem = {
  /** Distância em km entre dois pontos (lat/lon) e a estimativa por estrada (× 1,25). */
  distancia(a, b) {
    if (!a || !b || a.lat === undefined || b.lat === undefined) return null;
    const R = 6371, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    const reta = 2 * R * Math.asin(Math.sqrt(h));
    return { reta: Math.round(reta), estrada: Math.round(reta * 1.25) };
  },

  /** Custos estimados: transporte (carro pelo consumo, ou o informado), hospedagem por noite, comida por dia. */
  custo(v, ctx) {
    ctx = ctx || {};
    const dias = Math.max(1, v.Ida && v.Volta ? U.diffDays(v.Ida, v.Volta) + 1 : U.num(v.Dias) || 1);
    const noites = Math.max(0, dias - 1), pessoas = Math.max(1, U.num(v.Pessoas) || 1);
    const p = (v.Params && typeof v.Params === 'object') ? v.Params : {};
    const linhas = [];
    const km = ctx.km ? ctx.km.estrada : U.num(p.km);
    if ((v.Transporte || 'carro') === 'carro' && km) {
      const consumo = U.num(p.consumo || (ctx.carro && ctx.carro.consumo)) || 11, litro = U.num(p.litro || (ctx.carro && ctx.carro.litro)) || 6;
      linhas.push({ item: 'Combustível (' + km + ' km × 2 ÷ ' + consumo + ' km/L × R$ ' + String(litro).replace('.', ',') + ')', valor: U.round2(km * 2 / consumo * litro) });
      if (U.num(p.pedagio)) linhas.push({ item: 'Pedágios (ida e volta)', valor: U.round2(U.num(p.pedagio) * 2) });
    } else if (U.num(p.passagem)) linhas.push({ item: 'Passagens (' + pessoas + ' × ida e volta)', valor: U.round2(U.num(p.passagem) * pessoas) });
    if (noites && U.num(p.diaria)) linhas.push({ item: 'Hospedagem (' + noites + ' noite(s))', valor: U.round2(U.num(p.diaria) * noites) });
    if (U.num(p.comida)) linhas.push({ item: 'Comida (' + dias + ' dia(s) × ' + pessoas + ')', valor: U.round2(U.num(p.comida) * dias * pessoas) });
    if (U.num(p.passeios)) linhas.push({ item: 'Passeios e extras', valor: U.round2(U.num(p.passeios)) });
    const total = U.round2(linhas.reduce((s, l) => s + l.valor, 0));
    return { dias, noites, pessoas, linhas, total, porPessoa: U.round2(total / pessoas) };
  },

  /**
   * Checklist pelo tipo de viagem. ctx: { dias, transporte, internacional, praia, frio, chuva, criancas, pet, temCarro }
   * Itens "antes" têm prazo em dias antes da ida.
   */
  checklist(ctx) {
    ctx = ctx || {};
    const dias = Math.max(1, U.num(ctx.dias) || 1);
    const L = [];
    const antes = (texto, diasAntes) => L.push({ grupo: 'antes', texto, diasAntes });
    const levar = texto => L.push({ grupo: 'levar', texto });
    antes('Reservar a hospedagem', 30);
    if (ctx.transporte === 'aviao' || ctx.transporte === 'onibus') antes('Comprar as passagens', 30);
    if (ctx.transporte === 'aviao') { antes('Fazer o check-in on-line', 1); antes('Conferir o limite de bagagem', 3); }
    if (ctx.transporte === 'carro') { antes('Revisar o carro (pneus, óleo, água, estepe)', 7); antes('Conferir o rodízio e os pedágios do caminho', 2); antes('Abastecer', 1); }
    if (ctx.internacional) { antes('Passaporte e visto em dia', 60); antes('Seguro-viagem', 14); antes('Avisar o banco e liberar o cartão no exterior', 3); antes('Chip ou roaming internacional', 3); levar('Passaporte'); levar('Adaptador de tomada'); }
    antes('Separar o dinheiro do orçamento da viagem', 15);
    antes('Combinar quem cuida da casa (plantas, correspondência)' + (ctx.pet ? ' e do pet' : ''), 5);
    antes('Fazer a mala', 1);
    antes('Tirar o lixo e desligar o que não precisa ficar ligado', 0);
    levar('Documento com foto'); levar('Cartões e um pouco de dinheiro'); levar('Celular, carregador e bateria externa');
    levar('Remédios de uso contínuo'); levar('Escova de dentes, pasta e desodorante'); levar('Shampoo e sabonete (em frascos pequenos, se for de avião)');
    levar(Math.min(dias, 7) + ' muda(s) de roupa + ' + Math.min(dias + 1, 8) + ' peças íntimas'); levar('Pijama');
    if (ctx.praia) { levar('Protetor solar'); levar('Roupa de banho'); levar('Chinelo'); levar('Óculos de sol'); }
    if (ctx.frio) { levar('Casaco'); levar('Calça e meias grossas'); }
    if (ctx.chuva) { levar('Guarda-chuva ou capa'); }
    if (ctx.criancas) { levar('Itens das crianças (lanches, brinquedo, documentos)'); }
    if (ctx.transporte === 'carro') { levar('CNH e documento do carro'); levar('Água e lanche para a estrada'); }
    return L.map((x, i) => Object.assign({ id: 'c' + i, feito: false }, x));
  },

  /** Itens "antes" com a data (ida − prazo) e o que está atrasado. */
  pendencias(v, hoje) {
    const lista = Array.isArray(v.Checklist) ? v.Checklist : [];
    return lista.filter(c => c.grupo === 'antes' && !c.feito).map(c => {
      const data = v.Ida ? U.addDays(v.Ida, -U.num(c.diasAntes)) : null;
      return Object.assign({}, c, { data, atrasado: !!(data && data < hoje) });
    }).sort((a, b) => ((a.data || '9') < (b.data || '9') ? -1 : 1));
  }
};

// ── Livros ───────────────────────────────────────────────────
const Livros = {
  /** Ritmo (páginas/dia desde o início) e previsão de término. */
  ritmo(l, hoje) {
    const pag = U.num(l.Paginas), atual = U.num(l.PaginaAtual);
    const out = { pct: pag ? Math.min(100, Math.round(atual / pag * 100)) : 0 };
    if (l.Status === 'lendo' && l.Inicio && atual > 0) {
      const dias = Math.max(1, U.diffDays(l.Inicio, hoje));
      out.porDia = Math.round(atual / dias * 10) / 10;
      if (pag > atual && out.porDia > 0) out.terminaEm = U.addDays(hoje, Math.ceil((pag - atual) / out.porDia));
      out.parado = l.AtualizadoEm ? U.diffDays(String(l.AtualizadoEm).slice(0, 10), hoje) : null;
    }
    return out;
  },
  resumoAno(livros, ano) {
    const lidos = (livros || []).filter(l => l.Status === 'lido' && String(l.Fim || '').slice(0, 4) === String(ano));
    return { lidos: lidos.length, paginas: lidos.reduce((s, l) => s + U.num(l.Paginas), 0) };
  }
};
