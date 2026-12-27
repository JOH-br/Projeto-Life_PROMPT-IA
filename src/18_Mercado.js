/**
 * 18_Mercado.js — cotações, histórico, notícias e indicadores do Banco Central.
 *
 * Parsers puros + busca por dois objetos globais com a mesma interface nos três ambientes:
 *   Http.getAll([url]) → [{code, text}]     (UrlFetchApp no Apps Script; arquivo gravado no preview)
 *   Kv.get(k) / Kv.put(k, v, segundos)      (CacheService no Apps Script; memória no preview)
 *
 * Fontes (todas públicas, sem chave):
 *   Yahoo Finance (v8/chart e v1/search) — ações B3 (.SA), FIIs, ETFs, BDRs, EUA, índices, câmbio, cripto em USD
 *   CoinGecko — cripto em reais (reserva)
 *   Banco Central (SGS) — CDI (12), Selic diária (11), meta Selic (432), IPCA mensal (433)
 *   Google Notícias (RSS) — manchetes em português
 */
const CRIPTOS = {
  BTC: ['bitcoin', 'Bitcoin'], ETH: ['ethereum', 'Ethereum'], SOL: ['solana', 'Solana'], BNB: ['binancecoin', 'BNB'],
  XRP: ['ripple', 'XRP'], ADA: ['cardano', 'Cardano'], DOGE: ['dogecoin', 'Dogecoin'], USDT: ['tether', 'Tether'],
  USDC: ['usd-coin', 'USD Coin'], LTC: ['litecoin', 'Litecoin'], DOT: ['polkadot', 'Polkadot'], AVAX: ['avalanche-2', 'Avalanche'],
  LINK: ['chainlink', 'Chainlink'], TRX: ['tron', 'TRON'], TON: ['the-open-network', 'Toncoin'], SHIB: ['shiba-inu', 'Shiba Inu'],
  POL: ['polygon-ecosystem-token', 'Polygon'], XLM: ['stellar', 'Stellar'], ATOM: ['cosmos', 'Cosmos'], UNI: ['uniswap', 'Uniswap']
};

const ETFS_B3 = ['BOVA11', 'BOVV11', 'BOVB11', 'IVVB11', 'SPXI11', 'SMAL11', 'HASH11', 'QBTC11', 'BITH11', 'ETHE11', 'NASD11', 'GOLD11', 'DIVO11', 'XINA11', 'ACWI11', 'EURP11', 'IMAB11', 'B5P211', 'FIXA11', 'IRFM11', 'LFTS11', 'ECOO11', 'PIBB11', 'BRAX11', 'TECK11', 'WRLD11', 'USTK11'];

const INDICES = {
  IBOV: ['^BVSP', 'Ibovespa', 'BRL'], IBOVESPA: ['^BVSP', 'Ibovespa', 'BRL'], SP500: ['^GSPC', 'S&P 500', 'USD'], 'S&P500': ['^GSPC', 'S&P 500', 'USD'],
  NASDAQ: ['^IXIC', 'Nasdaq', 'USD'], DOW: ['^DJI', 'Dow Jones', 'USD'], IFIX: ['IFIX.SA', 'IFIX', 'BRL'],
  DOLAR: ['BRL=X', 'Dólar (USD/BRL)', 'BRL'], USD: ['BRL=X', 'Dólar (USD/BRL)', 'BRL'], USDBRL: ['BRL=X', 'Dólar (USD/BRL)', 'BRL'],
  EURO: ['EURBRL=X', 'Euro (EUR/BRL)', 'BRL'], EUR: ['EURBRL=X', 'Euro (EUR/BRL)', 'BRL'], OURO: ['GC=F', 'Ouro (USD/oz)', 'USD'], PETROLEO: ['BZ=F', 'Petróleo Brent', 'USD']
};

const Mercado = {
  /** Descobre de onde vem a cotação a partir do que foi digitado. */
  normalizar(q) {
    const raw = String(q || '').trim();
    const up = U.fold(raw).toUpperCase().replace(/\s+/g, '');
    if (!up) throw new Error('Digite um ticker (ex.: PETR4, IVVB11, AAPL, BTC).');
    const ix = INDICES[up];
    if (ix) return { ticker: up === 'USD' || up === 'USDBRL' ? 'USDBRL' : up, yahoo: ix[0], nome: ix[1], moeda: ix[2], classe: 'indice' };
    if (up.charAt(0) === '^') return { ticker: up, yahoo: up, nome: up, moeda: 'USD', classe: 'indice' };
    const cr = CRIPTOS[up.replace(/-?(USD|BRL)$/, '')] || Object.keys(CRIPTOS).map(k => CRIPTOS[k]).find(c => U.fold(c[1]).toUpperCase().replace(/\s/g, '') === up || c[0].toUpperCase() === up);
    if (cr) {
      const sym = Object.keys(CRIPTOS).find(k => CRIPTOS[k] === cr);
      return { ticker: sym, yahoo: sym + '-USD', coingecko: cr[0], nome: cr[1], moeda: 'BRL', classe: 'cripto', converteUsd: true };
    }
    const b3 = up.replace(/\.SA$/, '');
    if (/^[A-Z]{4}\d{1,2}F?$/.test(b3)) {
      const t = b3.replace(/F$/, '');
      const fim = t.match(/\d+$/)[0];
      const classe = ETFS_B3.indexOf(t) >= 0 ? 'etf' : fim === '11' ? 'fii' : ['32', '33', '34', '35', '39'].indexOf(fim) >= 0 ? 'bdr' : 'acao';
      return { ticker: t, yahoo: t + '.SA', nome: t, moeda: 'BRL', classe };
    }
    return { ticker: up, yahoo: up, nome: up, moeda: 'USD', classe: 'exterior' };
  },

  // ── URLs (canônicas: o preview grava as respostas por URL) ─
  urlYahoo(sym, range) { return 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?range=' + (range || '2y') + '&interval=1d&events=div%7Csplit'; },
  urlYahooBusca(q) { return 'https://query2.finance.yahoo.com/v1/finance/search?q=' + encodeURIComponent(q) + '&quotesCount=8&newsCount=6&lang=pt-BR&region=BR'; },
  urlCoinGecko(id, dias) { return 'https://api.coingecko.com/api/v3/coins/' + id + '/market_chart?vs_currency=brl&days=' + (dias || 365) + '&interval=daily'; },
  urlCoinGeckoBusca(q) { return 'https://api.coingecko.com/api/v3/search?query=' + encodeURIComponent(q); },
  urlBcb(serie, desde, ate) {
    const br = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
    return 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.' + serie + '/dados?formato=json&dataInicial=' + br(desde) + '&dataFinal=' + br(ate);
  },
  urlNoticias(q) { return 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=pt-BR&gl=BR&ceid=BR:pt-419'; },

  /** Menor faixa do Yahoo que cobre desde a data. */
  rangeDesde(iso, hoje) {
    const dias = U.diffDays(iso, hoje);
    return dias <= 360 ? '1y' : dias <= 720 ? '2y' : dias <= 1800 ? '5y' : dias <= 3600 ? '10y' : 'max';
  },

  // ── parsers ──────────────────────────────────────────────
  parseYahoo(text) {
    const j = JSON.parse(text);
    const r = j && j.chart && j.chart.result && j.chart.result[0];
    if (!r) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || 'Sem dados');
    const meta = r.meta || {};
    const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
    const off = Number(meta.gmtoffset) || 0;
    const out = { symbol: meta.symbol, nome: meta.longName || meta.shortName || meta.symbol, moeda: meta.currency || 'BRL', tipo: meta.instrumentType || '', datas: [], o: [], h: [], l: [], c: [], v: [], div: [] };
    const iso = ts => new Date((ts + off) * 1000).toISOString().slice(0, 10);
    (r.timestamp || []).forEach((ts, i) => {
      const c = q.close && q.close[i];
      if (c === null || c === undefined) return;
      const d = iso(ts);
      if (out.datas.length && out.datas[out.datas.length - 1] === d) { out.c[out.c.length - 1] = c; return; }
      out.datas.push(d);
      out.c.push(c);
      out.o.push(q.open ? (q.open[i] === null ? c : q.open[i]) : c);
      out.h.push(q.high ? (q.high[i] === null ? c : q.high[i]) : c);
      out.l.push(q.low ? (q.low[i] === null ? c : q.low[i]) : c);
      out.v.push(q.volume ? (q.volume[i] || 0) : 0);
    });
    const dv = (r.events && r.events.dividends) || {};
    out.div = Object.keys(dv).map(k => ({ data: iso(dv[k].date), valor: dv[k].amount })).sort((a, b) => (a.data < b.data ? -1 : 1));
    const sp = (r.events && r.events.splits) || {};
    out.splits = Object.keys(sp).map(k => ({ data: iso(sp[k].date), fator: (Number(sp[k].numerator) || 1) / (Number(sp[k].denominator) || 1), texto: sp[k].splitRatio || (sp[k].numerator + ':' + sp[k].denominator) }))
      .filter(x => x.fator > 0 && x.fator !== 1).sort((a, b) => (a.data < b.data ? -1 : 1));
    out.preco = meta.regularMarketPrice || out.c[out.c.length - 1];
    if (out.datas.length && meta.regularMarketTime) {
      const dm = iso(meta.regularMarketTime);
      if (dm === out.datas[out.datas.length - 1]) out.c[out.c.length - 1] = out.preco;
    }
    out.max52 = meta.fiftyTwoWeekHigh || null;
    out.min52 = meta.fiftyTwoWeekLow || null;
    return out;
  },

  parseCoinGecko(text) {
    const j = JSON.parse(text);
    if (!j || !j.prices) throw new Error((j && j.status && j.status.error_message) || 'Sem dados');
    const out = { datas: [], c: [], moeda: 'BRL', div: [] };
    j.prices.forEach(([ms, p]) => {
      const d = new Date(ms).toISOString().slice(0, 10);
      if (out.datas.length && out.datas[out.datas.length - 1] === d) out.c[out.c.length - 1] = p;
      else { out.datas.push(d); out.c.push(p); }
    });
    out.h = out.c.slice(); out.l = out.c.slice(); out.o = out.c.slice(); out.v = out.c.map(() => 0);
    out.preco = out.c[out.c.length - 1];
    return out;
  },

  parseBcb(text) {
    const j = JSON.parse(text);
    if (!Array.isArray(j)) throw new Error('Resposta inesperada do Banco Central');
    return j.map(x => ({ data: U.toIso(x.data), valor: U.num(String(x.valor).replace('.', ',')) }));
  },

  decodificar(s) {
    return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').trim();
  },

  parseRss(xml) {
    const itens = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = re.exec(xml)) && itens.length < 30) {
      const b = m[1];
      const tag = t => { const x = b.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>')); return x ? Mercado.decodificar(x[1]) : ''; };
      let titulo = tag('title');
      const fonte = tag('source');
      if (fonte && titulo.slice(-fonte.length - 3) === ' - ' + fonte) titulo = titulo.slice(0, -fonte.length - 3);
      const pub = tag('pubDate');
      const ts = pub ? Date.parse(pub) : null;
      itens.push({ titulo, link: tag('link'), fonte, ts: isNaN(ts) ? null : ts });
    }
    return itens.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  },

  parseYahooBusca(text) {
    const j = JSON.parse(text);
    const quotes = (j.quotes || []).filter(q => q.symbol && /EQUITY|ETF|INDEX|MUTUALFUND|CRYPTOCURRENCY|CURRENCY|FUTURE/.test(q.quoteType || ''))
      .map(q => ({ symbol: q.symbol, nome: q.longname || q.shortname || q.symbol, tipo: q.typeDisp || q.quoteType, bolsa: q.exchDisp || q.exchange || '', setor: q.sector || '' }));
    const news = (j.news || []).map(n => ({ titulo: n.title, link: n.link, fonte: n.publisher, ts: n.providerPublishTime ? n.providerPublishTime * 1000 : null }));
    return { quotes, news };
  },

  // ── busca com cache ──────────────────────────────────────
  _get(urls) {
    return Http.getAll(urls).map((r, i) => ({ url: urls[i], code: r.code, text: r.text }));
  },

  cache(chave, seg, fn) {
    const v = Kv.get(chave);
    if (v !== null && v !== undefined) return v;
    const out = fn();
    if (out !== null && out !== undefined) Kv.put(chave, out, seg);
    return out;
  },

  /** Histórico diário {datas, c, h, l, v, div, nome, moeda, fonte}. Cripto sai em reais. */
  historico(info, range) {
    range = range || '2y';
    return Mercado.cache('h:' + info.ticker + ':' + range, 1800, () => {
      if (info.classe === 'cripto') {
        const [a, b] = Mercado._get([Mercado.urlYahoo(info.yahoo, range), Mercado.urlYahoo('BRL=X', range)]);
        if (a.code === 200 && b.code === 200) {
          try {
            const s = Mercado.parseYahoo(a.text), fx = Mercado.parseYahoo(b.text);
            const conv = Mercado.converter(s, fx);
            return Object.assign(conv, { nome: info.nome, moeda: 'BRL', fonte: 'Yahoo (USD × dólar)' });
          } catch (e) { /* cai para a CoinGecko */ }
        }
        const [g] = Mercado._get([Mercado.urlCoinGecko(info.coingecko, 365)]);
        if (g.code !== 200) throw new Error('Cotação indisponível agora (' + g.code + '). Tente mais tarde.');
        return Object.assign(Mercado.parseCoinGecko(g.text), { nome: info.nome, fonte: 'CoinGecko' });
      }
      const [r] = Mercado._get([Mercado.urlYahoo(info.yahoo, range)]);
      if (r.code !== 200) throw new Error(r.code === 404 ? 'Ticker não encontrado: ' + info.ticker : 'Cotação indisponível agora (' + r.code + '). Tente mais tarde.');
      const s = Mercado.parseYahoo(r.text);
      return Object.assign(s, { nome: info.nome !== info.ticker ? info.nome : s.nome, fonte: 'Yahoo Finance' });
    });
  },

  /** Converte uma série em USD para BRL pelo dólar do mesmo dia (ou o último conhecido). */
  converter(s, fx) {
    const out = { datas: [], c: [], h: [], l: [], o: [], v: [], div: [] };
    let j = 0, taxa = null;
    for (let i = 0; i < s.datas.length; i++) {
      while (j < fx.datas.length && fx.datas[j] <= s.datas[i]) { taxa = fx.c[j]; j++; }
      if (taxa === null) continue;
      out.datas.push(s.datas[i]);
      out.c.push(s.c[i] * taxa); out.h.push(s.h[i] * taxa); out.l.push(s.l[i] * taxa); out.o.push(s.o[i] * taxa); out.v.push(s.v[i]);
    }
    out.preco = out.c[out.c.length - 1];
    return out;
  },

  noticias(info) {
    return Mercado.cache('n:' + info.ticker, 7200, () => {
      const q = info.classe === 'cripto' ? info.nome + ' criptomoeda'
        : info.classe === 'indice' ? info.nome
        : /\.SA$/.test(info.yahoo) ? info.ticker + (info.nome && info.nome !== info.ticker ? ' OR "' + String(info.nome).split(/\s+/).slice(0, 2).join(' ') + '"' : '')
        : info.ticker + ' stock';
      const [r] = Mercado._get([Mercado.urlNoticias(q)]);
      if (r.code !== 200) return [];
      return Mercado.parseRss(r.text).slice(0, 15);
    }) || [];
  },

  /** Séries do BCB como mapa {data: valor}. */
  serieBcb(serie, desde, hoje) {
    const ini = desde < U.addDays(hoje, -3650) ? U.addDays(hoje, -3650) : desde;
    return Mercado.cache('b:' + serie + ':' + ini, 21600, () => {
      const [r] = Mercado._get([Mercado.urlBcb(serie, ini, hoje)]);
      if (r.code !== 200) return null;
      const m = {};
      Mercado.parseBcb(r.text).forEach(x => { if (x.data <= hoje) m[x.data] = x.valor; });
      return m;
    }) || {};
  },

  /** Taxas para a renda fixa da carteira (CDI e Selic diários, IPCA mensal). */
  taxas(desde, hoje) {
    const ini = U.addDays(desde, -5);
    const ipcaD = Mercado.serieBcb(433, ini.slice(0, 7) + '-01', hoje);
    const ipca = {};
    Object.keys(ipcaD).forEach(d => { ipca[d.slice(0, 7)] = ipcaD[d]; });
    return { cdi: Mercado.serieBcb(12, ini, hoje), selic: Mercado.serieBcb(11, ini, hoje), ipca };
  },

  /** Painel macro: Selic, CDI e IPCA de 12 meses, dólar e tendência dos mercados. */
  macro(hoje) {
    return Mercado.cache('macro:' + hoje, 21600, () => {
      const out = { hoje };
      const sel = Mercado.serieBcb(432, U.addDays(hoje, -400), hoje);
      const ks = Object.keys(sel).sort();
      if (ks.length) {
        out.selic = sel[ks[ks.length - 1]];
        const ant = Invest.ultimoAte(sel, U.addDays(hoje, -180));
        out.selic6m = ant;
        out.selicTendencia = ant === null ? 0 : U.clamp((out.selic - ant) / 2, -1, 1); // +1 = subindo 2 p.p.
      }
      const cdi = Mercado.serieBcb(12, U.addDays(hoje, -370), hoje);
      const dc = Object.keys(cdi).sort().filter(d => d > U.addDays(hoje, -365));
      if (dc.length) out.cdi12m = (dc.reduce((f, d) => f * (1 + cdi[d] / 100), 1) - 1) * 100;
      if (dc.length) out.cdiAnual = (Math.pow(1 + cdi[dc[dc.length - 1]] / 100, 252) - 1) * 100;
      const ip = Mercado.serieBcb(433, U.addDays(hoje, -400).slice(0, 7) + '-01', hoje);
      const ki = Object.keys(ip).sort().slice(-12);
      if (ki.length) { out.ipca12m = (ki.reduce((f, d) => f * (1 + ip[d] / 100), 1) - 1) * 100; out.ipcaMes = ip[ki[ki.length - 1]]; out.ipcaRef = ki[ki.length - 1]; }
      const refs = [['ibov', '^BVSP', 'Ibovespa'], ['dolar', 'BRL=X', 'Dólar'], ['sp500', '^GSPC', 'S&P 500'], ['btc', 'BTC-USD', 'Bitcoin (US$)']];
      const rs = Mercado._get(refs.map(r => Mercado.urlYahoo(r[1], '1y')));
      out.mercados = [];
      rs.forEach((r, i) => {
        if (r.code !== 200) return;
        try {
          const s = Mercado.parseYahoo(r.text);
          const t = Quant.tendencia(s.c, Math.min(90, s.c.length));
          out.mercados.push({ id: refs[i][0], nome: refs[i][2], preco: s.c[s.c.length - 1], d1: Quant.ret(s.c, 1), m1: Quant.ret(s.c, 21), a1: Quant.ret(s.c, Math.min(250, s.c.length - 1)), tendenciaAnualPct: t.anualPct, r2: t.r2, serie: s.c.slice(-120).map(v => Math.round(v * 100) / 100) });
          Kv.put('ref:' + refs[i][0], { datas: s.datas, c: s.c }, 21600);
        } catch (e) { /* ignora a referência que falhou */ }
      });
      return out;
    });
  },

  /** Série do mercado de referência para uma classe (macro e beta). */
  referencia(info, hoje) {
    const id = info.classe === 'cripto' ? 'btc' : info.classe === 'exterior' || info.classe === 'bdr' ? 'sp500' : 'ibov';
    let s = Kv.get('ref:' + id);
    if (!s) { Mercado.macro(hoje); s = Kv.get('ref:' + id); }
    return s ? { id, serie: s } : null;
  },

  /** Busca por nome ou ticker (Yahoo + CoinGecko). */
  buscar(q) {
    const termo = String(q || '').trim();
    if (termo.length < 2) return { resultados: [], noticias: [] };
    return Mercado.cache('s:' + U.fold(termo), 3600, () => {
      const rs = Mercado._get([Mercado.urlYahooBusca(termo), Mercado.urlCoinGeckoBusca(termo)]);
      const out = { resultados: [], noticias: [] };
      try { Mercado.normalizar(termo); out.resultados.push({ ticker: Mercado.normalizar(termo).ticker, nome: Mercado.normalizar(termo).nome, tipo: 'digitado', bolsa: '' }); } catch (e) { /* nada */ }
      if (rs[0].code === 200) {
        const y = Mercado.parseYahooBusca(rs[0].text);
        y.quotes.forEach(x => {
          const t = /\.SA$/.test(x.symbol) ? x.symbol.replace(/\.SA$/, '') : x.symbol;
          if (/^[A-Z]{4}\d{1,2}[A-Z]$/.test(t)) return; // fracionário/opções
          if (!out.resultados.some(r => r.ticker === t)) out.resultados.push({ ticker: t, nome: x.nome, tipo: x.tipo, bolsa: x.bolsa, setor: x.setor });
        });
        out.noticias = y.news;
      }
      if (rs[1].code === 200) {
        try {
          (JSON.parse(rs[1].text).coins || []).slice(0, 4).forEach(c => {
            const sym = String(c.symbol || '').toUpperCase();
            if (CRIPTOS[sym] && !out.resultados.some(r => r.ticker === sym)) out.resultados.push({ ticker: sym, nome: c.name, tipo: 'Cripto', bolsa: 'rank #' + (c.market_cap_rank || '?') });
          });
        } catch (e) { /* ignora */ }
      }
      out.resultados = out.resultados.slice(0, 10);
      return out;
    });
  }
};
