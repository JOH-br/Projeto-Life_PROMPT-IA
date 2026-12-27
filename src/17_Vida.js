/**
 * 17_Vida.js — hábitos, metas, saúde, documentos, agenda e lançamento por texto. Funções puras.
 */
const MEDIDAS = {
  peso: { nome: 'Peso', unidade: 'kg', icone: '⚖️' },
  sono: { nome: 'Sono', unidade: 'h', icone: '😴' },
  agua: { nome: 'Água', unidade: 'L', icone: '💧' },
  treino: { nome: 'Treino', unidade: 'min', icone: '🏋️' },
  passos: { nome: 'Passos', unidade: '', icone: '👟' },
  humor: { nome: 'Humor', unidade: '/5', icone: '🙂' },
  pressao: { nome: 'Pressão', unidade: 'mmHg', icone: '❤️' }
};

const TIPOS_DOC = ['Documento pessoal', 'CNH', 'Veículo (IPVA/licenciamento)', 'Seguro', 'Garantia', 'Contrato', 'Saúde (exame/receita)', 'Assinatura anual', 'Outro'];

const Vida = {
  // ── Hábitos ──────────────────────────────────────────────
  /**
   * Estatística de um hábito. registros = ['yyyy-mm-dd', ...] dias feitos.
   * meta semanal (vezes por semana): 7 = todo dia.
   */
  habito(h, registros, hoje) {
    const feitos = {};
    registros.forEach(d => { feitos[d] = true; });
    const meta = Math.max(1, Math.min(7, U.num(h.MetaSemana) || 7));
    let seq = 0;
    if (meta === 7) {
      let d = feitos[hoje] ? hoje : U.addDays(hoje, -1);   // hoje ainda pode ser feito
      while (feitos[d]) { seq++; d = U.addDays(d, -1); }
    } else {
      // sequência em semanas que bateram a meta (semana atual conta se já bateu)
      let dom = U.addDays(hoje, -U.weekday(hoje));
      const contaSemana = ini => { let n = 0; for (let k = 0; k < 7; k++) if (feitos[U.addDays(ini, k)]) n++; return n; };
      if (contaSemana(dom) >= meta) seq++;
      dom = U.addDays(dom, -7);
      while (contaSemana(dom) >= meta) { seq++; dom = U.addDays(dom, -7); }
    }
    let melhor = 0, atual = 0;
    const datas = Object.keys(feitos).sort();
    datas.forEach((d, i) => { atual = i && U.diffDays(datas[i - 1], d) === 1 ? atual + 1 : 1; if (atual > melhor) melhor = atual; });
    let n30 = 0;
    for (let k = 0; k < 30; k++) if (feitos[U.addDays(hoje, -k)]) n30++;
    const esperado30 = meta === 7 ? 30 : Math.round(30 / 7 * meta);
    const grade = [];
    const ini = U.addDays(hoje, -U.weekday(hoje) - 7 * 15);
    for (let k = 0; k < 16 * 7; k++) { const d = U.addDays(ini, k); grade.push({ data: d, feito: !!feitos[d], futuro: d > hoje }); }
    return {
      id: h.ID, nome: h.Nome, icone: h.Icone || '✔️', meta, feitoHoje: !!feitos[hoje], sequencia: seq,
      unidadeSequencia: meta === 7 ? 'dias' : 'semanas', melhor, ultimos30: n30, taxa30: Math.min(100, Math.round(n30 / esperado30 * 100)), grade
    };
  },

  // ── Saúde ────────────────────────────────────────────────
  /** Resumo de uma medida: último, média de 7/30 dias e tendência por regressão. */
  medida(tipo, regs, hoje) {
    const pts = regs.filter(r => r.Tipo === tipo && r.Data <= hoje).sort((a, b) => (a.Data < b.Data ? -1 : 1)).map(r => ({ data: r.Data, valor: U.num(r.Valor) }));
    if (!pts.length) return null;
    const media = dias => { const v = pts.filter(p => U.diffDays(p.data, hoje) < dias).map(p => p.valor); return v.length ? Quant.mean(v) : null; };
    const ult = pts.slice(-60);
    let tendencia = null;
    if (ult.length >= 4) {
      // regressão por dia corrido
      const x0 = ult[0].data;
      const xs = ult.map(p => U.diffDays(x0, p.data)), ys = ult.map(p => p.valor);
      const mx = Quant.mean(xs), my = Quant.mean(ys);
      let sxy = 0, sxx = 0, syy = 0;
      xs.forEach((x, k) => { sxy += (x - mx) * (ys[k] - my); sxx += (x - mx) ** 2; syy += (ys[k] - my) ** 2; });
      const b = sxx ? sxy / sxx : 0;
      tendencia = { porSemana: b * 7, r2: sxx && syy ? (sxy * sxy) / (sxx * syy) : 0 };
    }
    return Object.assign({ tipo }, MEDIDAS[tipo] || { nome: tipo, unidade: '' }, {
      ultimo: pts[pts.length - 1], media7: media(7), media30: media(30), tendencia, pontos: pts.slice(-120)
    });
  },

  // ── Metas ────────────────────────────────────────────────
  /** Progresso de uma meta. valorAtual vem do vínculo (saldo, carteira…) ou do campo Atual. */
  meta(m, valorAtual, hoje) {
    const alvo = U.num(m.Alvo), ini = U.num(m.Inicial);
    const atual = valorAtual === null || valorAtual === undefined ? U.num(m.Atual) : valorAtual;
    const pct = alvo !== ini ? U.clamp((atual - ini) / (alvo - ini) * 100, 0, 100) : (atual >= alvo ? 100 : 0);
    let ritmo = null;
    if (m.Prazo) {
      const meses = Math.max(0, U.mesesEntre(hoje, U.toIso(m.Prazo)));
      const falta = alvo - atual;
      const criado = String(m.CriadoEm || hoje).slice(0, 10);
      const total = Math.max(1, U.diffDays(criado, U.toIso(m.Prazo)));
      const passado = U.clamp(U.diffDays(criado, hoje) / total * 100, 0, 100);
      ritmo = {
        meses, porMes: meses > 0 ? falta / meses : falta, tempoPct: passado,
        status: pct >= 100 ? 'concluida' : hoje > U.toIso(m.Prazo) ? 'atrasada' : pct + 5 >= passado ? 'no ritmo' : 'atrás do ritmo'
      };
    }
    return { id: m.ID, titulo: m.Titulo, tipo: m.Tipo, unidade: m.Unidade || '', alvo, inicial: ini, atual, pct: Math.round(pct), prazo: m.Prazo || '', vinculo: m.Vinculo || 'manual', ritmo };
  },

  // ── Documentos ───────────────────────────────────────────
  documento(d, hoje) {
    const dias = d.Validade ? U.diffDays(hoje, U.toIso(d.Validade)) : null;
    const aviso = U.num(d.AvisoDias) || 30;
    const status = dias === null ? 'sem validade' : dias < 0 ? 'vencido' : dias <= aviso ? 'vence logo' : 'ok';
    return Object.assign({}, d, { dias, status });
  },

  // ── Agenda: tudo que tem data, numa linha do tempo ───────
  agenda(itens, hoje, dias) {
    const fim = U.addDays(hoje, dias || 30);
    return itens.filter(i => i.data && i.data >= U.addDays(hoje, -1) && i.data <= fim)
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.hora || '') < (b.hora || '') ? -1 : 1));
  },

  // ── Lançamento por texto ─────────────────────────────────
  /** Lê valores em "120", "120,50", "1.200", "r$ 35", "35 reais". */
  valor(txt) {
    const m = U.fold(txt).match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais|real|conto|pila)?/);
    return m ? U.num(m[1].indexOf(',') < 0 && /\.\d{3}$/.test(m[1]) ? m[1].replace(/\./g, '') : m[1]) : null;
  },

  /** Datas: hoje, ontem, anteontem, amanhã, dia 15, 15/01, segunda… */
  data(txt, hoje) {
    const t = U.fold(txt);
    if (/\banteontem\b/.test(t)) return U.addDays(hoje, -2);
    if (/\bontem\b/.test(t)) return U.addDays(hoje, -1);
    if (/\bdepois de amanha\b/.test(t)) return U.addDays(hoje, 2);
    if (/\bamanha\b/.test(t)) return U.addDays(hoje, 1);
    const br = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (br) {
      let y = br[3] ? Number(br[3]) : Number(hoje.slice(0, 4));
      if (y < 100) y += 2000;
      let d = y + '-' + U.pad(br[2]) + '-' + U.pad(br[1]);
      if (!br[3] && d < U.addDays(hoje, -60)) d = (y + 1) + d.slice(4);
      return d;
    }
    const dia = t.match(/\bdia (\d{1,2})\b/);
    if (dia) {
      let d = U.dateInComp(U.comp(hoje), Number(dia[1]));
      if (d < hoje) d = U.dateInComp(U.addMonths(U.comp(hoje), 1), Number(dia[1]));
      return d;
    }
    const sem = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
    const w = sem.findIndex(s => new RegExp('\\b' + s).test(t));
    if (w >= 0) { let k = (w - U.weekday(hoje) + 7) % 7; if (k === 0) k = 7; return U.addDays(hoje, k); }
    return null;
  },

  CATEGORIAS_PALAVRAS: [
    ['Mercado', /(mercado|supermercado|feira|padaria|acougue|hortifruti|atacad)/],
    ['Transporte', /(uber|99|onibus|metro|gasolina|combustivel|posto|estacionamento|pedagio|passagem|taxi)/],
    ['Contas da casa', /(luz|energia|agua|gas|internet|telefone|celular|condominio)/],
    ['Moradia', /(aluguel|iptu|reforma)/],
    ['Saúde', /(farmacia|remedio|medico|consulta|exame|dentista|academia|plano de saude)/],
    ['Lazer', /(cinema|bar|show|viagem|restaurante|lanche|ifood|pizza|cerveja|jogo)/],
    ['Assinaturas', /(netflix|spotify|prime|disney|youtube|assinatura|hbo|max)/],
    ['Educação', /(curso|livro|faculdade|escola|material)/],
    ['Pessoal', /(roupa|cabelo|barbeiro|presente|perfume)/]
  ],

  categoria(txt) {
    const t = U.fold(txt);
    const c = Vida.CATEGORIAS_PALAVRAS.find(([, re]) => re.test(t));
    return c ? c[0] : 'Outros';
  },

  /**
   * Interpreta uma frase e devolve a ação a executar (o serviço executa).
   * Exemplos: "paguei 120 de luz", "gastei 35 no uber ontem", "recebi 500 do freela",
   * "conta 89,90 internet dia 15", "lembrar de pagar IPVA sexta", "comprar leite e pão",
   * "peso 78,4", "dormi 6h30", "bebi 2 litros de água", "ponto 21:50 06:57", "ponto ontem folga",
   * "fiz academia", "ideia: vender marmita congelada", "nota: senha do wifi do trabalho é…"
   */
  interpretar(texto, hoje) {
    const bruto = String(texto || '').trim();
    const t = U.fold(bruto);
    if (!t) return null;
    const data = Vida.data(t, hoje) || hoje;
    const v = Vida.valor(t.replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ').replace(/\bdia \d{1,2}\b/g, ' ').replace(/\b\d{1,2}:\d{2}\b/g, ' '));
    const semValor = s => s.replace(/(?:r\$\s*)?\d+(?:[.,]\d+)*\s*(reais|real)?/g, ' ').replace(/\b(de|da|do|no|na|em|com|pra|para|o|a|um|uma|hoje|ontem|anteontem|amanha|reais)\b/g, ' ').replace(/\s+/g, ' ').trim();
    let m;
    if ((m = t.match(/^(ideia|idea)\s*[:\-]?\s*(.+)$/))) return { acao: 'ideia', Titulo: bruto.replace(/^(ideia|idea)\s*[:\-]?\s*/i, ''), resumo: 'Nova ideia' };
    if ((m = t.match(/^(nota|anotar|anota)\s*[:\-]?\s*(.+)$/))) return { acao: 'nota', Texto: bruto.replace(/^(nota|anotar|anota)\s*[:\-]?\s*/i, ''), resumo: 'Nova nota' };
    if (/^(ponto|bati|bater ponto)\b/.test(t)) {
      const horas = (t.match(/\b\d{1,2}:\d{2}\b/g) || []).join(' ');
      const tipo = Object.keys(TIPOS_DIA).find(k => t.indexOf(k) >= 0 && k !== 'normal') || 'normal';
      if (!horas && tipo === 'normal') return { acao: 'erro', resumo: 'Diga as batidas, ex.: "ponto 21:50 06:57".' };
      return { acao: 'ponto', Data: data, Marcacoes: horas, Tipo: tipo, resumo: 'Ponto de ' + data.slice(8, 10) + '/' + data.slice(5, 7) + ': ' + (horas || TIPOS_DIA[tipo]) };
    }
    if ((m = t.match(/^banco(?: de horas)?\s*[:=]?\s*([+\-−–]?)\s*(\d{1,3}(?::\d{2}|h\d{0,2})?(?:min|m)?)\b\s*(.*)$/))) {
      const obs = bruto.replace(/^banco(?: de horas)?\s*[:=]?\s*[+\-−–]?\s*\S+\s*/i, '');
      // mês do ajuste: o atual; "mês passado" ou uma data dd/mm explícita mudam
      const comp = /\bmes passado\b/.test(t) ? U.addMonths(U.comp(hoje), -1) : /\b\d{1,2}\/\d{1,2}\b/.test(t) ? U.comp(data) : U.comp(hoje);
      const neg = m[1] && m[1] !== '+';
      return { acao: 'banco', comp, horas: (neg ? '-' : '') + m[2], obs, resumo: 'Banco de horas ' + (neg ? '−' : '+') + m[2] + ' em ' + comp.slice(5) + '/' + comp.slice(0, 4) };
    }
    if ((m = t.match(/^peso\s*[:=]?\s*(\d+(?:[.,]\d+)?)/)) || (m = t.match(/\b(?:pesei|pesando)\s*(\d+(?:[.,]\d+)?)/))) return { acao: 'medida', Tipo: 'peso', Valor: U.num(m[1]), Data: data, resumo: 'Peso ' + m[1] + ' kg' };
    if ((m = t.match(/\bdormi\s*(\d{1,2})(?:h|:)?(\d{2})?/))) { const h = Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0); return { acao: 'medida', Tipo: 'sono', Valor: Math.round(h * 100) / 100, Data: data, resumo: 'Sono ' + U.fmtMin(h * 60) + ' h' }; }
    if ((m = t.match(/\b(?:bebi|tomei)\s*(\d+(?:[.,]\d+)?)\s*(l|litro|litros|ml)\b(?!.*(suco|refri|cafe|cerveja|leite))|agua\s*(\d+(?:[.,]\d+)?)\s*(l|ml)/))) {
      const q = U.num(m[1] || m[3]); const un = m[2] || m[4];
      return { acao: 'medida', Tipo: 'agua', Valor: un === 'ml' ? q / 1000 : q, Data: data, resumo: 'Água ' + (un === 'ml' ? q / 1000 : q) + ' L' };
    }
    if ((m = t.match(/\b(?:treinei|academia|corri|caminhei)\b.*?(\d+)\s*(min|minutos|h)\b/))) return { acao: 'medida', Tipo: 'treino', Valor: m[2] === 'h' ? Number(m[1]) * 60 : Number(m[1]), Data: data, resumo: 'Treino ' + m[1] + ' ' + m[2] };
    // casa: "acabou o leite", "abri o shampoo"
    const nomeCasa = s => s.replace(/\b(hoje|ontem|anteontem)\b/gi, '').replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, '').replace(/^(o|a|os|as|um|uma|meu|minha)\s+/i, '').replace(/\s+/g, ' ').trim();
    if ((m = t.match(/^(acabou|acabaram|terminou|terminaram)\s+(.+)$/))) return { acao: 'casa', Tipo: 'acabou', Nome: nomeCasa(bruto.replace(/^\S+\s+/, '')), Data: data, resumo: 'Acabou' };
    if ((m = t.match(/^(abri|comecei a usar)\s+(.+)$/))) return { acao: 'casa', Tipo: 'abriu', Nome: nomeCasa(bruto.replace(/^(abri|comecei a usar)\s+/i, '')), Data: data, resumo: 'Abriu' };
    // guarda-roupa: "não sei o que vestir", "look trabalho", "look trabalho sem:id1,id2", "usei look id1,id2"
    if ((m = t.match(/^usei look\s+([\w|,.-]+)$/))) return { acao: 'usarLook', ids: bruto.replace(/^usei look\s+/i, '').split(',').filter(Boolean), resumo: 'Look usado' };
    if ((m = t.match(/^look(?:\s+([a-z]+))?(?:\s+sem:([\w|,.-]+))?$/)) || /(o que|que roupa).*(vestir|visto|usar hoje)|\bnao sei o que (vestir|usar)\b|\bmonta\w* (um )?look\b|\bme (ajuda|ajude) a (me )?vestir\b/.test(t)) {
      const oc = (m && m[1]) || ((t.match(/\b(trabalho|trabalhar|festa|academia|treino|encontro|date|casa|passeio|shopping|balada|casamento|igreja|praia)\b/) || [])[1] || '');
      const mapa = { trabalhar: 'trabalho', festa: 'social', casamento: 'social', balada: 'social', igreja: 'social', academia: 'esporte', treino: 'esporte', date: 'encontro', passeio: 'casual', shopping: 'casual', praia: 'casual' };
      const evitar = m && m[2] ? bruto.slice(bruto.toLowerCase().indexOf('sem:') + 4).split(',').filter(Boolean) : [];
      const ocasiao = mapa[oc] || oc;
      return { acao: 'look', ocasiao: ['trabalho', 'casual', 'social', 'encontro', 'esporte', 'casa'].indexOf(ocasiao) >= 0 ? ocasiao : '', evitar, resumo: 'Look' };
    }
    if (/^(rodizio|tenho rodizio|e rodizio|hoje e rodizio|meu rodizio)\b/.test(t)) return { acao: 'rodizio', resumo: 'Rodízio' };
    // verbo no passado = hábito feito ("li hoje", "meditei", "estudei ontem")
    const PASSADO = { li: 'ler', meditei: 'medit', estudei: 'estud', corri: 'corr', caminhei: 'caminh', treinei: 'trein', alonguei: 'along', escrevi: 'escrev' };
    if ((m = t.match(/^(li|meditei|estudei|corri|caminhei|treinei|alonguei|escrevi)\b(?!.*\d+\s*(min|minutos|h)\b)/))) return { acao: 'habito', Nome: PASSADO[m[1]], Data: data, resumo: 'Hábito: ' + m[1] };
    if ((m = t.match(/^(fiz|feito|marcar|cumpri)\s+(.+)$/))) return { acao: 'habito', Nome: m[2].replace(/\b(hoje|ontem)\b/g, '').trim(), Data: data, resumo: 'Hábito: ' + m[2] };
    if (/^(paguei|pago|quitei)\b/.test(t) && v) {
      const desc = semValor(t.replace(/^(paguei|pago|quitei)\b/, ''));
      return { acao: 'pagar', Valor: v, Descricao: desc, Data: data, Categoria: Vida.categoria(desc), resumo: 'Pagamento de ' + U.brl(v) + (desc ? ' — ' + desc : '') };
    }
    if (/^(gastei|gasto|comprei|torrei)\b/.test(t) && v) {
      const desc = semValor(t.replace(/^(gastei|gasto|comprei|torrei)\b/, ''));
      return { acao: 'gasto', Valor: v, Descricao: desc || 'Gasto', Data: data, Categoria: Vida.categoria(desc), resumo: 'Gasto de ' + U.brl(v) + (desc ? ' — ' + desc : '') };
    }
    if (/^(recebi|ganhei|caiu)\b/.test(t) && v) {
      const desc = semValor(t.replace(/^(recebi|ganhei|caiu)\b/, ''));
      return { acao: 'receita', Valor: v, Descricao: desc || 'Receita', Data: data, resumo: 'Receita de ' + U.brl(v) + (desc ? ' — ' + desc : '') };
    }
    if (/^(conta|boleto|vence|vencimento)\b/.test(t) && v) {
      const desc = semValor(t.replace(/^(conta|boleto|vence|vencimento)\b/, ''));
      return { acao: 'conta', Valor: v, Descricao: desc || 'Conta', Vencimento: Vida.data(t, hoje) || hoje, Categoria: Vida.categoria(desc), resumo: 'Conta de ' + U.brl(v) + ' para ' + (Vida.data(t, hoje) || hoje).split('-').reverse().slice(0, 2).join('/') };
    }
    if ((m = t.match(/^(comprar|comprar:|lista)\s+(.+)$/))) {
      const itens = bruto.replace(/^(comprar|lista)\s*:?\s*/i, '').split(/\s*(?:,|\be\b|;)\s*/).map(s => s.trim()).filter(Boolean);
      return { acao: 'compras', Itens: itens, resumo: itens.length + ' item(ns) na lista de compras' };
    }
    if ((m = t.match(/^(lembrar|lembra|lembrete|tarefa|fazer|todo)\s*(de|:)?\s*(.+)$/))) {
      const titulo = bruto.replace(/^(lembrar|lembra|lembrete|tarefa|fazer|todo)\s*(de|:)?\s*/i, '')
        .replace(/\b(hoje|amanh[ãa]|depois de amanh[ãa]|ontem|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo)(-feira)?\b/gi, '').replace(/\bdia \d{1,2}\b/gi, '').replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, '').replace(/\s+/g, ' ').trim();
      return { acao: 'tarefa', Titulo: titulo, Data: Vida.data(t, hoje) || '', resumo: 'Tarefa: ' + titulo };
    }
    return null;
  }
};
