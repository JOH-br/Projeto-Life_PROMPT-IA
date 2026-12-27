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
const TIPOS_MOVEL = {
  geladeira: { nome: 'Geladeira', icone: '🧊' }, freezer: { nome: 'Freezer', icone: '❄️' }, despensa: { nome: 'Despensa', icone: '🥫' },
  armario: { nome: 'Armário', icone: '🗄️' }, estante: { nome: 'Estante', icone: '📚' }, guardaRoupa: { nome: 'Guarda-roupa', icone: '👕' },
  banheiro: { nome: 'Armário do banheiro', icone: '🧴' }, gaveta: { nome: 'Gaveta', icone: '🗃️' }, sapateira: { nome: 'Sapateira', icone: '👟' },
  outro: { nome: 'Outro', icone: '📦' }
};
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
  plantaInicial() {
    return [
      { ref: 'sala', Tipo: 'comodo', Nome: 'Sala', X: 0, Y: 0, L: 12, A: 8, Cor: '#e0f2fe' },
      { ref: 'cozinha', Tipo: 'comodo', Nome: 'Cozinha', X: 12, Y: 0, L: 8, A: 8, Cor: '#fef3c7' },
      { ref: 'quarto', Tipo: 'comodo', Nome: 'Quarto', X: 0, Y: 8, L: 12, A: 8, Cor: '#ede9fe' },
      { ref: 'banheiro', Tipo: 'comodo', Nome: 'Banheiro', X: 12, Y: 8, L: 8, A: 8, Cor: '#dcfce7' },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'geladeira', Nome: 'Geladeira', X: 13, Y: 1, L: 2, A: 3 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'armario', Nome: 'Armário da cozinha', X: 16, Y: 1, L: 3, A: 2 },
      { pai: 'cozinha', Tipo: 'movel', Movel: 'despensa', Nome: 'Despensa', X: 16, Y: 5, L: 3, A: 2 },
      { pai: 'sala', Tipo: 'movel', Movel: 'estante', Nome: 'Estante', X: 1, Y: 1, L: 4, A: 1 },
      { pai: 'quarto', Tipo: 'movel', Movel: 'guardaRoupa', Nome: 'Guarda-roupa', X: 1, Y: 9, L: 5, A: 2 },
      { pai: 'quarto', Tipo: 'movel', Movel: 'sapateira', Nome: 'Sapateira', X: 7, Y: 9, L: 2, A: 1 },
      { pai: 'banheiro', Tipo: 'movel', Movel: 'banheiro', Nome: 'Armário do banheiro', X: 13, Y: 9, L: 3, A: 1 }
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
