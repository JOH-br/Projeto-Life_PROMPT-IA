/**
 * 23_Extras.js — regras puras das funções que estavam em "ideias para depois".
 *
 *   Extrato         lê o extrato do banco (OFX ou CSV) e sugere o que cada linha é
 *   Cartao          em que fatura cai cada compra (fechamento/vencimento, parcelas)
 *   Orcamento       limite por categoria no mês
 *   Espelho         lê o espelho de ponto (texto do PDF ou CSV) → linhas do importador de ponto
 *   NotaCorretagem  lê a nota de corretagem (padrão SINACOR)
 *   IrMensal        apuração mensal do IR de renda variável (ações, ETF, BDR, FII, cripto)
 *   Rebalancear     distribui o aporte pela alocação-alvo
 *   Comparar        dois ativos lado a lado
 *   SonoTurno       sono × turno da noite
 *   Precos          histórico de preços da lista de compras
 *   Remedios        doses do dia
 *   Bot             comandos do Telegram
 */

const Extrato = {
  /** Número em qualquer formato de banco: "1.234,56", "-12.50", "(10,00)", "R$ 5,00 D". */
  num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let t = String(v === null || v === undefined ? '' : v).trim();
    if (!t || !/\d/.test(t)) return null;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (/\d\s*D$/i.test(t)) { neg = true; t = t.replace(/\s*D$/i, ''); } else t = t.replace(/(\d)\s*C$/i, '$1');
    if (t.indexOf('-') >= 0) neg = !neg;
    t = t.replace(/[^\d.,]/g, '');
    const lc = t.lastIndexOf(','), lp = t.lastIndexOf('.');
    if (lc >= 0 && lp >= 0) t = lc > lp ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else if (lc >= 0) t = /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
    else if (lp >= 0 && (/\.\d{3}$/.test(t) && !/\.\d{1,2}$/.test(t)) && (t.match(/\./g) || []).length >= 1 && t.length > 4) t = t.replace(/\./g, '');
    const n = parseFloat(t);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  },

  /** Data em "20261226", "2026-12-26", "26/12/2026", "26/12/26" ou "26/12" (com o ano padrão). */
  data(v, anoPadrao) {
    const t = String(v || '').trim();
    let m = t.match(/^(\d{4})(\d{2})(\d{2})/);
    let a, mes, d;
    if (m) { a = m[1]; mes = m[2]; d = m[3]; } else if ((m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) { a = m[1]; mes = m[2]; d = m[3]; } else if ((m = t.match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/))) {
      d = m[1]; mes = m[2]; a = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : anoPadrao;
    } else return null;
    if (!a) return null;
    const mi = Number(mes), di = Number(d);
    if (mi < 1 || mi > 12 || di < 1 || di > 31) return null;
    return a + '-' + U.pad(mi) + '-' + U.pad(di);
  },

  limpar(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 90); },

  hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  },

  lerOfx(txt) {
    const out = [];
    String(txt).split(/<STMTTRN>/i).slice(1).forEach(b => {
      const tag = n => { const m = b.match(new RegExp('<' + n + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
      const valor = Extrato.num(tag('TRNAMT'));
      const data = Extrato.data(tag('DTPOSTED'));
      if (valor === null || !data) return;
      out.push({ data, valor: U.round2(valor), descricao: Extrato.limpar(tag('MEMO') || tag('NAME') || tag('TRNTYPE')), ref: tag('FITID') });
    });
    return out;
  },

  /** Linhas de um CSV (separador ; , ou tab, aspas). */
  linhasCsv(txt) {
    const linhas = String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    const amostra = linhas.slice(0, 6).join('\n');
    const cnt = c => amostra.split(c).length - 1;
    const sep = [';', '\t', ','].sort((a, b) => cnt(b) - cnt(a))[0];
    const parse = l => {
      const r = [];
      let cur = '', q = false;
      for (let i = 0; i < l.length; i++) {
        const ch = l[i];
        if (q) { if (ch === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === sep) { r.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      r.push(cur.trim());
      return r;
    };
    return linhas.map(parse);
  },

  lerCsv(txt, opts) {
    opts = opts || {};
    const rows = Extrato.linhasCsv(txt);
    let hi = -1, col = null;
    for (let i = 0; i < Math.min(rows.length, 15) && hi < 0; i++) {
      const h = rows[i].map(c => U.fold(c));
      const ach = re => h.findIndex(c => re.test(c));
      const d = ach(/^(data|date|dt)\b/);
      const v = ach(/^(valor|amount|value|quantia|montante)\b/);
      const cr = ach(/^(credito|entradas?)\b/), db = ach(/^(debito|saidas?)\b/);
      if (d >= 0 && (v >= 0 || cr >= 0 || db >= 0)) {
        hi = i;
        col = {
          d, v, cr, db,
          desc: ach(/descri|histor|^title|titulo|lancamento|memo|estabelec|detalhe|^nome/),
          id: ach(/^(identificador|id|fitid|documento|doc)\b/),
          cartao: h.indexOf('title') >= 0 && h.indexOf('amount') >= 0
        };
      }
    }
    const inverter = !!opts.inverter || !!(col && col.cartao);
    const out = [];
    rows.slice(hi + 1).forEach(r => {
      let data, valor, descricao, ref = '';
      if (col) {
        data = Extrato.data(r[col.d], opts.ano);
        if (col.v >= 0) valor = Extrato.num(r[col.v]);
        else {
          const c = col.cr >= 0 ? Extrato.num(r[col.cr]) : null, dd = col.db >= 0 ? Extrato.num(r[col.db]) : null;
          valor = c === null && dd === null ? null : (Math.abs(c || 0) - Math.abs(dd || 0));
        }
        descricao = col.desc >= 0 ? r[col.desc] : r.filter((x, k) => k !== col.d && k !== col.v && Extrato.num(x) === null).join(' ');
        if (col.id >= 0) ref = r[col.id] || '';
      } else {
        // sem cabeçalho: a 1ª célula com data, a última com número, a maior com texto
        const di = r.findIndex(x => Extrato.data(x, opts.ano) && /[/-]/.test(x));
        if (di < 0) return;
        data = Extrato.data(r[di], opts.ano);
        let vi = -1;
        r.forEach((x, k) => { if (k !== di && /\d[.,]\d{2}\b/.test(x) && Extrato.num(x) !== null) vi = k; });
        if (vi < 0) return;
        valor = Extrato.num(r[vi]);
        descricao = r.filter((x, k) => k !== di && k !== vi && Extrato.num(x) === null).sort((a, b) => b.length - a.length)[0] || '';
      }
      if (!data || valor === null || valor === 0) return;
      if (inverter) valor = -valor;
      out.push({ data, valor: U.round2(valor), descricao: Extrato.limpar(descricao), ref: String(ref).trim() });
    });
    return out;
  },

  /** OFX ou CSV → [{data, valor (+ entrou / − saiu), descricao, ref}] com ref estável para não importar duas vezes. */
  ler(txt, opts) {
    const s = String(txt || '');
    const linhas = /<STMTTRN>/i.test(s) ? Extrato.lerOfx(s) : Extrato.lerCsv(s, opts);
    const vistos = {};
    return linhas.map(l => {
      if (l.ref) return l;
      const k = l.data + '|' + l.valor.toFixed(2) + '|' + U.fold(l.descricao);
      vistos[k] = (vistos[k] || 0) + 1;
      return Object.assign({}, l, { ref: 'h' + Extrato.hash(k + '#' + vistos[k]) });
    }).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  },

  /**
   * O que fazer com cada linha: pagar uma conta em aberto de mesmo valor (±7 dias), receber uma receita prevista,
   * lançar gasto/receita — ou ignorar se já foi importada.
   * ctx: { contas: enriquecidas não pagas, receitas: não recebidas, refs: {ref: true}, categoria: fn }
   */
  sugerir(linhas, ctx) {
    const usadas = {};
    const perto = (a, b) => a && Math.abs(U.diffDays(a, b)) <= 7;
    return linhas.map(l => {
      const o = Object.assign({}, l);
      if (ctx.refs[l.ref]) { o.acao = 'ignorar'; o.duplicada = true; return o; }
      const par = (ctx.parecidos || []).find(x => !usadas['p' + x.id] && Bancos.parecido(x, l));
      if (par) { usadas['p' + par.id] = 1; o.acao = 'ignorar'; o.duplicada = true; o.parecido = par.descricao; return o; }
      if (l.valor < 0) {
        const c = (ctx.contas || []).find(x => !usadas[x.ID] && Math.abs(U.num(x.restante) + l.valor) < 0.05 && perto(x.Vencimento, l.data));
        if (c) { usadas[c.ID] = 1; o.acao = 'pagar'; o.contaId = c.ID; o.contaNome = c.Descricao; return o; }
        o.acao = 'gasto'; o.categoria = ctx.categoria ? ctx.categoria(l.descricao) : 'Outros';
        return o;
      }
      const r = (ctx.receitas || []).find(x => !usadas[x.ID] && Math.abs(U.num(x.Previsto) - U.num(x.Recebido) - l.valor) < 0.05 && perto(x.Data, l.data));
      if (r) { usadas[r.ID] = 1; o.acao = 'receber'; o.receitaId = r.ID; o.receitaNome = r.Descricao; return o; }
      o.acao = 'receita';
      return o;
    });
  }
};

const Cartao = {
  /** Competência (mês do vencimento) da fatura de uma compra. Comprou no dia do fechamento ou depois → próxima. */
  faturaDe(data, fechamento, vencimento) {
    const dia = Number(String(data).slice(8, 10));
    let compFech = String(data).slice(0, 7);
    if (dia >= U.num(fechamento)) compFech = U.addMonths(compFech, 1);
    return U.num(vencimento) > U.num(fechamento) ? compFech : U.addMonths(compFech, 1);
  },
  vencimentoEm(comp, dia) { return U.dateInComp(comp, U.clamp(U.num(dia) || 10, 1, 31)); },
  fechamentoEm(compVenc, fechamento, vencimento) {
    const compFech = U.num(vencimento) > U.num(fechamento) ? compVenc : U.addMonths(compVenc, -1);
    return U.dateInComp(compFech, U.clamp(U.num(fechamento) || 1, 1, 31));
  },

  /** { comp: { total, itens: [{gastoId, descricao, categoria, data, parcela, valor}] } } — parcelas com o centavo que sobra na última. */
  faturas(cartao, gastos) {
    const out = {};
    gastos.filter(g => g.CartaoID === cartao.ID).forEach(g => {
      const n = Math.max(1, Math.round(U.num(g.Parcelas) || 1));
      const total = U.round2(U.num(g.Valor));
      const base = Math.floor(total / n * 100) / 100;
      const comp0 = Cartao.faturaDe(g.Data, cartao.Fechamento, cartao.Vencimento);
      for (let k = 0; k < n; k++) {
        const comp = U.addMonths(comp0, k);
        const valor = k === n - 1 ? U.round2(total - base * (n - 1)) : base;
        if (!out[comp]) out[comp] = { total: 0, itens: [] };
        out[comp].itens.push({ gastoId: g.ID, descricao: g.Descricao, categoria: g.Categoria, data: g.Data, parcela: n > 1 ? (k + 1) + '/' + n : '', valor });
        out[comp].total = U.round2(out[comp].total + valor);
      }
    });
    return out;
  }
};

const Orcamento = {
  /** Gasto do mês por categoria: contas do mês (menos as faturas de cartão) + gastos do dia a dia (inclusive os do cartão). */
  gastoPorCategoria(comp, contas, gastos) {
    const out = {};
    contas.filter(c => c.Competencia === comp && String(c.RecorrenciaID || '').indexOf('cc:') !== 0)
      .forEach(c => { const k = c.Categoria || 'Outros'; out[k] = U.round2((out[k] || 0) + U.num(c.Valor)); });
    gastos.filter(g => U.comp(g.Data) === comp).forEach(g => { const k = g.Categoria || 'Outros'; out[k] = U.round2((out[k] || 0) + U.num(g.Valor)); });
    return out;
  },

  /** [{categoria, limite, gasto, resta, pct, mesPct, nivel}] — nivel: estourou (≥100%) · alerta (≥80%) · ritmo (acima do ritmo do mês) · ok. */
  status(limites, gastoCat, hoje, comp) {
    const dias = U.daysInMonth(comp);
    const mesPct = comp < U.comp(hoje) ? 100 : comp > U.comp(hoje) ? 0 : Number(hoje.slice(8, 10)) / dias * 100;
    return Object.keys(limites || {}).filter(k => U.num(limites[k]) > 0).map(k => {
      const limite = U.num(limites[k]), gasto = U.round2(gastoCat[k] || 0);
      const pct = Math.round(gasto / limite * 1000) / 10;
      const nivel = pct >= 100 ? 'estourou' : pct >= 80 ? 'alerta' : (pct > mesPct + 15 && mesPct < 100) ? 'ritmo' : 'ok';
      return { categoria: k, limite, gasto, resta: U.round2(limite - gasto), pct, mesPct: Math.round(mesPct), nivel };
    }).sort((a, b) => b.pct - a.pct);
  }
};

const Espelho = {
  /**
   * Texto do espelho (copiado do PDF ou CSV) → [{data, tipo, marcacoes, linha}].
   * Cada linha com uma data e batidas (hh:mm) vira um dia; folga/feriado/atestado/férias/falta pelo texto.
   * Sem ano na data: usa o ano de "hoje" (ou o anterior, se a data cair no futuro).
   */
  ler(texto, hoje) {
    const ano = Number(String(hoje).slice(0, 4));
    const out = [], vistos = {};
    String(texto || '').split(/\r?\n/).forEach(l => {
      const s = U.fold(l);
      const m = s.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
      if (!m) return;
      let data = Extrato.data(m[0], String(ano));
      if (!data) return;
      if (!m[3] && data > hoje) data = (ano - 1) + data.slice(4);
      if (vistos[data]) return;
      const resto = s.slice(m.index + m[0].length);
      let horas = (resto.match(/\b([01]?\d|2[0-3])[:h]([0-5]\d)\b/g) || []).map(h => { const [a, b] = h.split(/[:h]/); return U.pad(Number(a)) + ':' + b; });
      if (horas.length > 6) horas = horas.slice(0, 6);
      if (horas.length > 2 && horas.length % 2 === 1) horas = horas.slice(0, -1);   // a última costuma ser o total do dia
      let tipo = 'normal';
      if (/feriado/.test(resto)) tipo = 'feriado';
      else if (/ferias/.test(resto)) tipo = 'ferias';
      else if (/atestado|licenca|medic/.test(resto)) tipo = 'atestado';
      else if (/\bfalta\b/.test(resto)) tipo = 'falta';
      else if (/abon/.test(resto)) tipo = 'abono';
      else if (/compens/.test(resto)) tipo = 'compensado';
      else if (/folga|\bdsr\b|descanso/.test(resto)) tipo = 'folga';
      if (!horas.length && tipo === 'normal') return;     // cabeçalho, totais…
      if (tipo !== 'normal' && tipo !== 'compensado' && tipo !== 'feriado' && tipo !== 'folga') horas = [];
      vistos[data] = 1;
      const br = data.split('-').reverse().join('/');
      out.push({ data, tipo, marcacoes: horas, linha: br + (tipo !== 'normal' ? ' ' + tipo : '') + (horas.length ? ' ' + horas.join(' ') : '') });
    });
    return out.sort((a, b) => (a.data < b.data ? -1 : 1));
  }
};

const NotaCorretagem = {
  /**
   * Texto da nota (copiado do PDF) → { data, operacoes: [{tipo, ticker, especificacao, quantidade, preco, total, taxas}], taxas }.
   * Linhas no padrão "1-BOVESPA C VISTA PETR4 PN 100 38,50 3.850,00 D". As taxas da nota são rateadas pelo valor.
   */
  ler(texto) {
    const t = String(texto || '');
    const f = U.fold(t);
    const dm = f.match(/data (do )?pregao[^\d]{0,40}(\d{2}\/\d{2}\/\d{4})/) || f.match(/(\d{2}\/\d{2}\/\d{4})/);
    const data = dm ? U.toIso(dm[dm.length - 1]) : '';
    const ops = [];
    t.split(/\r?\n/).forEach(l => {
      const s = l.replace(/\s+/g, ' ').trim();
      const m = s.match(/\b([CV])\s+(VISTA|FRACIONARIO|FRACIONÁRIO|OPCAO DE COMPRA|OPCAO DE VENDA|TERMO)\s+(.*?)\s+(\d[\d.]*)\s+(\d[\d.]*,\d{2,})\s+(\d[\d.]*,\d{2})\s*([DC])?\s*$/i);
      if (!m) return;
      const esp = m[3].replace(/#|\bD\b$/g, '').trim();
      const tk = esp.match(/\b([A-Z]{4}\d{1,2})F?\b/);
      ops.push({
        tipo: m[1].toUpperCase() === 'C' ? 'compra' : 'venda', ticker: tk ? tk[1] : '', especificacao: esp,
        quantidade: Extrato.num(m[4].replace(/\./g, '')), preco: Extrato.num(m[5]), total: Extrato.num(m[6])
      });
    });
    const valorDe = re => { const m = f.match(re); return m ? Math.abs(Extrato.num(m[m.length - 1]) || 0) : 0; };
    let taxas = valorDe(/total (de )?custos ?\/ ?despesas[^\d-]{0,20}(-?[\d.]+,\d{2})/);
    if (!taxas) {
      taxas = ['taxa de liquidacao', 'taxa de registro', 'emolumentos', 'taxa de termo', 'taxa ana', 'corretagem', 'taxa operacional', 'iss', 'impostos']
        .reduce((s, n) => s + valorDe(new RegExp('\\b' + n + '\\b[^\\d\\n]{0,20}(-?[\\d.]+,\\d{2})')), 0);
    }
    const bruto = ops.reduce((s, o) => s + o.total, 0);
    ops.forEach(o => { o.taxas = bruto ? U.round2(taxas * o.total / bruto) : 0; });
    return { data, operacoes: ops, taxas: U.round2(taxas) };
  }
};

/** Grupos de apuração: ações, ETF e BDR compensam prejuízo entre si; FII só com FII; cripto não compensa. */
const IR_GRUPOS = {
  acao: 'comum', etf: 'comum', bdr: 'comum', fii: 'fii', cripto: 'cripto'
};

const IrMensal = {
  /** Último dia útil (seg–sex) do mês. */
  ultimoDiaUtil(comp) {
    let d = U.dateInComp(comp, 31);
    while (U.weekday(d) === 0 || U.weekday(d) === 6) d = U.addDays(d, -1);
    return d;
  },

  /**
   * Apuração mês a mês pelo preço médio (taxas entram no custo e saem da venda).
   *  · Ações: vendas até R$ 20 mil no mês → lucro isento (prejuízo continua compensável). 15%.
   *  · ETF e BDR: 15% sem isenção. FII: 20% sem isenção. Ações + ETF + BDR compensam prejuízo entre si.
   *  · Cripto: vendas até R$ 35 mil no mês → isento; acima, 15% sobre o ganho (sem compensar prejuízo).
   *  · IRRF "dedo-duro" de 0,005% sobre as vendas é abatido. DARF abaixo de R$ 10 acumula para o mês seguinte.
   *  · Day trade (compra e venda do mesmo ativo no mesmo dia) é sinalizado, não apurado.
   */
  apurar(ativos, movimentos) {
    const porId = {};
    ativos.forEach(a => { porId[a.ID] = a; });
    const pos = {};
    const meses = {};
    const dias = {};
    const movs = movimentos.filter(m => (m.Tipo === 'compra' || m.Tipo === 'venda') && porId[m.AtivoID] && IR_GRUPOS[porId[m.AtivoID].Classe])
      .slice().sort((a, b) => (a.Data < b.Data ? -1 : a.Data > b.Data ? 1 : (a.Tipo === 'compra' ? -1 : 1)));
    movs.forEach(m => {
      const a = porId[m.AtivoID];
      const p = pos[a.ID] || (pos[a.ID] = { qtd: 0, custo: 0 });
      const k = a.ID + '|' + m.Data;
      dias[k] = (dias[k] || '') + m.Tipo[0];
      const q = U.num(m.Quantidade), preco = U.num(m.Preco), tx = U.num(m.Taxas);
      if (m.Tipo === 'compra') { p.qtd += q; p.custo += q * preco + tx; return; }
      const pm = p.qtd > 0 ? p.custo / p.qtd : 0;
      const qv = Math.min(q, p.qtd || q);
      const venda = q * preco;
      const lucro = venda - tx - pm * qv;
      p.custo -= pm * qv; p.qtd -= qv;
      if (p.qtd < 1e-9) { p.qtd = 0; p.custo = 0; }
      const comp = U.comp(m.Data);
      const mes = meses[comp] || (meses[comp] = { comp, classes: {}, daytrade: [] });
      const c = mes.classes[a.Classe] || (mes.classes[a.Classe] = { vendas: 0, lucro: 0, ativos: [] });
      c.vendas += venda; c.lucro += lucro;
      if (c.ativos.indexOf(a.Ticker) < 0) c.ativos.push(a.Ticker);
      if (/c/.test(dias[k]) && /v/.test(dias[k]) && mes.daytrade.indexOf(a.Ticker) < 0) mes.daytrade.push(a.Ticker);
    });
    let prejComum = 0, prejFii = 0, acumulado = 0;
    const lista = Object.keys(meses).sort().map(comp => {
      const m = meses[comp], c = m.classes;
      const g = n => c[n] || { vendas: 0, lucro: 0 };
      const vendasAcoes = g('acao').vendas;
      const isentoAcoes = vendasAcoes > 0 && vendasAcoes <= 20000;
      const lucroAcaoConta = isentoAcoes && g('acao').lucro > 0 ? 0 : g('acao').lucro;
      const lucroComum = lucroAcaoConta + g('etf').lucro + g('bdr').lucro;
      let baseComum = 0, compensadoComum = 0;
      if (lucroComum < 0) prejComum += -lucroComum;
      else { compensadoComum = Math.min(prejComum, lucroComum); prejComum -= compensadoComum; baseComum = lucroComum - compensadoComum; }
      let baseFii = 0, compensadoFii = 0;
      if (g('fii').lucro < 0) prejFii += -g('fii').lucro;
      else { compensadoFii = Math.min(prejFii, g('fii').lucro); prejFii -= compensadoFii; baseFii = g('fii').lucro - compensadoFii; }
      const isentoCripto = g('cripto').vendas <= 35000;
      const baseCripto = !isentoCripto && g('cripto').lucro > 0 ? g('cripto').lucro : 0;
      const irrf = (isentoAcoes ? 0 : vendasAcoes) * 0.00005 + (g('etf').vendas + g('bdr').vendas + g('fii').vendas) * 0.00005;
      const impostoComum = baseComum * 0.15, impostoFii = baseFii * 0.20, impostoCripto = baseCripto * 0.15;
      const devidoB3 = Math.max(0, impostoComum + impostoFii - irrf);
      let darf = devidoB3 + acumulado;
      let acumulaProximo = 0;
      if (darf > 0 && darf < 10) { acumulaProximo = darf; darf = 0; }
      acumulado = acumulaProximo;
      const proxComp = U.addMonths(comp, 1);
      return {
        comp, classes: Object.keys(c).map(k => ({ classe: k, nome: (CLASSES_INV[k] || {}).nome || k, vendas: U.round2(c[k].vendas), lucro: U.round2(c[k].lucro), ativos: c[k].ativos })),
        vendasAcoes: U.round2(vendasAcoes), isentoAcoes, lucroIsento: isentoAcoes && g('acao').lucro > 0 ? U.round2(g('acao').lucro) : 0,
        baseComum: U.round2(baseComum), compensadoComum: U.round2(compensadoComum), impostoComum: U.round2(impostoComum),
        baseFii: U.round2(baseFii), compensadoFii: U.round2(compensadoFii), impostoFii: U.round2(impostoFii),
        irrf: U.round2(irrf), darf: U.round2(darf), darfCodigo: '6015', acumulado: U.round2(acumulaProximo), vencimento: IrMensal.ultimoDiaUtil(proxComp),
        cripto: { vendas: U.round2(g('cripto').vendas), lucro: U.round2(g('cripto').lucro), isento: isentoCripto, imposto: U.round2(impostoCripto), codigo: '4600', vencimento: IrMensal.ultimoDiaUtil(proxComp) },
        prejuizoComum: U.round2(prejComum), prejuizoFii: U.round2(prejFii), daytrade: m.daytrade
      };
    });
    return { meses: lista.reverse(), prejuizoComum: U.round2(prejComum), prejuizoFii: U.round2(prejFii) };
  }
};

const Rebalancear = {
  /**
   * alocacao: [{classe, valor}] · alvo: {classe: %} · aporte: R$.
   * O aporte vai para o que está abaixo do alvo, na proporção do que falta (sem vender nada);
   * se sobrar, segue a proporção do alvo. "Ajuste" mostra quanto comprar/vender para chegar exatamente ao alvo.
   */
  calcular(alocacao, alvo, aporte) {
    aporte = Math.max(0, U.num(aporte));
    const val = {};
    alocacao.forEach(a => { val[a.classe] = (val[a.classe] || 0) + U.num(a.valor); });
    Object.keys(alvo || {}).forEach(k => { if (val[k] === undefined) val[k] = 0; });
    const total = Object.keys(val).reduce((s, k) => s + val[k], 0);
    const novoTotal = total + aporte;
    const linhas = Object.keys(val).map(k => {
      const alvoPct = U.num((alvo || {})[k]);
      const ideal = novoTotal * alvoPct / 100;
      return { classe: k, valor: U.round2(val[k]), pct: total ? val[k] / total * 100 : 0, alvoPct, ideal, falta: Math.max(0, ideal - val[k]) };
    });
    const somaFalta = linhas.reduce((s, l) => s + l.falta, 0);
    const somaAlvo = linhas.reduce((s, l) => s + l.alvoPct, 0) || 1;
    linhas.forEach(l => {
      let ap;
      if (somaFalta <= 0) ap = aporte * l.alvoPct / somaAlvo;
      else if (somaFalta <= aporte) ap = l.falta + (aporte - somaFalta) * l.alvoPct / somaAlvo;
      else ap = aporte * l.falta / somaFalta;
      l.aporte = U.round2(ap);
      l.depoisPct = novoTotal ? (l.valor + ap) / novoTotal * 100 : 0;
      l.ajuste = U.round2(total * l.alvoPct / 100 - l.valor);
      l.desvio = l.pct - l.alvoPct;
      l.ideal = U.round2(l.ideal); l.falta = U.round2(l.falta);
    });
    const desvioMax = linhas.reduce((m, l) => Math.max(m, Math.abs(l.desvio)), 0);
    return { total: U.round2(total), aporte, linhas: linhas.sort((a, b) => b.alvoPct - a.alvoPct || b.valor - a.valor), desvioMax, somaAlvo: Math.round(somaAlvo * 10) / 10, precisaRebalancear: desvioMax >= 5 };
  }
};

const Comparar = {
  /** Datas em comum das duas séries ({datas, c}). */
  alinhar(a, b) {
    const mb = {};
    b.datas.forEach((d, i) => { mb[d] = b.c[i]; });
    const out = { datas: [], a: [], b: [] };
    a.datas.forEach((d, i) => { if (mb[d] !== undefined && a.c[i] > 0 && mb[d] > 0) { out.datas.push(d); out.a.push(a.c[i]); out.b.push(mb[d]); } });
    return out;
  },
  metricas(c, cdiAnualPct) {
    const r = Quant.logRet(c);
    const vol = Quant.std(r) * Math.sqrt(252) * 100;
    const ret = (c[c.length - 1] / c[0] - 1) * 100;
    const anos = c.length / 252;
    const anual = anos > 0 ? (Math.pow(c[c.length - 1] / c[0], 1 / anos) - 1) * 100 : ret;
    const dd = Quant.drawdown(c);
    const sharpe = vol > 0 ? (anual - U.num(cdiAnualPct)) / vol : null;
    return { retornoPct: ret, anualPct: anual, volPct: vol, drawdownPct: dd.maximo * 100, drawdownAtualPct: dd.atual * 100, sharpe, r12m: c.length > 252 ? (c[c.length - 1] / c[c.length - 253] - 1) * 100 : null };
  },
  calcular(sa, sb, nomes, cdiAnualPct) {
    const al = Comparar.alinhar(sa, sb);
    if (al.datas.length < 30) throw new Error('Pouco histórico em comum entre os dois ativos.');
    const a = Comparar.metricas(al.a, cdiAnualPct), b = Comparar.metricas(al.b, cdiAnualPct);
    const cb = Quant.correlacaoBeta(Quant.logRet(al.b), Quant.logRet(al.a));
    const passo = Math.max(1, Math.ceil(al.datas.length / 260));
    const datas = [], ia = [], ib = [];
    for (let i = 0; i < al.datas.length; i += passo) { datas.push(al.datas[i]); ia.push(al.a[i] / al.a[0] * 100); ib.push(al.b[i] / al.b[0] * 100); }
    if (datas[datas.length - 1] !== al.datas[al.datas.length - 1]) { const n = al.datas.length - 1; datas.push(al.datas[n]); ia.push(al.a[n] / al.a[0] * 100); ib.push(al.b[n] / al.b[0] * 100); }
    const crit = [
      ['Rendeu mais no período', a.retornoPct, b.retornoPct, true],
      ['Oscila menos (volatilidade)', a.volPct, b.volPct, false],
      ['Caiu menos na pior fase', a.drawdownPct, b.drawdownPct, false],
      ['Mais retorno por risco (Sharpe)', a.sharpe === null ? -99 : a.sharpe, b.sharpe === null ? -99 : b.sharpe, true]
    ].map(([nome, va, vb, maior]) => ({ nome, vencedor: va === vb ? '' : ((va > vb) === maior ? 'a' : 'b') }));
    const pa = crit.filter(c => c.vencedor === 'a').length, pb = crit.filter(c => c.vencedor === 'b').length;
    const corr = cb ? cb.correlacao : null;
    const leitura = [
      nomes[pa >= pb ? 0 : 1] + ' leva ' + Math.max(pa, pb) + ' de 4 critérios no período (' + al.datas[0].split('-').reverse().join('/') + ' a hoje).',
      corr === null ? '' : corr > 0.7 ? 'Andam muito juntos (correlação ' + corr.toFixed(2).replace('.', ',') + '): ter os dois diversifica pouco.' : corr < 0.3 ? 'Andam pouco juntos (correlação ' + corr.toFixed(2).replace('.', ',') + '): combinar os dois reduz o risco da carteira.' : 'Correlação moderada (' + corr.toFixed(2).replace('.', ',') + ').',
      'Passado não garante futuro — use para entender risco, não para prever.'
    ].filter(Boolean);
    return { nomes, datas, a: ia, b: ib, ma: a, mb: b, correlacao: corr, beta: cb ? cb.beta : null, criterios: crit, placar: [pa, pb], leitura };
  }
};

const SonoTurno = {
  /**
   * sono: [{Data, Valor (h)}] · noturno: {data: minutos noturnos trabalhados no turno que começou nesse dia}.
   * O sono registrado no dia D é ligado ao turno que começou em D−1 (a noite trabalhada antes de dormir).
   */
  analisar(sono, noturno) {
    const pares = sono.filter(s => U.num(s.Valor) > 0).map(s => {
      const n = Math.max(U.num(noturno[U.addDays(s.Data, -1)]), 0);
      return { data: s.Data, horas: U.num(s.Valor), noturnoMin: n, depoisDaNoite: n >= 60 };
    });
    const media = a => a.length ? a.reduce((s, x) => s + x.horas, 0) / a.length : null;
    const noite = pares.filter(p => p.depoisDaNoite), outros = pares.filter(p => !p.depoisDaNoite);
    const mN = media(noite), mO = media(outros);
    let corr = null;
    if (pares.length >= 8) {
      const x = pares.map(p => p.noturnoMin), y = pares.map(p => p.horas);
      const mx = Quant.mean(x), my = Quant.mean(y);
      let sxy = 0, sxx = 0, syy = 0;
      x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; syy += (y[i] - my) ** 2; });
      corr = sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
    }
    const dif = mN !== null && mO !== null ? mN - mO : null;
    let leitura;
    if (pares.length < 6) leitura = 'Registre o sono por mais alguns dias (no Início: “dormi 6h30”) para comparar com o turno.';
    else if (!noite.length) leitura = 'Nenhum sono registrado depois de uma noite trabalhada no período.';
    else if (!outros.length) leitura = 'Todos os registros são depois de turno da noite — registre também os dias de folga para comparar.';
    else if (dif <= -0.5) leitura = 'Depois do turno da noite você dorme ' + U.fmtMin(Math.round(-dif * 60)) + ' a menos, em média. Vale proteger o sono do dia: quarto escuro, sem tela na saída, cochilo antes do turno.';
    else if (dif >= 0.5) leitura = 'Depois do turno da noite você dorme ' + U.fmtMin(Math.round(dif * 60)) + ' a mais, em média — provável compensação de cansaço acumulado.';
    else leitura = 'O sono depois do turno da noite é parecido com o dos outros dias (diferença de ' + U.fmtMin(Math.round(Math.abs(dif) * 60)) + ').';
    return { pares: pares.slice(-60), mediaNoite: mN, mediaOutros: mO, nNoite: noite.length, nOutros: outros.length, diferenca: dif, correlacao: corr, leitura };
  }
};

const Precos = {
  /** Nome do item sem quantidade/embalagem: "Leite integral 1L" → "leite integral". */
  chave(t) {
    return U.fold(t).replace(/\b\d+([.,]\d+)?\s*(kg|g|gr|mg|ml|l|lt|un|und|unid|pct|cx|dz)\b/g, ' ').replace(/\b(\d+x|x\d+)\b/g, ' ')
      .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  },
  /** {chave: {item, ultimo, anterior, variacaoPct, minimo, maximo, media, n, serie}} */
  resumo(regs) {
    const g = {};
    regs.slice().sort((a, b) => (a.Data < b.Data ? -1 : 1)).forEach(r => {
      const k = r.Chave || Precos.chave(r.Item);
      (g[k] = g[k] || []).push(r);
    });
    const out = {};
    Object.keys(g).forEach(k => {
      const s = g[k], ps = s.map(r => U.num(r.Preco));
      const ultimo = ps[ps.length - 1], anterior = ps.length > 1 ? ps[ps.length - 2] : null;
      out[k] = {
        item: s[s.length - 1].Item, ultimo, anterior, variacaoPct: anterior ? (ultimo / anterior - 1) * 100 : null,
        minimo: Math.min.apply(null, ps), maximo: Math.max.apply(null, ps), media: U.round2(ps.reduce((a, b) => a + b, 0) / ps.length), n: ps.length,
        serie: s.map(r => ({ data: r.Data, preco: U.num(r.Preco), local: r.Local || '' }))
      };
    });
    return out;
  }
};

const Remedios = {
  horarios(txt) {
    return String(txt || '').split(/[,;\s]+/).map(h => { const m = h.match(/^(\d{1,2})(?:[:h](\d{2}))?$/); return m ? U.pad(Number(m[1])) + ':' + (m[2] || '00') : null; }).filter(Boolean).sort();
  },
  /** Doses de hoje: [{id, nome, dose, hora, tomada, atrasada}] — tomada vem de HAB_Registros com ID "rem|id|data|hora". */
  doses(remedios, registros, hoje, agora) {
    const feitos = {};
    registros.forEach(r => { feitos[r.ID] = true; });
    const out = [];
    remedios.filter(r => !r.Feito && (!r.Data || r.Data >= hoje)).forEach(r => {
      Remedios.horarios(r.Hora).forEach(h => {
        const id = 'rem|' + r.ID + '|' + hoje + '|' + h;
        out.push({ id, remedioId: r.ID, nome: r.Titulo, dose: r.Detalhe || '', hora: h, tomada: !!feitos[id], atrasada: !feitos[id] && agora && h < agora });
      });
    });
    return out.sort((a, b) => (a.hora < b.hora ? -1 : 1));
  }
};

const Bot = {
  /** "/saldo", "/start ABC123", "gastei 20 no pão" → {cmd, args, texto} */
  comando(texto) {
    const t = String(texto || '').trim();
    const m = t.match(/^\/([a-z_]+)(?:@\w+)?\s*(.*)$/i);
    if (!m) return { cmd: '', args: '', texto: t };
    return { cmd: m[1].toLowerCase(), args: m[2].trim(), texto: t };
  },
  /** HTML seguro para o Telegram (só <b>, <i>). */
  esc(s) { return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
};

/**
 * "E se eu tivesse mantido?": carteira de mentira para ver quanto valeria hoje o que foi vendido.
 * Cada item aceita o que a pessoa lembra:
 *  - preço por ação + quantidade, ou o total pago (+ quantidade ou preço), e/ou
 *  - a data (dia, mês "03/2021" ou só o ano "2021"): sem preço, usa o fechamento daquele dia.
 * Os preços do Yahoo já vêm ajustados por desdobramento: com a data, a quantidade de hoje é a
 * comprada × os desdobramentos depois dela; sem a data, o app avisa os desdobramentos que existem.
 * Proventos (também ajustados) e "se fosse CDI" só com a data.
 */
const SimCarteira = {
  /** '2021' → 2021-01-01 · '03/2021' ou '2021-03' → 2021-03-01 · dd/mm/aaaa → iso. */
  data(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    let m = s.match(/^(\d{4})$/);
    if (m) return m[1] + '-01-01';
    m = s.match(/^(\d{1,2})[/-](\d{4})$/);
    if (m) return m[2] + '-' + ('0' + m[1]).slice(-2) + '-01';
    m = s.match(/^(\d{4})-(\d{2})$/);
    if (m) return s + '-01';
    const iso = U.toIso(s);
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : '';
  },

  /** Primeiro pregão na data ou depois (comprou em "2021" = no 1º pregão do ano). */
  pregaoDesde(serie, iso) {
    const d = (serie && serie.datas) || [];
    if (!d.length || iso < U.addDays(d[0], -7)) return null;
    let lo = 0, hi = d.length - 1;
    if (d[hi] < iso) return { data: d[hi], preco: serie.c[hi] };
    while (lo < hi) { const mid = (lo + hi) >> 1; if (d[mid] >= iso) hi = mid; else lo = mid + 1; }
    return { data: d[lo], preco: serie.c[lo] };
  },

  /** Produto dos desdobramentos/grupamentos com data em (de, ate]. */
  fatorSplits(serie, de, ate) {
    return ((serie && serie.splits) || []).filter(x => x.data > de && (!ate || x.data <= ate)).reduce((f, x) => f * x.fator, 1);
  },

  /**
   * itens: [{ id, Ticker, Qtd, PrecoPago, TotalPago, Data, TotalVenda, DataVenda }]
   * series: { TICKER: { datas, c, div, splits, preco, moeda, nome } }
   * ctx: { hoje, cdiFator(de, ate) → fator | null, fx: { USD: cotação em R$ hoje }, fxEm(moeda, iso) → cotação | null }
   */
  calcular(itens, series, ctx) {
    ctx = ctx || {};
    const hoje = ctx.hoje || Db.today();
    const r2 = U.round2;
    const linhas = (itens || []).map(it => {
      const tk = String(it.Ticker || '').toUpperCase().trim();
      const s = series[tk];
      const base = { id: it.id, Ticker: tk, Data: SimCarteira.data(it.Data), entrada: it };
      if (!s || s.erro) return Object.assign(base, { erro: (s && s.erro) || 'Sem cotação para ' + tk + '.' });
      const data = base.Data;
      const fator = data ? SimCarteira.fatorSplits(s, data, hoje) : 1;
      let preco = U.num(it.PrecoPago), qtd = U.num(it.Qtd), total = U.num(it.TotalPago), origem = 'informado';
      if (!preco && total && qtd) preco = total / qtd;
      if (!preco && data) {
        const pg = SimCarteira.pregaoDesde(s, data);
        if (pg === null) return Object.assign(base, { erro: 'Não há cotação de ' + tk + ' em ' + data.split('-').reverse().join('/') + ' (o histórico começa em ' + (s.datas[0] || '?').split('-').reverse().join('/') + ').' });
        preco = pg.preco * fator;                // preço da época (o do Yahoo é ajustado)
        origem = 'fechamento de ' + pg.data.split('-').reverse().join('/');
      }
      if (!preco) return Object.assign(base, { erro: 'Informe o preço pago, o total pago com a quantidade, ou a data.' });
      if (!qtd && total) qtd = total / preco;
      if (!qtd) return Object.assign(base, { erro: 'Informe a quantidade ou o total pago.' });
      const investido = total || qtd * preco;
      const qtdHoje = qtd * fator;
      const precoHoje = U.num(s.preco || s.c[s.c.length - 1]);
      const valorHoje = qtdHoje * precoHoje;
      const proventos = data ? (s.div || []).filter(d => d.data > data && d.data <= hoje).reduce((a, d) => a + d.valor * qtdHoje, 0) : null;
      const total1 = valorHoje + (proventos || 0);
      const dias = data ? U.diffDays(data, hoje) : null;
      const out = Object.assign(base, {
        nome: s.nome || tk, moeda: s.moeda || 'BRL', origemPreco: origem,
        qtd: Math.round(qtd * 1e6) / 1e6, qtdHoje: Math.round(qtdHoje * 1e6) / 1e6, fatorSplits: fator,
        precoCompra: Math.round(preco * 1e4) / 1e4, precoHoje: Math.round(precoHoje * 1e4) / 1e4,
        investido: r2(investido), valorHoje: r2(valorHoje), proventos: proventos === null ? null : r2(proventos),
        resultado: r2(total1 - investido), resultadoPct: investido ? (total1 / investido - 1) * 100 : 0,
        anualPct: dias && dias >= 180 && investido > 0 && total1 > 0 ? (Math.pow(total1 / investido, 365 / dias) - 1) * 100 : null
      });
      // sem a data, avisa os desdobramentos do histórico (a quantidade de hoje pode ser maior)
      if (!data && (s.splits || []).length) out.avisoSplits = s.splits.map(x => x.data.split('-').reverse().join('/') + ' (' + x.texto + ')');
      const fxC = out.moeda === 'BRL' ? 1 : (data && ctx.fxEm ? ctx.fxEm(out.moeda, data) : null) || (ctx.fx || {})[out.moeda] || null;
      const fxH = out.moeda === 'BRL' ? 1 : (ctx.fx || {})[out.moeda] || null;
      out.investidoBrl = fxC ? r2(investido * fxC) : null;
      out.totalHojeBrl = fxH ? r2(total1 * fxH) : null;
      if (data && ctx.cdiFator && out.investidoBrl !== null) {
        const f = ctx.cdiFator(data, hoje);
        if (f) out.seCdi = r2(out.investidoBrl * f);
      }
      const venda = U.num(it.TotalVenda);
      if (venda > 0) {
        out.venda = { recebido: r2(venda), dataVenda: SimCarteira.data(it.DataVenda) };
        out.venda.diferenca = out.totalHojeBrl === null ? null : r2(out.totalHojeBrl - venda);
        if (out.venda.dataVenda && ctx.cdiFator) {
          const f = ctx.cdiFator(out.venda.dataVenda, hoje);
          if (f) out.venda.vendaNoCdi = r2(venda * f);
        }
      }
      return out;
    });
    const ok = linhas.filter(l => !l.erro);
    const soma = f => r2(ok.reduce((a, l) => a + (U.num(f(l)) || 0), 0));
    const comCdi = ok.filter(l => l.seCdi !== undefined);
    const investido = soma(l => l.investidoBrl), hojeT = soma(l => l.totalHojeBrl);
    const totais = {
      investido, totalHoje: hojeT, proventos: soma(l => l.proventos === null ? 0 : (l.moeda === 'BRL' ? l.proventos : 0)),
      resultado: r2(hojeT - investido), resultadoPct: investido ? (hojeT / investido - 1) * 100 : 0,
      recebidoVendas: soma(l => l.venda ? l.venda.recebido : 0),
      comCdi: comCdi.length, cdiInvestido: r2(comCdi.reduce((a, l) => a + l.investidoBrl, 0)), seCdi: r2(comCdi.reduce((a, l) => a + l.seCdi, 0)),
      cdiHojeCarteira: r2(comCdi.reduce((a, l) => a + l.totalHojeBrl, 0))
    };
    return { linhas, totais, leitura: SimCarteira.leitura(ok, totais) };
  },

  leitura(ok, t) {
    if (!ok.length) return [];
    const L = [];
    L.push('Mantendo tudo, o que custou ' + U.brl(t.investido) + ' valeria ' + U.brl(t.totalHoje) + ' hoje (' + (t.resultado >= 0 ? '+' : '') + U.brl(t.resultado) + ', ' + (t.resultadoPct >= 0 ? '+' : '') + t.resultadoPct.toFixed(1).replace('.', ',') + '%)' + (t.proventos ? ', já contando ' + U.brl(t.proventos) + ' de proventos' : '') + '.');
    const ord = ok.slice().sort((a, b) => b.resultadoPct - a.resultadoPct);
    if (ord.length > 1) L.push('Melhor: ' + ord[0].Ticker + ' (' + (ord[0].resultadoPct >= 0 ? '+' : '') + ord[0].resultadoPct.toFixed(0) + '%). Pior: ' + ord[ord.length - 1].Ticker + ' (' + (ord[ord.length - 1].resultadoPct >= 0 ? '+' : '') + ord[ord.length - 1].resultadoPct.toFixed(0) + '%).');
    if (t.comCdi) L.push('Nos ' + t.comCdi + ' com data, o mesmo dinheiro no CDI daria ' + U.brl(t.seCdi) + ' contra ' + U.brl(t.cdiHojeCarteira) + ' mantendo as ações: ' + (t.cdiHojeCarteira >= t.seCdi ? 'manter ganharia do CDI.' : 'o CDI ganharia.'));
    if (t.recebidoVendas) L.push('Nas vendas você recebeu ' + U.brl(t.recebidoVendas) + ' no total.');
    if (ok.some(l => l.avisoSplits)) L.push('Alguns ativos tiveram desdobramento/grupamento: sem a data da compra, a quantidade de hoje pode ser outra. Informe ao menos o ano.');
    return L;
  }
};
