/**
 * 14_Quant.js — análise quantitativa de preços. Funções puras (arrays de números).
 *
 * O que entra no score (cada fator vai de −1 a +1 e tem um peso editável):
 *   tendência  regressão linear do log do preço (90 pregões): inclinação anualizada × R²
 *   médias     preço × MM50 × MM200 (golden/death cross)
 *   momentum   retorno de 12 meses sem o último mês (efeito momentum clássico)
 *   rsi        IFR 14 (sobrevenda/sobrecompra, lido junto com a tendência)
 *   macd       histograma 12/26/9 e a direção dele
 *   bollinger  posição nas bandas de 20 períodos (%B)
 *   risco      volatilidade anualizada e queda desde a máxima
 *   noticias   sentimento das manchetes recentes (léxico PT/EN, peso maior para as mais novas)
 *   macro      tendência do mercado de referência (Ibovespa, S&P 500 ou Bitcoin) e direção da Selic
 *   eventos    acontecimentos que você cadastra (ex.: "Copom corta juros" +2 para FIIs)
 *
 * Nada aqui é recomendação: o próprio app mede, com backtest, quantas vezes o score técnico
 * acertou a direção dos 20 pregões seguintes naquele ativo.
 */
const QUANT_PESOS = {
  tendencia: 20, medias: 15, momentum: 15, rsi: 8, macd: 8, bollinger: 4,
  risco: 10, noticias: 10, macro: 5, eventos: 5
};

const QUANT_FATORES = {
  tendencia: 'Tendência (regressão)', medias: 'Médias móveis', momentum: 'Momentum 12-1',
  rsi: 'IFR (RSI 14)', macd: 'MACD', bollinger: 'Bandas de Bollinger', risco: 'Risco (volatilidade e queda)',
  noticias: 'Notícias', macro: 'Mercado e juros', eventos: 'Seus acontecimentos'
};

const SINAIS = {
  boa: { nome: 'Boa hora', nivel: 'ok', min: 40 },
  favoravel: { nome: 'Favorável', nivel: 'dica', min: 15 },
  neutro: { nome: 'Neutro', nivel: '', min: -15 },
  atencao: { nome: 'Atenção', nivel: 'aviso', min: -40 },
  critico: { nome: 'Crítico', nivel: 'alerta', min: -Infinity }
};

const Quant = {
  // ── básicos ──────────────────────────────────────────────
  mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; },
  std(a) {
    if (a.length < 2) return 0;
    const m = Quant.mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1));
  },
  logRet(c) { const r = []; for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1])); return r; },
  ret(c, n) { return c.length > n ? c[c.length - 1] / c[c.length - 1 - n] - 1 : null; },

  sma(c, n) {
    const out = new Array(c.length).fill(null);
    let s = 0;
    for (let i = 0; i < c.length; i++) {
      s += c[i];
      if (i >= n) s -= c[i - n];
      if (i >= n - 1) out[i] = s / n;
    }
    return out;
  },
  ema(c, n) {
    const out = new Array(c.length).fill(null);
    const k = 2 / (n + 1);
    let e = null;
    for (let i = 0; i < c.length; i++) {
      if (i === n - 1) e = Quant.mean(c.slice(0, n));
      else if (i >= n) e = c[i] * k + e * (1 - k);
      out[i] = e;
    }
    return out;
  },
  /** IFR de Wilder. */
  rsi(c, n) {
    n = n || 14;
    const out = new Array(c.length).fill(null);
    if (c.length <= n) return out;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n;
    out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < c.length; i++) {
      const d = c[i] - c[i - 1];
      g = (g * (n - 1) + Math.max(d, 0)) / n;
      l = (l * (n - 1) + Math.max(-d, 0)) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  },
  macd(c) {
    const e12 = Quant.ema(c, 12), e26 = Quant.ema(c, 26);
    const linha = c.map((_, i) => (e12[i] !== null && e26[i] !== null ? e12[i] - e26[i] : null));
    const valid = linha.map(v => (v === null ? 0 : v));
    const first = linha.findIndex(v => v !== null);
    const sinal = new Array(c.length).fill(null);
    if (first >= 0) {
      const s = Quant.ema(valid.slice(first), 9);
      s.forEach((v, i) => { sinal[first + i] = v; });
    }
    const hist = linha.map((v, i) => (v !== null && sinal[i] !== null ? v - sinal[i] : null));
    return { linha, sinal, hist };
  },
  bollinger(c, n, k) {
    n = n || 20; k = k || 2;
    const mid = Quant.sma(c, n);
    const up = [], lo = [], pb = [];
    for (let i = 0; i < c.length; i++) {
      if (mid[i] === null) { up.push(null); lo.push(null); pb.push(null); continue; }
      const sd = Quant.stdPop(c.slice(i - n + 1, i + 1));
      up.push(mid[i] + k * sd); lo.push(mid[i] - k * sd);
      pb.push(sd ? (c[i] - (mid[i] - k * sd)) / (2 * k * sd) : 0.5);
    }
    return { mid, up, lo, pb };
  },
  stdPop(a) { const m = Quant.mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length || 1)); },

  /** Regressão linear y = a + b·x (x = 0..n−1). */
  linreg(y) {
    const n = y.length;
    if (n < 3) return null;
    const xm = (n - 1) / 2, ym = Quant.mean(y);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (i - xm) * (y[i] - ym); sxx += (i - xm) * (i - xm); syy += (y[i] - ym) * (y[i] - ym); }
    const b = sxy / sxx, a = ym - b * xm;
    let sse = 0;
    for (let i = 0; i < n; i++) { const e = y[i] - (a + b * i); sse += e * e; }
    const r2 = syy ? Math.max(0, 1 - sse / syy) : 0;
    const se = Math.sqrt(sse / Math.max(1, n - 2));
    return { a, b, r2, se, n, xm, sxx };
  },

  /**
   * Tendência por regressão do log do preço nos últimos n pregões.
   * Projeção com intervalo de previsão de 95% (cresce com a distância).
   */
  tendencia(c, n, horizonte) {
    const y = c.slice(-n).map(Math.log);
    const r = Quant.linreg(y);
    if (!r) return null;
    const last = y.length - 1;
    const fit = r.a + r.b * last;
    const z = r.se ? (y[last] - fit) / r.se : 0;
    const h = horizonte || 20;
    const proj = [];
    for (let k = 1; k <= h; k++) {
      const x0 = last + k;
      const pi = 1.96 * r.se * Math.sqrt(1 + 1 / r.n + Math.pow(x0 - r.xm, 2) / r.sxx);
      proj.push({ k, mid: Math.exp(r.a + r.b * x0), lo: Math.exp(r.a + r.b * x0 - pi), hi: Math.exp(r.a + r.b * x0 + pi) });
    }
    return {
      janela: y.length, inclinacaoDia: r.b, anualPct: (Math.exp(r.b * 252) - 1) * 100, r2: r.r2, z,
      linha: y.map((_, i) => Math.exp(r.a + r.b * i)), banda: Math.exp(r.se * 1.96), projecao: proj
    };
  },

  volatilidade(c, n) {
    const r = Quant.logRet(c.slice(-(n || 252) - 1));
    return Quant.std(r) * Math.sqrt(252);
  },
  drawdown(c) {
    let pico = c[0], max = 0, desdePico = 0;
    for (const v of c) { if (v > pico) pico = v; const dd = 1 - v / pico; if (dd > max) max = dd; desdePico = dd; }
    return { maximo: max, atual: desdePico };
  },
  correlacaoBeta(a, b) {
    const n = Math.min(a.length, b.length);
    if (n < 30) return null;
    const x = a.slice(-n), y = b.slice(-n);
    const mx = Quant.mean(x), my = Quant.mean(y);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    return { beta: sxx ? sxy / sxx : 0, correlacao: sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0 };
  },

  /** Normal acumulada (Abramowitz-Stegun 7.1.26). */
  phi(x) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x / 2);
    return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  },

  /**
   * Cenários pelo movimento browniano geométrico. A tendência histórica é "encolhida" pela metade
   * (o passado exagera o futuro); a volatilidade é a do último ano.
   */
  cenarios(c, horizontes) {
    const r = Quant.logRet(c.slice(-253));
    const sd = Quant.std(r);
    const mu = Quant.mean(r) * 0.5;
    const p0 = c[c.length - 1];
    return (horizontes || [21, 63, 252]).map(h => {
      const m = (mu - sd * sd / 2) * h, s = sd * Math.sqrt(h);
      return {
        dias: h, p10: p0 * Math.exp(m - 1.2816 * s), p50: p0 * Math.exp(m), p90: p0 * Math.exp(m + 1.2816 * s),
        probAlta: s ? Quant.phi(m / s) : 0.5
      };
    });
  },

  // ── sentimento das notícias ──────────────────────────────
  LEXICO: {
    pos: ['lucro', 'lucros', 'alta', 'altas', 'sobe', 'sobem', 'subiu', 'dispara', 'disparam', 'recorde', 'cresce', 'crescimento', 'supera', 'superou', 'avanca', 'avancam', 'valoriza', 'valorizacao',
      'dividendos', 'dividendo', 'proventos', 'jcp', 'recompra', 'compra', 'upgrade', 'eleva', 'elevou', 'aprova', 'aprovado', 'acordo', 'expansao', 'otimismo', 'otimista', 'forte', 'positivo', 'positiva',
      'melhora', 'melhor', 'ganho', 'ganhos', 'salto', 'saltam', 'recupera', 'recuperacao', 'rali', 'beneficia', 'atrai', 'aquisicao', 'parceria', 'inovacao', 'aprovacao', 'reduz divida', 'corta juros',
      'beats', 'surge', 'rally', 'record', 'growth', 'upgrade', 'bullish', 'gain', 'gains', 'soars', 'jumps', 'profit', 'strong', 'buyback', 'approval', 'outperform', 'raises'],
    neg: ['prejuizo', 'prejuizos', 'queda', 'quedas', 'cai', 'caem', 'caiu', 'despenca', 'despencam', 'desaba', 'recua', 'recuo', 'baixa', 'rebaixa', 'rebaixamento', 'downgrade', 'investigacao', 'fraude',
      'multa', 'processo', 'crise', 'divida', 'endividamento', 'recuperacao judicial', 'falencia', 'demissoes', 'perda', 'perdas', 'risco', 'riscos', 'greve', 'rombo', 'escandalo', 'corrupcao', 'pessimismo',
      'fraco', 'fraca', 'negativo', 'negativa', 'piora', 'pior', 'tombo', 'derrete', 'sell-off', 'venda forte', 'suspende', 'suspensao', 'cancela', 'atraso', 'calote', 'inadimplencia', 'alerta', 'tensao',
      'guerra', 'sancao', 'sancoes', 'tarifa', 'tarifas', 'sobe juros', 'alta dos juros', 'misses', 'plunge', 'falls', 'drop', 'loss', 'losses', 'lawsuit', 'probe', 'downgrade', 'bearish', 'weak', 'cuts guidance', 'crash', 'slump'],
    negacao: ['nao', 'sem', 'nem', 'evita', 'afasta', 'descarta', 'not', 'no']
  },

  /** Sentimento de uma manchete em [−1, 1]. */
  sentimentoTexto(txt) {
    const t = ' ' + U.fold(txt).replace(/[^a-z0-9\- ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    const palavras = t.trim().split(' ');
    let s = 0, hits = 0;
    const checa = (lista, sinal) => lista.forEach(w => {
      if (w.indexOf(' ') >= 0) { if (t.indexOf(' ' + w + ' ') >= 0) { s += sinal * 1.5; hits++; } return; }
      palavras.forEach((p, i) => {
        if (p !== w) return;
        const neg = Quant.LEXICO.negacao.indexOf(palavras[i - 1]) >= 0 || Quant.LEXICO.negacao.indexOf(palavras[i - 2]) >= 0;
        s += neg ? -sinal * 0.7 : sinal;
        hits++;
      });
    });
    checa(Quant.LEXICO.pos, 1);
    checa(Quant.LEXICO.neg, -1);
    return hits ? Math.tanh(s / 2) : 0;
  },

  /** Agrega as notícias: meia-vida de 3 dias, manchetes neutras pesam pouco. */
  sentimento(noticias, hojeMs) {
    if (!noticias || !noticias.length) return { valor: null, n: 0, itens: [] };
    const agora = hojeMs || Date.now();
    let soma = 0, peso = 0;
    const itens = noticias.map(n => {
      const s = Quant.sentimentoTexto(n.titulo);
      const dias = Math.max(0, (agora - (n.ts || agora)) / 864e5);
      const w = Math.pow(0.5, dias / 3) * (s === 0 ? 0.3 : 1);
      soma += s * w; peso += w;
      return Object.assign({}, n, { sentimento: Math.round(s * 100) / 100, diasAtras: Math.round(dias * 10) / 10 });
    });
    return { valor: peso ? soma / peso : 0, n: noticias.length, itens };
  },

  // ── fatores do score ─────────────────────────────────────
  /** Indicadores completos (séries) — calculados uma vez e reaproveitados no backtest. */
  indicadores(c) {
    return {
      sma20: Quant.sma(c, 20), sma50: Quant.sma(c, 50), sma200: Quant.sma(c, 200),
      rsi: Quant.rsi(c, 14), macd: Quant.macd(c), bb: Quant.bollinger(c, 20, 2)
    };
  },

  /** Fatores técnicos no índice i (sem olhar o futuro). */
  fatoresTecnicos(c, ind, i) {
    const f = {};
    const p = c[i];
    // tendência: regressão de até 90 pregões
    const jan = Math.min(90, i + 1);
    if (jan >= 30) {
      const r = Quant.linreg(c.slice(i + 1 - jan, i + 1).map(Math.log));
      const anual = Math.exp(r.b * 252) - 1;
      f.tendencia = Math.tanh(anual / 0.35) * r.r2;
    }
    const s50 = ind.sma50[i], s200 = ind.sma200[i];
    if (s50 !== null) {
      let v = p > s50 ? 1 : -1;
      let n = 1;
      if (s200 !== null) { v += (p > s200 ? 1 : -1) + (s50 > s200 ? 1 : -1); n = 3; }
      f.medias = v / n;
    }
    const back = Math.min(252, i);
    if (back >= 126) {
      const r = c[i - 21] / c[i - back] - 1; // sem o último mês
      f.momentum = Math.tanh(r / 0.3);
    } else if (i >= 63) f.momentum = Math.tanh((p / c[i - 63] - 1) / 0.2);
    const rsi = ind.rsi[i];
    if (rsi !== null) {
      const acima200 = s200 === null ? p > (s50 || p) : p > s200;
      if (rsi < 30) f.rsi = acima200 ? 1 : 0.4;
      else if (rsi > 80) f.rsi = -0.9;
      else if (rsi > 70) f.rsi = acima200 ? -0.3 : -0.7;
      else f.rsi = (50 - rsi) / 50 * 0.4;
    }
    const h = ind.macd.hist[i], h0 = ind.macd.hist[i - 1];
    if (h !== null && h0 !== null && h0 !== undefined) {
      f.macd = h > 0 ? (h >= h0 ? 1 : 0.3) : (h <= h0 ? -1 : -0.3);
    }
    const pb = ind.bb.pb[i];
    if (pb !== null) f.bollinger = pb < 0 ? 0.7 : pb > 1 ? -0.7 : (0.5 - pb) * 0.6;
    if (i >= 60) {
      const vol = Quant.std(Quant.logRet(c.slice(Math.max(0, i - 252), i + 1))) * Math.sqrt(252);
      let pico = 0;
      for (let k = Math.max(0, i - 252); k <= i; k++) if (c[k] > pico) pico = c[k];
      const dd = 1 - p / pico;
      f.risco = U.clamp(-(vol - 0.30) / 0.5 - (dd > 0.25 ? 0.4 : dd > 0.15 ? 0.15 : 0), -1, 0.3);
    }
    return f;
  },

  /** Combina fatores com pesos → score de −100 a +100 (fatores ausentes não contam). */
  combinar(f, pesos) {
    const P = Object.assign({}, QUANT_PESOS, pesos || {});
    let s = 0, w = 0;
    const lista = [];
    Object.keys(QUANT_FATORES).forEach(k => {
      const v = f[k];
      if (v === undefined || v === null || isNaN(v)) return;
      const peso = U.num(P[k]);
      if (peso <= 0) return;
      s += v * peso; w += peso;
      lista.push({ id: k, nome: QUANT_FATORES[k], valor: Math.round(v * 100) / 100, peso });
    });
    const score = w ? Math.round(s / w * 100) : 0;
    lista.forEach(x => { x.contribuicao = w ? Math.round(x.valor * x.peso / w * 100) : 0; });
    return { score, fatores: lista.sort((a, b) => Math.abs(b.contribuicao) - Math.abs(a.contribuicao)) };
  },

  sinal(score) {
    const k = Object.keys(SINAIS).find(id => score >= SINAIS[id].min);
    return Object.assign({ id: k }, SINAIS[k]);
  },

  /**
   * Backtest do score técnico: para cada pregão (depois do 200º), calcula o score só com o passado
   * e mede o retorno dos `h` pregões seguintes. Mostra se o sinal teve valor nesse ativo.
   */
  backtest(c, h, pesos) {
    h = h || 20;
    const ind = Quant.indicadores(c);
    const ini = Math.min(200, Math.max(60, c.length - 1000));
    const faixas = { boa: [], favoravel: [], neutro: [], atencao: [], critico: [] };
    const todos = [], pares = [];
    for (let i = ini; i + h < c.length; i++) {
      const sc = Quant.combinar(Quant.fatoresTecnicos(c, ind, i), pesos).score;
      const r = c[i + h] / c[i] - 1;
      faixas[Quant.sinal(sc).id].push(r);
      todos.push(r);
      pares.push([sc, r]);
    }
    const resumo = arr => ({ n: arr.length, acerto: arr.length ? arr.filter(r => r > 0).length / arr.length : null, medio: arr.length ? Quant.mean(arr) : null });
    const mx = Quant.mean(pares.map(p => p[0])), my = Quant.mean(pares.map(p => p[1]));
    let sxy = 0, sxx = 0, syy = 0;
    pares.forEach(([x, y]) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; });
    const ic = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
    // acerto direcional: score > 0 e subiu, ou score < 0 e caiu
    const dir = pares.filter(p => p[0] !== 0);
    const acertoDirecao = dir.length ? dir.filter(p => (p[0] > 0) === (p[1] > 0)).length / dir.length : null;
    const nEf = Math.max(1, Math.floor(todos.length / h));
    const icT = Quant.tCorrelacao(ic, nEf);
    const out = { horizonte: h, amostras: todos.length, independentes: nEf, base: resumo(todos), ic, icT, significativo: Math.abs(icT) >= 2, acertoDirecao, faixas: {} };
    Object.keys(faixas).forEach(k => { out.faixas[k] = resumo(faixas[k]); });
    return out;
  },

  /**
   * Estatística t de uma correlação com n_ef amostras independentes. Retornos de h pregões que se
   * sobrepõem valem ~1/h de amostra cada — sem isso qualquer ruído parece padrão.
   */
  tCorrelacao(r, nEf) {
    return r * Math.sqrt(Math.max(1, nEf - 2)) / Math.sqrt(Math.max(1e-9, 1 - r * r));
  },

  /** Resolve A·x = b (Gauss-Jordan com pivotamento parcial). */
  resolver(A, b) {
    const n = b.length;
    const M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  },

  /** Regressão ridge com intercepto: y ≈ b0 + X·b (X já padronizado). */
  ridge(X, y, lambda) {
    const k = X[0].length + 1;
    const A = Array.from({ length: k }, () => new Array(k).fill(0));
    const b = new Array(k).fill(0);
    X.forEach((x, i) => {
      const r = [1].concat(x);
      for (let p = 0; p < k; p++) { b[p] += r[p] * y[i]; for (let q = 0; q < k; q++) A[p][q] += r[p] * r[q]; }
    });
    for (let p = 1; p < k; p++) A[p][p] += lambda * X.length;
    return Quant.resolver(A, b);
  },

  /**
   * Modelo ajustado ao ativo: aprende com regressão ridge quanto cada fator técnico explicou o retorno
   * dos `h` pregões seguintes, e mede o acerto FORA da amostra (treina nos primeiros 65%, testa nos últimos 35%,
   * com intervalo de h pregões entre os dois para não vazar informação). Só serve de previsão se ganhar
   * do acerto base ("sempre dizer que sobe") no teste.
   */
  modelo(c, h) {
    h = h || 20;
    if (c.length < 260) return null;
    const ind = Quant.indicadores(c);
    const nomes = ['tendencia', 'medias', 'momentum', 'rsi', 'macd', 'bollinger', 'risco'];
    const linhas = [];
    const ini = 200;
    for (let i = ini; i < c.length; i++) {
      const f = Quant.fatoresTecnicos(c, ind, i);
      const x = nomes.map(k => (f[k] === undefined || f[k] === null ? 0 : f[k]));
      linhas.push({ i, x, y: i + h < c.length ? Math.log(c[i + h] / c[i]) : null });
    }
    const comY = linhas.filter(l => l.y !== null);
    if (comY.length < 120) return null;
    const corte = Math.floor(comY.length * 0.65);
    const treino = comY.slice(0, corte), teste = comY.slice(corte + h);
    if (teste.length < 40) return null;
    const padroniza = base => {
      const mu = nomes.map((_, j) => Quant.mean(base.map(l => l.x[j])));
      const sd = nomes.map((_, j) => Quant.stdPop(base.map(l => l.x[j])) || 1);
      return x => x.map((v, j) => (v - mu[j]) / sd[j]);
    };
    const avaliar = (tr, te) => {
      const z = padroniza(tr);
      const beta = Quant.ridge(tr.map(l => z(l.x)), tr.map(l => l.y), 0.05);
      if (!beta) return null;
      const prev = te.map(l => beta[0] + z(l.x).reduce((s, v, j) => s + v * beta[j + 1], 0));
      const ys = te.map(l => l.y);
      const mp = Quant.mean(prev), my = Quant.mean(ys);
      let sxy = 0, sxx = 0, syy = 0;
      prev.forEach((p, k) => { sxy += (p - mp) * (ys[k] - my); sxx += (p - mp) ** 2; syy += (ys[k] - my) ** 2; });
      const acerto = prev.filter((p, k) => (p > 0) === (ys[k] > 0)).length / prev.length;
      const base = Math.max(ys.filter(y => y > 0).length, ys.filter(y => y <= 0).length) / ys.length;
      return { beta, z, ic: sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0, acerto, base };
    };
    const val = avaliar(treino, teste);
    if (!val) return null;
    // modelo final: todos os dados com resposta conhecida
    const z = padroniza(comY);
    const beta = Quant.ridge(comY.map(l => z(l.x)), comY.map(l => l.y), 0.05);
    if (!beta) return null;
    const hoje = linhas[linhas.length - 1];
    const esperado = beta[0] + z(hoje.x).reduce((s, v, j) => s + v * beta[j + 1], 0);
    const residuos = comY.map(l => l.y - (beta[0] + z(l.x).reduce((s, v, j) => s + v * beta[j + 1], 0)));
    const sdRes = Quant.std(residuos);
    const nEf = Math.max(1, Math.floor(teste.length / h));
    const icT = Quant.tCorrelacao(val.ic, nEf);
    const temVantagem = val.acerto > val.base + 0.03 && icT >= 2;
    return {
      horizonte: h, amostras: comY.length, teste: teste.length, independentesTeste: nEf,
      acertoTeste: val.acerto, acertoBase: val.base, icTeste: val.ic, icT, temVantagem,
      retornoEsperadoPct: (Math.exp(esperado) - 1) * 100,
      faixaPct: [(Math.exp(esperado - 1.2816 * sdRes) - 1) * 100, (Math.exp(esperado + 1.2816 * sdRes) - 1) * 100],
      probAlta: sdRes ? Quant.phi(esperado / sdRes) : 0.5,
      pesos: nomes.map((k, j) => ({ id: k, nome: QUANT_FATORES[k], peso: Math.round(beta[j + 1] * 10000) / 100 })).sort((a, b) => Math.abs(b.peso) - Math.abs(a.peso)),
      leitura: Quant.leituraModelo(nomes, beta)
    };
  },

  /** Frase sobre o comportamento do ativo a partir dos pesos aprendidos. */
  leituraModelo(nomes, beta) {
    const b = {};
    nomes.forEach((k, j) => { b[k] = beta[j + 1]; });
    const tend = (b.tendencia || 0) + (b.medias || 0) + (b.momentum || 0);
    const rev = (b.rsi || 0) + (b.bollinger || 0);
    if (tend > 0.004 && tend > rev) return 'Neste ativo, tendência costuma continuar: altas puxaram novas altas (efeito momentum).';
    if (tend < -0.004 && rev > 0) return 'Neste ativo, movimentos fortes costumam devolver: depois de subir muito ele tende a corrigir, e depois de cair muito, a recuperar (reversão à média).';
    if (tend < -0.004) return 'Neste ativo, seguir a tendência não funcionou: as altas recentes foram seguidas de quedas.';
    return 'Neste ativo, os indicadores técnicos explicaram pouco o movimento seguinte — o preço andou mais por notícias e fatores externos.';
  },

  /** Alertas pontuais (independentes do score). */
  alertas(c, ind, sent) {
    const out = [];
    const i = c.length - 1;
    if (i < 30) return out;
    const r = Quant.logRet(c.slice(-253));
    const sd = Quant.std(r.slice(0, -1));
    const ult = r[r.length - 1];
    if (sd && ult < -3 * sd) out.push({ nivel: 'critico', titulo: 'Queda anormal no último pregão', texto: (ult * 100).toFixed(1).replace('.', ',') + '% — mais de 3 desvios-padrão do normal deste ativo.' });
    if (sd && ult > 3 * sd) out.push({ nivel: 'atencao', titulo: 'Alta anormal no último pregão', texto: '+' + (ult * 100).toFixed(1).replace('.', ',') + '% em um dia. Movimentos assim costumam devolver parte.' });
    const s200 = ind.sma200, s50 = ind.sma50;
    if (s200[i] !== null && s200[i - 3] !== null) {
      if (c[i] < s200[i] && c[i - 3] >= s200[i - 3]) out.push({ nivel: 'critico', titulo: 'Perdeu a média de 200 dias', texto: 'O preço cruzou para baixo da MM200 nos últimos 3 pregões — sinal clássico de mudança de tendência.' });
      if (c[i] > s200[i] && c[i - 3] <= s200[i - 3]) out.push({ nivel: 'boa', titulo: 'Recuperou a média de 200 dias', texto: 'Voltou para cima da MM200 nos últimos 3 pregões.' });
    }
    if (s50[i] !== null && s200[i] !== null && s50[i - 5] !== null && s200[i - 5] !== null) {
      if (s50[i] > s200[i] && s50[i - 5] <= s200[i - 5]) out.push({ nivel: 'boa', titulo: 'Cruzamento dourado', texto: 'A MM50 passou para cima da MM200 nesta semana.' });
      if (s50[i] < s200[i] && s50[i - 5] >= s200[i - 5]) out.push({ nivel: 'atencao', titulo: 'Cruzamento da morte', texto: 'A MM50 passou para baixo da MM200 nesta semana.' });
    }
    const rsi = ind.rsi[i];
    if (rsi !== null && rsi < 30 && s200[i] !== null && c[i] > s200[i]) out.push({ nivel: 'boa', titulo: 'Correção dentro de tendência de alta', texto: 'IFR ' + Math.round(rsi) + ' (sobrevendido) com o preço ainda acima da MM200.' });
    if (rsi !== null && rsi > 75) out.push({ nivel: 'atencao', titulo: 'Sobrecomprado', texto: 'IFR ' + Math.round(rsi) + '. Comprar depois de uma subida forte costuma ter retorno pior no curto prazo.' });
    const dd = Quant.drawdown(c.slice(-252));
    if (dd.atual > 0.25) out.push({ nivel: 'critico', titulo: 'Queda de ' + Math.round(dd.atual * 100) + '% desde a máxima de 12 meses', texto: 'Antes de comprar mais, confirme se o motivo da queda é passageiro.' });
    if (sent && sent.valor !== null && sent.n >= 3 && sent.valor < -0.35) out.push({ nivel: 'critico', titulo: 'Notícias muito negativas', texto: 'O tom das manchetes recentes está pesado. Leia antes de decidir.' });
    if (sent && sent.valor !== null && sent.n >= 3 && sent.valor > 0.4) out.push({ nivel: 'boa', titulo: 'Notícias positivas', texto: 'As manchetes recentes estão favoráveis.' });
    return out;
  },

  /**
   * Análise completa.
   * serie: {datas[], c[], h?[], l?[], v?[]} · ctx: {noticias, ref (série do mercado de referência),
   * selicTendencia (−1..1), eventos [{peso}], pesos, hojeMs}
   */
  analisar(serie, ctx) {
    ctx = ctx || {};
    const c = serie.c;
    if (!c || c.length < 30) throw new Error('Histórico curto demais para analisar (' + (c ? c.length : 0) + ' pregões).');
    const ind = Quant.indicadores(c);
    const i = c.length - 1;
    const f = Quant.fatoresTecnicos(c, ind, i);
    const sent = Quant.sentimento(ctx.noticias, ctx.hojeMs);
    if (sent.valor !== null) f.noticias = U.clamp(sent.valor * 1.5, -1, 1);
    if (ctx.ref && ctx.ref.length > 60) {
      const t = Quant.tendencia(ctx.ref, 90);
      let m = Math.tanh(t.anualPct / 100 / 0.3) * t.r2;
      if (ctx.selicTendencia) m = U.clamp(m - 0.4 * ctx.selicTendencia, -1, 1);
      f.macro = m;
    } else if (ctx.selicTendencia) f.macro = -0.4 * ctx.selicTendencia;
    if (ctx.eventos && ctx.eventos.length) f.eventos = Math.tanh(ctx.eventos.reduce((s, e) => s + U.num(e.peso), 0) / 3);
    const comb = Quant.combinar(f, ctx.pesos);
    const tend = { curta: Quant.tendencia(c, Math.min(30, c.length)), media: Quant.tendencia(c, Math.min(90, c.length), 30), longa: Quant.tendencia(c, Math.min(252, c.length)) };
    const ret = { d1: Quant.ret(c, 1), m1: Quant.ret(c, 21), m3: Quant.ret(c, 63), m6: Quant.ret(c, 126), a1: Quant.ret(c, 252) };
    const vol = Quant.volatilidade(c);
    const dd = Quant.drawdown(c.slice(-252));
    const out = {
      preco: c[i], data: serie.datas[i],
      score: comb.score, sinal: Quant.sinal(comb.score), fatores: comb.fatores,
      tendencias: tend, retornos: ret, volatilidade: vol, drawdown: dd,
      rsi: ind.rsi[i], macd: { linha: ind.macd.linha[i], sinal: ind.macd.sinal[i], hist: ind.macd.hist[i] },
      sma20: ind.sma20[i], sma50: ind.sma50[i], sma200: ind.sma200[i], bollinger: { up: ind.bb.up[i], lo: ind.bb.lo[i], pb: ind.bb.pb[i] },
      cenarios: Quant.cenarios(c), sentimento: sent,
      alertas: Quant.alertas(c, ind, sent),
      backtest: c.length > 120 ? Quant.backtest(c, 20, ctx.pesos) : null,
      modelo: ctx.semModelo ? null : Quant.modelo(c, 20),
      max52: Math.max.apply(null, c.slice(-252)), min52: Math.min.apply(null, c.slice(-252)),
      // séries para os gráficos (últimos 260 pregões)
      graf: Quant.graf(serie, ind, tend.media)
    };
    out.leitura = Quant.leitura(out);
    if (ctx.refRet && ctx.refRet.length) {
      const cb = Quant.correlacaoBeta(ctx.refRet, Quant.logRet(c).slice(-ctx.refRet.length));
      if (cb) out.beta = cb;
    }
    return out;
  },

  /**
   * Leitura final em português: junta o score (regras com pesos), o modelo ajustado e o backtest,
   * deixando claro quando não há vantagem estatística.
   */
  leitura(a) {
    const bt = a.backtest, m = a.modelo;
    const partes = [];
    let direcao = a.score >= 15 ? 'alta' : a.score <= -15 ? 'baixa' : 'neutra';
    let confianca = 'baixa';
    if (m && m.temVantagem) {
      direcao = m.retornoEsperadoPct > 0.5 ? 'alta' : m.retornoEsperadoPct < -0.5 ? 'baixa' : 'neutra';
      confianca = m.acertoTeste - m.acertoBase > 0.1 ? 'média' : 'baixa';
      partes.push('O modelo ajustado a este ativo espera ' + (m.retornoEsperadoPct >= 0 ? '+' : '') + m.retornoEsperadoPct.toFixed(1).replace('.', ',') + '% em ' + m.horizonte + ' pregões e acertou a direção em ' + Math.round(m.acertoTeste * 100) + '% dos casos fora da amostra (contra ' + Math.round(m.acertoBase * 100) + '% de chutar sempre o mais comum).');
    } else if (m) {
      partes.push('Sem vantagem estatística: no teste fora da amostra o modelo acertou ' + Math.round(m.acertoTeste * 100) + '% contra ' + Math.round(m.acertoBase * 100) + '% de chutar sempre o mais comum, com só ~' + m.independentesTeste + ' períodos independentes. Trate qualquer previsão como incerta.');
    }
    if (bt && bt.significativo && bt.ic < 0) partes.push('O score por regras funcionou ao contrário neste ativo (correlação ' + bt.ic.toFixed(2).replace('.', ',') + ', significativa): “boa hora” costumou vir antes de quedas. Aqui, comprar nas quedas funcionou melhor que seguir a tendência.');
    else if (bt && bt.significativo && bt.ic > 0) partes.push('O score por regras teve relação significativa com o movimento seguinte neste ativo (correlação ' + bt.ic.toFixed(2).replace('.', ',') + ').');
    else if (bt) partes.push('O score por regras não mostrou relação estatisticamente significativa com os ' + bt.horizonte + ' pregões seguintes (correlação ' + bt.ic.toFixed(2).replace('.', ',') + ' em ~' + bt.independentes + ' períodos independentes) — use como termômetro, não como previsão.');
    if (m && (m.temVantagem || Math.abs(m.icT) >= 1.5)) partes.push(m.leitura);
    return { direcao, confianca, texto: partes.join(' ') };
  },

  graf(serie, ind, tend) {
    const n = Math.min(260, serie.c.length);
    const s = serie.c.length - n;
    const corta = a => a.slice(s).map(v => (v === null || v === undefined ? null : Math.round(v * 10000) / 10000));
    const linhaT = new Array(n).fill(null);
    if (tend) tend.linha.forEach((v, k) => { const idx = n - tend.linha.length + k; if (idx >= 0) linhaT[idx] = Math.round(v * 10000) / 10000; });
    return {
      datas: serie.datas.slice(s), c: corta(serie.c), sma50: corta(ind.sma50), sma200: corta(ind.sma200),
      bbUp: corta(ind.bb.up), bbLo: corta(ind.bb.lo), rsi: corta(ind.rsi), macdHist: corta(ind.macd.hist), tendencia: linhaT,
      projecao: tend ? tend.projecao.map(p => ({ k: p.k, mid: Math.round(p.mid * 100) / 100, lo: Math.round(p.lo * 100) / 100, hi: Math.round(p.hi * 100) / 100 })) : []
    };
  }
};
