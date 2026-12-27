/**
 * 15_Invest.js — carteira de investimentos. Funções puras.
 *
 * Modelo:
 *  - Ativo (INV_Ativos): ação, FII, ETF, BDR, cripto, exterior (cotação de mercado) ou renda fixa
 *    (CDB/LCI/LCA/Tesouro/poupança: rende por indexador — % do CDI, Selic, IPCA + taxa, prefixado).
 *  - Movimento (INV_Movimentos): compra, venda, provento (mercado) · aporte, resgate (renda fixa).
 *    A data pode ser no passado: o app busca a cotação daquele dia e mede tudo desde então.
 *  - Séries: { TICKER: {datas[], c[], div?[{data, valor}]} } na moeda do ativo; 'USDBRL' converte dólar.
 *  - Taxas: { cdi: {data: %a.d.}, selic: {data: %a.d.}, ipca: {'yyyy-mm': %a.m.} } (Banco Central).
 */
const CLASSES_INV = {
  acao: { nome: 'Ações', mercado: true, ir: 15 },
  fii: { nome: 'FIIs', mercado: true, ir: 20 },
  etf: { nome: 'ETFs', mercado: true, ir: 15 },
  bdr: { nome: 'BDRs', mercado: true, ir: 15 },
  exterior: { nome: 'Exterior', mercado: true, ir: 15 },
  cripto: { nome: 'Cripto', mercado: true, ir: 15 },
  rendafixa: { nome: 'Renda fixa', mercado: false },
  tesouro: { nome: 'Tesouro Direto', mercado: false },
  poupanca: { nome: 'Poupança', mercado: false },
  outro: { nome: 'Outros', mercado: false }
};

const INDEXADORES = { CDI: '% do CDI', SELIC: 'Selic + taxa', IPCA: 'IPCA + taxa', PRE: 'Prefixado', POUP: 'Poupança' };

const Invest = {
  ehMercado(a) { return !!(CLASSES_INV[a.Classe] || {}).mercado; },

  /** Último fechamento com data ≤ iso (busca binária). */
  precoEm(serie, iso) {
    if (!serie || !serie.datas || !serie.datas.length) return null;
    const d = serie.datas;
    if (iso < d[0]) return null;
    let lo = 0, hi = d.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (d[mid] <= iso) lo = mid; else hi = mid - 1; }
    return serie.c[lo];
  },

  /** Último valor conhecido de um mapa {data: valor} com data ≤ iso. */
  ultimoAte(mapa, iso) {
    if (!mapa) return null;
    if (mapa[iso] !== undefined) return mapa[iso];
    const ks = Object.keys(mapa).filter(k => k <= iso).sort();
    return ks.length ? mapa[ks[ks.length - 1]] : null;
  },

  /** Fator diário de um ativo de renda fixa num dia útil d. */
  fatorDia(a, d, taxas, ctx) {
    const idx = a.Indexador || 'CDI';
    const t = U.num(a.Taxa);
    if (idx === 'CDI') {
      const cdi = ctx.cdi(d);
      return 1 + cdi / 100 * (t || 100) / 100;
    }
    if (idx === 'SELIC') {
      const s = ctx.selic(d);
      return (1 + s / 100) * Math.pow(1 + t / 100, 1 / 252);
    }
    if (idx === 'PRE') return Math.pow(1 + t / 100, 1 / 252);
    if (idx === 'IPCA') {
      const ip = ctx.ipca(d.slice(0, 7));
      return Math.pow(1 + ip / 100, 1 / 21) * Math.pow(1 + t / 100, 1 / 252);
    }
    if (idx === 'POUP') {
      // 0,5% a.m. + TR quando a Selic > 8,5%; senão 70% da Selic. TR estimada em `Taxa` (padrão 0,15%).
      const s = ctx.selic(d);
      const selicAnual = (Math.pow(1 + s / 100, 252) - 1) * 100;
      const mensal = selicAnual > 8.5 ? 0.5 + (t || 0.15) : selicAnual * 0.7 / 12;
      return Math.pow(1 + mensal / 100, 1 / 21);
    }
    return 1;
  },

  /** Contexto de taxas com "último conhecido" rápido (as séries do BCB têm buracos e terminam ontem). */
  ctxTaxas(taxas) {
    taxas = taxas || {};
    const mk = mapa => {
      const ks = Object.keys(mapa || {}).sort();
      let last = ks.length ? mapa[ks[ks.length - 1]] : null;
      return (d, padrao) => {
        if (mapa && mapa[d] !== undefined) return mapa[d];
        if (!ks.length) return padrao;
        if (d >= ks[ks.length - 1]) return last;
        // busca binária
        let lo = 0, hi = ks.length - 1;
        if (d < ks[0]) return mapa[ks[0]];
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid] <= d) lo = mid; else hi = mid - 1; }
        return mapa[ks[lo]];
      };
    };
    const cdi = mk(taxas.cdi), selic = mk(taxas.selic), ipca = mk(taxas.ipca);
    return {
      cdi: d => { const v = cdi(d, null); return v === null ? 0.0505 : v; },        // ~13,6% a.a. se faltar
      selic: d => { const v = selic(d, null); return v === null ? 0.0506 : v; },
      ipca: c => { const v = ipca(c, null); return v === null ? 0.4 : v; }
    };
  },

  /** Valor de 1 real aplicado em `de` até `ate` (dias úteis em (de, ate]). */
  fatorPeriodo(a, de, ate, ctx, fer) {
    let f = 1;
    for (let d = U.addDays(de, 1); d <= ate; d = U.addDays(d, 1)) if (U.ehDiaUtil(d, fer)) f *= Invest.fatorDia(a, d, null, ctx);
    return f;
  },

  /** IR regressivo da renda fixa pelo prazo (dias corridos). */
  aliquotaRF(dias) {
    return dias <= 180 ? 22.5 : dias <= 360 ? 20 : dias <= 720 ? 17.5 : 15;
  },

  /**
   * Posição de cada ativo hoje.
   * Mercado: preço médio (compras com taxas), resultado aberto e realizado, proventos.
   * Renda fixa: cada aporte rende desde a sua data; resgates saem dos aportes mais antigos.
   */
  posicoes(ativos, movimentos, series, taxas, hoje) {
    const ctx = Invest.ctxTaxas(taxas);
    const fer = U.feriadosEntre('2000-01-01', hoje.slice(0, 4) + '-12-31');
    const usd = series.USDBRL;
    const porAtivo = {};
    movimentos.forEach(m => { (porAtivo[m.AtivoID] = porAtivo[m.AtivoID] || []).push(m); });
    return ativos.map(a => {
      const movs = (porAtivo[a.ID] || []).slice().sort((x, y) => (x.Data < y.Data ? -1 : x.Data > y.Data ? 1 : 0));
      const p = { ativo: a, classe: a.Classe, nomeClasse: (CLASSES_INV[a.Classe] || CLASSES_INV.outro).nome, movimentos: movs.length, primeiraData: movs.length ? movs[0].Data : '' };
      if (Invest.ehMercado(a)) {
        let qtd = 0, custo = 0, realizado = 0, proventos = 0, aportes = 0;
        movs.forEach(m => {
          const q = U.num(m.Quantidade), pr = U.num(m.Preco), tx = U.num(m.Taxas);
          if (m.Tipo === 'compra') { qtd += q; custo += q * pr + tx; aportes += q * pr + tx; }
          else if (m.Tipo === 'venda' && qtd > 0) {
            const pm = custo / qtd;
            const qv = Math.min(q, qtd);
            realizado += qv * pr - tx - qv * pm;
            custo -= qv * pm; qtd -= qv;
          } else if (m.Tipo === 'provento') proventos += U.num(m.Valor);
        });
        const s = series[a.Ticker];
        const fx = a.Moeda === 'USD' ? (Invest.precoEm(usd, hoje) || 0) : 1;
        const preco = Invest.precoEm(s, hoje);
        const ontem = s && s.c.length > 1 ? s.c[s.c.length - 2] : null;
        // proventos estimados pelos eventos da cotação (quando você não lançou à mão)
        let provEstimado = 0;
        if (s && s.div && !movs.some(m => m.Tipo === 'provento')) {
          s.div.forEach(dv => {
            let q = 0;
            movs.forEach(m => { if (m.Data < dv.data) q += m.Tipo === 'compra' ? U.num(m.Quantidade) : m.Tipo === 'venda' ? -U.num(m.Quantidade) : 0; });
            if (q > 0) provEstimado += q * dv.valor * fx;
          });
        }
        const precoInicial = movs.length ? (Invest.precoEm(s, movs[0].Data) || U.num(movs[0].Preco)) : null;
        const valor = preco !== null ? qtd * preco * fx : null;
        const custoBrl = custo * (a.Moeda === 'USD' ? (Invest.precoEm(usd, movs.length ? movs[0].Data : hoje) || fx) : 1);
        Object.assign(p, {
          quantidade: qtd, precoMedio: qtd ? custo / qtd : 0, custo: U.round2(custoBrl), aportes: U.round2(aportes), preco, moeda: a.Moeda || 'BRL', fx,
          valor: valor === null ? null : U.round2(valor),
          resultado: valor === null ? null : U.round2(valor - custoBrl),
          resultadoPct: valor === null || !custoBrl ? null : (valor - custoBrl) / custoBrl * 100,
          realizado: U.round2(realizado), proventos: U.round2(proventos + provEstimado), proventosEstimados: provEstimado > 0,
          precoInicial, variacaoDesdeInicioPct: preco !== null && precoInicial ? (preco / precoInicial - 1) * 100 : null,
          variacaoDiaPct: preco !== null && ontem ? (preco / ontem - 1) * 100 : null,
          dataCotacao: s && s.datas.length ? s.datas[s.datas.length - 1] : '',
          semCotacao: preco === null
        });
      } else {
        const lotes = [];
        let realizado = 0;
        movs.forEach(m => {
          const v = U.num(m.Valor) || U.num(m.Quantidade) * U.num(m.Preco);
          if (m.Tipo === 'aporte' || m.Tipo === 'compra') lotes.push({ data: m.Data, valor: v });
          else if (m.Tipo === 'resgate' || m.Tipo === 'venda') {
            let falta = v;
            for (const l of lotes) {
              if (falta <= 0) break;
              const atual = l.valor * Invest.fatorPeriodo(a, l.data, m.Data, ctx, fer);
              if (atual <= 0) continue;
              const tira = Math.min(atual, falta);
              realizado += tira - tira / atual * l.valor;
              l.valor -= l.valor * tira / atual;
              falta -= tira;
            }
          }
        });
        let valor = 0, custo = 0, ir = 0;
        lotes.forEach(l => {
          if (l.valor <= 0.005) return;
          const v = l.valor * Invest.fatorPeriodo(a, l.data, hoje, ctx, fer);
          valor += v; custo += l.valor;
          if (!a.Isento && a.Indexador !== 'POUP') ir += (v - l.valor) * Invest.aliquotaRF(U.diffDays(l.data, hoje)) / 100;
        });
        Object.assign(p, {
          quantidade: null, custo: U.round2(custo), valor: U.round2(valor), resultado: U.round2(valor - custo),
          resultadoPct: custo ? (valor - custo) / custo * 100 : null, realizado: U.round2(realizado), proventos: 0,
          irEstimado: U.round2(ir), liquido: U.round2(valor - ir), variacaoDesdeInicioPct: custo ? (valor - custo) / custo * 100 : null,
          variacaoDiaPct: null, descricaoTaxa: Invest.descricaoTaxa(a)
        });
      }
      return p;
    });
  },

  descricaoTaxa(a) {
    const t = U.num(a.Taxa);
    switch (a.Indexador) {
      case 'CDI': return (t || 100) + '% do CDI';
      case 'SELIC': return 'Selic' + (t ? ' + ' + t + '%' : '');
      case 'IPCA': return 'IPCA + ' + t + '%';
      case 'PRE': return t + '% a.a. prefixado';
      case 'POUP': return 'Poupança';
      default: return '';
    }
  },

  /** Totais, alocação por classe, melhor e pior. */
  resumo(pos) {
    const v = pos.filter(p => p.valor !== null && (p.valor > 0 || p.custo > 0));
    const total = v.reduce((s, p) => s + p.valor, 0);
    const custo = v.reduce((s, p) => s + p.custo, 0);
    const realizado = pos.reduce((s, p) => s + (p.realizado || 0), 0);
    const proventos = pos.reduce((s, p) => s + (p.proventos || 0), 0);
    const porClasse = {};
    v.forEach(p => { porClasse[p.nomeClasse] = (porClasse[p.nomeClasse] || 0) + p.valor; });
    const dia = v.filter(p => p.variacaoDiaPct !== null).reduce((s, p) => s + p.valor - p.valor / (1 + p.variacaoDiaPct / 100), 0);
    const ord = v.filter(p => p.resultadoPct !== null).sort((a, b) => b.resultadoPct - a.resultadoPct);
    return {
      total: U.round2(total), custo: U.round2(custo), resultado: U.round2(total - custo),
      resultadoPct: custo ? (total - custo) / custo * 100 : 0, realizado: U.round2(realizado), proventos: U.round2(proventos),
      variacaoDia: U.round2(dia), variacaoDiaPct: total - dia ? dia / (total - dia) * 100 : 0,
      alocacao: Object.keys(porClasse).map(k => ({ classe: k, valor: U.round2(porClasse[k]), pct: total ? porClasse[k] / total * 100 : 0 })).sort((a, b) => b.valor - a.valor),
      melhor: ord[0] || null, pior: ord.length > 1 ? ord[ord.length - 1] : null,
      semCotacao: pos.filter(p => p.semCotacao).map(p => p.ativo.Ticker)
    };
  },

  /**
   * Evolução diária da carteira desde o primeiro movimento, com rentabilidade por cotas (TWR)
   * e dois "e se": o mesmo dinheiro, nas mesmas datas, no CDI e no Ibovespa.
   */
  historico(ativos, movimentos, series, taxas, hoje, maxPontos) {
    if (!movimentos.length) return null;
    const ctx = Invest.ctxTaxas(taxas);
    const ini = movimentos.map(m => m.Data).sort()[0];
    const fer = U.feriadosEntre(ini, hoje);
    const porData = {};
    movimentos.forEach(m => { (porData[m.Data] = porData[m.Data] || []).push(m); });
    const ativoPor = {};
    ativos.forEach(a => { ativoPor[a.ID] = a; });
    const qtd = {}, lotes = {};
    const ibov = series.IBOV;
    let cdiVal = 0, ibovCotas = 0, idx = 100, idxCdi = 100, vAnt = 0;
    const pts = [];
    let aportes = 0;
    for (let d = ini; d <= hoje; d = U.addDays(d, 1)) {
      const util = U.ehDiaUtil(d, fer);
      // rende a renda fixa e o CDI de referência
      if (util) {
        Object.keys(lotes).forEach(id => { const a = ativoPor[id]; if (a) lotes[id] = lotes[id].map(v => v * Invest.fatorDia(a, d, null, ctx)); });
        const f = 1 + ctx.cdi(d) / 100;
        cdiVal *= f; idxCdi *= f;
      }
      // fluxos do dia (compra = dinheiro entrando na carteira)
      let fluxo = 0;
      (porData[d] || []).forEach(m => {
        const a = ativoPor[m.AtivoID];
        if (!a) return;
        const fx = a.Moeda === 'USD' ? (Invest.precoEm(series.USDBRL, d) || 0) : 1;
        if (Invest.ehMercado(a)) {
          const q = U.num(m.Quantidade), v = (q * U.num(m.Preco) + (m.Tipo === 'compra' ? U.num(m.Taxas) : -U.num(m.Taxas))) * fx;
          if (m.Tipo === 'compra') { qtd[a.ID] = (qtd[a.ID] || 0) + q; fluxo += v; }
          else if (m.Tipo === 'venda') { qtd[a.ID] = (qtd[a.ID] || 0) - q; fluxo -= v; }
          else if (m.Tipo === 'provento') fluxo -= U.num(m.Valor);
        } else {
          const v = U.num(m.Valor) || U.num(m.Quantidade) * U.num(m.Preco);
          lotes[a.ID] = lotes[a.ID] || [];
          if (m.Tipo === 'aporte' || m.Tipo === 'compra') { lotes[a.ID].push(v); fluxo += v; }
          else {
            const tot = lotes[a.ID].reduce((s, x) => s + x, 0);
            if (tot > 0) lotes[a.ID] = lotes[a.ID].map(x => x * Math.max(0, 1 - v / tot));
            fluxo -= v;
          }
        }
      });
      // valor de mercado no fim do dia
      let valor = 0;
      Object.keys(qtd).forEach(id => {
        const a = ativoPor[id];
        const p = Invest.precoEm(series[a.Ticker], d);
        if (p === null) return;
        const fx = a.Moeda === 'USD' ? (Invest.precoEm(series.USDBRL, d) || 0) : 1;
        valor += qtd[id] * p * fx;
      });
      Object.keys(lotes).forEach(id => { valor += lotes[id].reduce((s, x) => s + x, 0); });
      // benchmarks recebem o mesmo fluxo
      cdiVal += fluxo;
      const pIbov = Invest.precoEm(ibov, d);
      if (pIbov) ibovCotas += fluxo / pIbov;
      aportes += fluxo;
      if (vAnt > 0) idx *= (valor - fluxo) / vAnt;
      vAnt = valor;
      pts.push({ data: d, valor: U.round2(valor), aportes: U.round2(aportes), cdi: U.round2(cdiVal), ibov: pIbov ? U.round2(ibovCotas * pIbov) : null, indice: idx, indiceCdi: idxCdi });
    }
    const ult = pts[pts.length - 1];
    const max = maxPontos || 400;
    const passo = Math.max(1, Math.ceil(pts.length / max));
    const amostra = pts.filter((_, i) => i % passo === 0 || i === pts.length - 1);
    return {
      inicio: ini, pontos: amostra,
      rentabilidadePct: ult.indice - 100, cdiPct: ult.indiceCdi - 100,
      pctDoCdi: ult.indiceCdi > 100 ? (ult.indice - 100) / (ult.indiceCdi - 100) * 100 : null,
      valor: ult.valor, aportes: ult.aportes, seCdi: ult.cdi, seIbov: ult.ibov
    };
  }
};
