/**
 * 21_SvcMais.js — casos de uso dos módulos novos (benefícios, investimentos, mercado, planos,
 * ideias, metas, hábitos, saúde, documentos, notas, agenda, lançamento por texto, rotina diária).
 * Mesma regra do 20_Services.js: só falam com Db, Http, Kv e as funções puras.
 */
Object.assign(Svc, {
  // ── Benefícios (FGTS, 13º, férias, rescisão) ───────────────
  feriasRegistradas() {
    return Db.all('FERIAS').sort((a, b) => (a.Inicio < b.Inicio ? -1 : 1));
  },

  beneficios(p) {
    p = p || {};
    const hoje = Db.today();
    const r = Beneficios.resumo(Svc.registrosPonto(), Svc.payrollConfig(), hoje, Svc.feriasRegistradas(), { ferias: p.ferias, rescisao: p.rescisao });
    r.registradas = Svc.feriasRegistradas();
    return r;
  },

  salvarFerias(p) {
    const inicio = U.toIso(p.Inicio);
    if (!inicio) throw new Error('Informe o início das férias.');
    const dias = U.num(p.Dias);
    if (dias < 5) throw new Error('Cada período de férias tem no mínimo 5 dias (art. 134 §1º).');
    const sim = Beneficios.ferias(Svc.registrosPonto(), Svc.payrollConfig(), Db.today(), { inicio, dias, abonoDias: p.AbonoDias, adiantar13: p.Adiantar13, periodo: p.Periodo }, Svc.feriasRegistradas().filter(f => f.ID !== p.ID));
    const reg = { Periodo: sim.periodo.n, Inicio: sim.inicio, Dias: sim.dias, AbonoDias: sim.abonoDias, Adiantar13: !!p.Adiantar13, Obs: p.Obs || '' };
    const f = p.ID ? Db.update('FERIAS', p.ID, reg) : Db.insert('FERIAS', reg);
    // receita prevista: pagamento das férias 2 dias antes
    const origem = 'FER:' + f.ID;
    const ex = Db.all('FIN_Receitas').find(r => r.Origem === origem);
    const rec = { Descricao: 'Férias ' + sim.inicio.split('-').reverse().slice(0, 2).join('/') + ' (' + sim.dias + 'd' + (sim.abonoDias ? ' + ' + sim.abonoDias + ' vendidos' : '') + ')', Tipo: 'Salário', Previsto: sim.liquido, Data: sim.dataPagamento, Competencia: U.comp(sim.dataPagamento) };
    if (ex) Db.update('FIN_Receitas', ex.ID, rec); else Db.insert('FIN_Receitas', Object.assign({ ID: 'o:' + origem, Recebido: 0, Origem: origem, RecebidoEm: '' }, rec));
    return { ferias: f, simulacao: sim };
  },

  excluirFerias(p) {
    Db.removeWhere('FIN_Receitas', r => r.Origem === 'FER:' + p.ID && !(U.num(r.Recebido) > 0));
    return Db.remove('FERIAS', p.ID);
  },

  /** Lança as duas parcelas do 13º do ano como receitas previstas. */
  lancar13(p) {
    const ano = Number((p && p.ano) || Db.today().slice(0, 4));
    const d = Beneficios.decimoTerceiro(ano, Svc.registrosPonto(), Svc.payrollConfig(), Db.today());
    if (!d) throw new Error('Sem 13º neste ano.');
    const todas = Db.all('FIN_Receitas');
    return [['13:' + ano + ':1', '13º ' + ano + ' — 1ª parcela', d.primeira.valor, d.primeira.data], ['13:' + ano + ':2', '13º ' + ano + ' — 2ª parcela', d.segunda.valor, d.segunda.data]].map(([origem, desc, v, data]) => {
      const ex = todas.find(r => r.Origem === origem);
      const reg = { Descricao: desc, Tipo: 'Salário', Previsto: v, Data: data, Competencia: U.comp(data) };
      return ex ? Db.update('FIN_Receitas', ex.ID, reg) : Db.insert('FIN_Receitas', Object.assign({ ID: 'o:' + origem, Recebido: 0, Origem: origem, RecebidoEm: '' }, reg));
    });
  },

  salvarBeneficiosConfig(p) {
    const atual = Db.cfg('payroll', {});
    atual.beneficios = Object.assign({}, atual.beneficios || {}, p || {});
    Db.setCfg('payroll', atual);
    return Beneficios.config(atual);
  },

  // ── Investimentos ──────────────────────────────────────────
  infoAtivo(a) {
    if (!Invest.ehMercado(a)) return null;
    const i = Mercado.normalizar(a.Ticker);
    return Object.assign(i, { classe: i.classe === 'indice' ? a.Classe : i.classe });
  },

  /** Busca as séries de que a carteira precisa (com cache). */
  seriesCarteira(ativos, movs, hoje) {
    const series = {}, erros = [];
    const primeira = {};
    movs.forEach(m => { if (!primeira[m.AtivoID] || m.Data < primeira[m.AtivoID]) primeira[m.AtivoID] = m.Data; });
    const ini = movs.map(m => m.Data).sort()[0] || hoje;
    let temUsd = false;
    ativos.forEach(a => {
      if (!Invest.ehMercado(a)) return;
      if (a.Moeda === 'USD') temUsd = true;
      try {
        const s = Mercado.historico(Svc.infoAtivo(a), Mercado.rangeDesde(primeira[a.ID] || hoje, hoje));
        series[a.Ticker] = { datas: s.datas, c: s.c, div: s.div || [] };
      } catch (e) { erros.push(a.Ticker + ': ' + e.message); }
    });
    const range = Mercado.rangeDesde(ini, hoje);
    if (temUsd) { try { const s = Mercado.historico(Mercado.normalizar('USD'), range); series.USDBRL = { datas: s.datas, c: s.c }; } catch (e) { erros.push('Dólar: ' + e.message); } }
    try { const s = Mercado.historico(Mercado.normalizar('IBOV'), range); series.IBOV = { datas: s.datas, c: s.c }; } catch (e) { /* benchmark opcional */ }
    let taxas = {};
    try { taxas = Mercado.taxas(ini, hoje); } catch (e) { erros.push('Banco Central: ' + e.message); }
    return { series, taxas, erros };
  },

  carteira(p) {
    const hoje = Db.today();
    const ativos = Db.all('INV_Ativos');
    const movs = Db.all('INV_Movimentos');
    const { series, taxas, erros } = Svc.seriesCarteira(ativos, movs, hoje);
    const pos = Invest.posicoes(ativos, movs, series, taxas, hoje);
    const resumo = Invest.resumo(pos);
    let hist = null;
    try { hist = Invest.historico(ativos, movs, series, taxas, hoje, (p && p.pontos) || 300); } catch (e) { erros.push('Histórico: ' + e.message); }
    // Foto do dia: a rotina diária sempre grava; abrir a tela grava no máximo 1×/hora
    // (cada gravação invalida o cache das telas no servidor).
    const semFoto = !Db.all('INV_Snapshots').some(s => s.Data === hoje);
    if (resumo.total > 0 && ((p && p.foto) || semFoto || !Kv.get('foto:' + hoje))) {
      Svc.gravarSnapshot(hoje, resumo, hist, pos);
      Kv.put('foto:' + hoje, 1, 3600);
    }
    const snaps = Db.all('INV_Snapshots').sort((a, b) => (a.Data < b.Data ? -1 : 1)).slice(-90);
    return {
      hoje, ativos, posicoes: pos.map(x => Object.assign({}, x, { movimentosLista: movs.filter(m => m.AtivoID === x.ativo.ID).sort((a, b) => (a.Data < b.Data ? 1 : -1)) })),
      resumo, historico: hist, erros, snapshots: snaps, classes: CLASSES_INV, indexadores: INDEXADORES,
      alertas: Db.all('MKT_Alertas').filter(a => !a.Lido).sort((a, b) => (a.DataHora < b.DataHora ? 1 : -1)).slice(0, 20)
    };
  },

  gravarSnapshot(hoje, resumo, hist, pos) {
    const reg = {
      Data: hoje, Total: resumo.total, Custo: resumo.custo, Resultado: resumo.resultado,
      RentabilidadePct: hist ? Math.round(hist.rentabilidadePct * 100) / 100 : 0, CdiPct: hist ? Math.round(hist.cdiPct * 100) / 100 : 0,
      Detalhe: pos.filter(x => x.valor).map(x => ({ t: x.ativo.Ticker, v: x.valor, p: x.preco }))
    };
    const ex = Db.all('INV_Snapshots').find(s => s.Data === hoje);
    return ex ? Db.update('INV_Snapshots', ex.ID, reg) : Db.insert('INV_Snapshots', Object.assign({ ID: 'S' + hoje }, reg));
  },

  salvarAtivo(p) {
    if (!p.Ticker) throw new Error('Informe o ticker ou o nome do investimento.');
    const classe = CLASSES_INV[p.Classe] ? p.Classe : 'acao';
    const reg = {
      Ticker: CLASSES_INV[classe].mercado ? String(p.Ticker).trim().toUpperCase().replace(/\.SA$/, '') : String(p.Ticker).trim(),
      Nome: p.Nome || '', Classe: classe, Moeda: p.Moeda || 'BRL', Indexador: p.Indexador || '', Taxa: U.num(p.Taxa),
      Vencimento: U.toIso(p.Vencimento), Isento: !!p.Isento, Corretora: p.Corretora || '', Obs: p.Obs || ''
    };
    if (CLASSES_INV[classe].mercado) {
      const info = Mercado.normalizar(reg.Ticker);
      reg.Ticker = info.ticker;
      if (!p.Moeda) reg.Moeda = info.classe === 'exterior' ? 'USD' : 'BRL';
      if (!reg.Nome) reg.Nome = info.nome;
    } else if (!reg.Indexador) reg.Indexador = classe === 'poupanca' ? 'POUP' : classe === 'tesouro' ? 'SELIC' : 'CDI';
    return p.ID ? Db.update('INV_Ativos', p.ID, reg) : Db.insert('INV_Ativos', reg);
  },

  excluirAtivo(p) {
    Db.removeWhere('INV_Movimentos', m => m.AtivoID === p.ID);
    return Db.remove('INV_Ativos', p.ID);
  },

  /**
   * Lança compra/venda/provento/aporte/resgate. Sem AtivoID, cria o ativo pelo ticker.
   * Compra sem preço usa o fechamento do dia informado (dá para lançar "investi há 10 dias").
   */
  movimentar(p) {
    let ativo = p.AtivoID ? Db.all('INV_Ativos').find(a => a.ID === p.AtivoID) : null;
    if (!ativo) {
      const t = String(p.Ticker || '').trim();
      if (!t) throw new Error('Informe o ativo.');
      const classe = CLASSES_INV[p.Classe] ? p.Classe : null;
      const mercado = classe ? CLASSES_INV[classe].mercado : true;
      const chave = mercado ? Mercado.normalizar(t).ticker : t;
      ativo = Db.all('INV_Ativos').find(a => U.fold(a.Ticker) === U.fold(chave)) ||
        Svc.salvarAtivo({ Ticker: t, Classe: classe || Mercado.normalizar(t).classe, Nome: p.Nome, Indexador: p.Indexador, Taxa: p.Taxa, Isento: p.Isento, Vencimento: p.Vencimento });
    }
    const data = U.toIso(p.Data) || Db.today();
    if (data > Db.today()) throw new Error('A data não pode ser no futuro.');
    const tipo = p.Tipo || (Invest.ehMercado(ativo) ? 'compra' : 'aporte');
    const reg = { AtivoID: ativo.ID, Data: data, Tipo: tipo, Quantidade: U.num(p.Quantidade), Preco: U.num(p.Preco), Taxas: U.num(p.Taxas), Valor: U.num(p.Valor), Obs: p.Obs || '' };
    if (Invest.ehMercado(ativo) && (tipo === 'compra' || tipo === 'venda')) {
      if (reg.Quantidade <= 0 && reg.Valor > 0 && !reg.Preco) {
        // "investi R$ 500 em BTC": quantidade pelo preço do dia
        reg.Preco = Svc.precoNoDia(ativo, data);
        reg.Quantidade = reg.Valor / reg.Preco;
      }
      if (reg.Quantidade <= 0) throw new Error('Informe a quantidade (ou o valor investido).');
      if (!reg.Preco) reg.Preco = Svc.precoNoDia(ativo, data);
      reg.Valor = U.round2(reg.Quantidade * reg.Preco);
    } else if (tipo === 'provento' || !Invest.ehMercado(ativo)) {
      if (reg.Valor <= 0) throw new Error('Informe o valor.');
    }
    return p.ID ? Db.update('INV_Movimentos', p.ID, reg) : Db.insert('INV_Movimentos', reg);
  },

  precoNoDia(ativo, data) {
    const s = Mercado.historico(Svc.infoAtivo(ativo), Mercado.rangeDesde(data, Db.today()));
    const p = Invest.precoEm(s, data);
    if (!p) throw new Error('Não achei a cotação de ' + ativo.Ticker + ' em ' + data.split('-').reverse().join('/') + '. Informe o preço.');
    return Math.round(p * 1e6) / 1e6;
  },

  excluirMovimento(p) { return Db.remove('INV_Movimentos', p.ID); },

  // ── Mercado ────────────────────────────────────────────────
  pesosQuant() { return Object.assign({}, QUANT_PESOS, Db.cfg('quantPesos', {})); },

  salvarPesos(p) {
    const novo = {};
    Object.keys(QUANT_PESOS).forEach(k => { if (p[k] !== undefined) novo[k] = U.clamp(U.num(p[k]), 0, 100); });
    Db.setCfg('quantPesos', novo);
    return Svc.pesosQuant();
  },

  eventosAtivos(info, hoje) {
    return Db.all('MKT_Eventos').filter(e => (!e.Inicio || e.Inicio <= hoje) && (!e.Fim || e.Fim >= hoje)).filter(e => {
      const alvo = U.fold(e.Alvo || 'todos');
      return alvo === 'todos' || alvo === '' || alvo === U.fold(info.ticker) || alvo === 'classe:' + info.classe;
    });
  },

  analisar(p) {
    const hoje = Db.today();
    const info = Mercado.normalizar(p.ticker);
    const serie = Mercado.historico(info, '5y');
    let noticias = [], macro = {}, ref = null;
    const avisos = [];
    try { noticias = Mercado.noticias(Object.assign({}, info, { nome: serie.nome || info.nome })); } catch (e) { avisos.push('Notícias indisponíveis agora.'); }
    try { macro = Mercado.macro(hoje) || {}; } catch (e) { avisos.push('Indicadores do Banco Central indisponíveis agora.'); }
    try { ref = Mercado.referencia(info, hoje); } catch (e) { ref = null; }
    const eventos = Svc.eventosAtivos(info, hoje);
    let refRet = null;
    if (ref && ref.serie && ref.id !== (info.classe === 'cripto' && info.ticker === 'BTC' ? 'btc' : '')) {
      const mapa = {};
      ref.serie.datas.forEach((d, i) => { mapa[d] = ref.serie.c[i]; });
      const a = [], b = [];
      for (let i = Math.max(1, serie.datas.length - 252); i < serie.datas.length; i++) {
        const d0 = serie.datas[i - 1], d1 = serie.datas[i];
        if (mapa[d0] && mapa[d1]) { a.push(Math.log(mapa[d1] / mapa[d0])); b.push(Math.log(serie.c[i] / serie.c[i - 1])); }
      }
      if (a.length > 30) refRet = { a, b };
    }
    const selic = ['acao', 'fii', 'etf'].indexOf(info.classe) >= 0 ? macro.selicTendencia : 0;
    const analise = Quant.analisar(serie, {
      noticias, ref: ref && ref.serie ? ref.serie.c : null, selicTendencia: selic, eventos, pesos: Svc.pesosQuant(),
      hojeMs: Date.parse(hoje + 'T21:00:00Z')
    });
    if (refRet) analise.beta = Quant.correlacaoBeta(refRet.a, refRet.b);
    const watch = Db.all('MKT_Watchlist').find(w => w.Ticker === info.ticker);
    if (watch && Svc.watchVencida(watch)) Svc.atualizarWatch(watch, analise, serie);
    const ativo = Db.all('INV_Ativos').find(a => a.Ticker === info.ticker);
    return {
      info, nome: serie.nome || info.nome, moeda: serie.moeda, fonte: serie.fonte, analise, noticias: analise.sentimento.itens,
      macro: { selic: macro.selic, selicTendencia: macro.selicTendencia, cdi12m: macro.cdi12m, ipca12m: macro.ipca12m },
      referencia: ref ? ref.id : null, eventos, naWatchlist: !!watch, watch: watch || null, naCarteira: !!ativo, avisos,
      pesos: Svc.pesosQuant(), fatoresNomes: QUANT_FATORES
    };
  },

  /** A nota guardada na watchlist tem mais de 1 hora (ou nunca foi calculada)? */
  watchVencida(w) {
    const t = String(w.AtualizadoEm || '');
    if (!t || t.slice(0, 10) !== Db.today()) return true;
    const min = s => Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
    return Math.abs(min(Db.now()) - min(t)) >= 60;
  },

  atualizarWatch(w, an, serie) {
    return Db.update('MKT_Watchlist', w.ID, {
      UltimoPreco: an.preco, UltimoScore: an.score, UltimoSinal: an.sinal.id, Variacao1d: an.retornos.d1 === null ? 0 : Math.round(an.retornos.d1 * 10000) / 100,
      AtualizadoEm: Db.now(), Nome: w.Nome || serie.nome || ''
    });
  },

  watchlist() {
    return Db.all('MKT_Watchlist').sort((a, b) => (a.Ticker < b.Ticker ? -1 : 1));
  },

  salvarWatch(p) {
    const info = Mercado.normalizar(p.Ticker);
    const ex = Db.all('MKT_Watchlist').find(w => w.Ticker === info.ticker);
    const reg = { Ticker: info.ticker, Nome: p.Nome || (ex && ex.Nome) || info.nome, Classe: info.classe, AlvoCompra: U.num(p.AlvoCompra), AlvoVenda: U.num(p.AlvoVenda), Obs: p.Obs || '' };
    return ex ? Db.update('MKT_Watchlist', ex.ID, reg) : Db.insert('MKT_Watchlist', reg);
  },

  excluirWatch(p) { return Db.remove('MKT_Watchlist', p.ID); },

  macro() { return Mercado.macro(Db.today()); },

  buscar(p) { return Mercado.buscar(p.q); },

  salvarEvento(p) {
    if (!p.Titulo) throw new Error('Descreva o acontecimento.');
    const reg = { Titulo: String(p.Titulo).trim(), Alvo: p.Alvo || 'todos', Peso: U.clamp(U.num(p.Peso), -3, 3), Inicio: U.toIso(p.Inicio) || Db.today(), Fim: U.toIso(p.Fim) || U.addDays(Db.today(), 30), Obs: p.Obs || '' };
    return p.ID ? Db.update('MKT_Eventos', p.ID, reg) : Db.insert('MKT_Eventos', reg);
  },
  excluirEvento(p) { return Db.remove('MKT_Eventos', p.ID); },
  eventos() { return Db.all('MKT_Eventos').sort((a, b) => (a.Inicio < b.Inicio ? 1 : -1)); },

  alertas(p) {
    const todos = Db.all('MKT_Alertas').sort((a, b) => (a.DataHora < b.DataHora ? 1 : -1));
    return (p && p.todos) ? todos.slice(0, 100) : todos.filter(a => !a.Lido);
  },
  marcarAlertasLidos() {
    Db.all('MKT_Alertas').filter(a => !a.Lido).forEach(a => Db.update('MKT_Alertas', a.ID, { Lido: true }));
    return true;
  },

  /** Cria um alerta se ainda não existe o mesmo (ticker + título) hoje. */
  alertar(ticker, nivel, titulo, texto) {
    const hoje = Db.today();
    const ja = Db.all('MKT_Alertas').some(a => a.Ticker === ticker && a.Titulo === titulo && String(a.DataHora).slice(0, 10) === hoje);
    if (ja) return null;
    return Db.insert('MKT_Alertas', { DataHora: Db.now(), Ticker: ticker, Nivel: nivel, Titulo: titulo, Texto: texto, Lido: false });
  },

  /** Revisa watchlist + ativos da carteira: atualiza score e gera alertas. */
  rotinaMercado() {
    const tickers = {};
    Svc.watchlist().forEach(w => { tickers[w.Ticker] = w; });
    Db.all('INV_Ativos').filter(Invest.ehMercado).forEach(a => { if (!tickers[a.Ticker]) tickers[a.Ticker] = null; });
    const res = [];
    Object.keys(tickers).forEach(t => {
      try {
        const antes = tickers[t] ? tickers[t].UltimoSinal : '';
        const r = Svc.analisar({ ticker: t });
        const an = r.analise;
        const w = tickers[t];
        if (an.sinal.id !== antes && (an.sinal.id === 'boa' || an.sinal.id === 'critico') && antes) {
          Svc.alertar(t, an.sinal.id === 'boa' ? 'boa' : 'critico', t + ': sinal mudou para ' + an.sinal.nome, 'Score ' + an.score + ' (antes: ' + (SINAIS[antes] ? SINAIS[antes].nome : antes) + ').');
        }
        if (w && U.num(w.AlvoCompra) > 0 && an.preco <= U.num(w.AlvoCompra)) Svc.alertar(t, 'boa', t + ' chegou no seu preço de compra', 'Cotação ' + an.preco.toFixed(2) + ' ≤ alvo ' + U.num(w.AlvoCompra).toFixed(2) + '.');
        if (w && U.num(w.AlvoVenda) > 0 && an.preco >= U.num(w.AlvoVenda)) Svc.alertar(t, 'atencao', t + ' chegou no seu preço de venda', 'Cotação ' + an.preco.toFixed(2) + ' ≥ alvo ' + U.num(w.AlvoVenda).toFixed(2) + '.');
        an.alertas.filter(a => a.nivel === 'critico' || a.nivel === 'boa').forEach(a => Svc.alertar(t, a.nivel, t + ': ' + a.titulo, a.texto));
        res.push({ ticker: t, score: an.score, sinal: an.sinal.id });
      } catch (e) { res.push({ ticker: t, erro: e.message }); }
    });
    return res;
  },

  /** Rotina diária (gatilho do Apps Script às 19h): recorrências, foto da carteira e alertas. */
  rotinaDiaria() {
    const out = { data: Db.now() };
    out.recorrencias = Svc.gerarRecorrencias();
    try { const c = Svc.carteira({ pontos: 60, foto: true }); out.carteira = { total: c.resumo.total, resultado: c.resumo.resultado, dia: c.resumo.variacaoDia, erros: c.erros }; } catch (e) { out.carteira = { erro: e.message }; }
    out.mercado = Svc.rotinaMercado();
    Db.all('DOC_Itens').map(d => Vida.documento(d, Db.today())).filter(d => d.status === 'vence logo' && (d.dias === U.num(d.AvisoDias || 30) || d.dias === 7 || d.dias === 1))
      .forEach(d => Svc.alertar('DOC', 'atencao', d.Nome + ' vence em ' + d.dias + ' dia(s)', 'Validade ' + d.Validade.split('-').reverse().join('/') + '.'));
    try { out.casa = Svc.listaCasa(); } catch (e) { out.casa = { erro: e.message }; }
    // e-mails do banco e do Moodle, pasta de extratos (só no servidor)
    if (typeof GmailLife !== 'undefined' && (Db.cfg('gmailBancos', false) || Db.cfg('gmailMoodle', false))) { try { out.gmail = GmailLife.ler(); } catch (e) { out.gmail = { erro: e.message }; } }
    if (typeof PastaExtratos !== 'undefined' && Db.cfg('pastaExtratos', false)) { try { out.pasta = PastaExtratos.processar(); } catch (e) { out.pasta = { erro: e.message }; } }
    if (Db.cfg('moodleIcal', '')) { try { out.moodle = Svc.moodleSincronizar(); } catch (e) { out.moodle = { erro: e.message }; } }
    Db.setCfg('rotinaUltima', out);
    return out;
  },

  // ── Planos ─────────────────────────────────────────────────
  /** Renda e despesas reais (do ponto e do financeiro) para os simuladores e as ideias. */
  // ── Dívidas ──────────────────────────────────────────────
  dividas() {
    const hoje = Db.today();
    let cdi = null;
    try { const m = Kv.get('macro:' + hoje) || Svc.macro(); cdi = m && (m.cdiAnual || m.cdi12m) || null; } catch (e) { cdi = null; }
    let cap = null;
    try { cap = Svc.capacidade(); } catch (e) { cap = null; }
    const sobra = cap ? cap.sobraMensal : 0;
    const lista = Db.all('FIN_Dividas').map(d => Object.assign({}, d, {
      analise: Object.assign(Finance.analisarDivida(d, { hoje, cdiAnualPct: cdi, sobraMensal: sobra }), { id: d.ID, credor: d.Credor })
    })).sort((a, b) => (a.Status === b.Status ? b.analise.atual - a.analise.atual : (a.Status === 'quitada' ? 1 : b.Status === 'quitada' ? -1 : 0)));
    const abertas = lista.filter(d => (d.Status || 'aberta') === 'aberta');
    const soma = f => U.round2(abertas.reduce((s, d) => s + U.num(f(d)), 0));
    return {
      lista, cdiAnualPct: cdi, sobraMensal: sobra, rendaLiquida: cap ? cap.rendaLiquida : 0,
      resumo: { qtd: abertas.length, original: soma(d => d.ValorOriginal), atual: soma(d => d.ValorAtual || d.ValorOriginal), vista: soma(d => d.VistaValor) },
      plano: Finance.planoDividas(abertas.map(d => d.analise), sobra, 0, U.addMonths(U.comp(hoje), 1))
    };
  },

  salvarDivida(p) {
    if (!p.Credor) throw new Error('Informe o credor.');
    const prop = p.Proposta ? Finance.lerProposta(p.Proposta) : null;
    const reg = {
      Credor: String(p.Credor).trim(), Inicio: U.toIso(p.Inicio), ValorOriginal: U.round2(U.num(p.ValorOriginal)), ValorAtual: U.round2(U.num(p.ValorAtual)),
      VistaValor: U.round2(U.num(p.VistaValor)),
      Entrada: U.round2(prop && prop.parcelas ? prop.entrada : U.num(p.Entrada)),
      Parcelas: Math.round(prop && prop.parcelas ? prop.parcelas : U.num(p.Parcelas)),
      ValorParcela: U.round2(prop && prop.parcelas ? prop.parcela : U.num(p.ValorParcela)),
      Status: ['aberta', 'acordo', 'quitada'].indexOf(p.Status) >= 0 ? p.Status : 'aberta',
      Obs: p.Obs || '', AtualizadoEm: Db.today()
    };
    return p.ID ? Db.update('FIN_Dividas', p.ID, reg) : Db.insert('FIN_Dividas', reg);
  },

  excluirDivida(p) { return Db.remove('FIN_Dividas', p.ID); },

  /**
   * Fecha o acordo: à vista vira uma conta no dia; parcelado vira um parcelamento
   * (Fixas & parcelamentos) e, se tiver entrada, uma conta da entrada.
   */
  acordoDivida(p) {
    const d = Db.all('FIN_Dividas').find(x => x.ID === p.ID);
    if (!d) throw new Error('Dívida não encontrada.');
    const data = U.toIso(p.Data) || Db.today();
    const criadas = [];
    if (p.forma === 'vista') {
      if (!(U.num(d.VistaValor) > 0)) throw new Error('Essa dívida não tem proposta à vista.');
      criadas.push(Svc.salvarConta({ Descricao: 'Acordo ' + d.Credor + ' (à vista)', Categoria: 'Empréstimo', Valor: d.VistaValor, Vencimento: data, Obs: 'Dívida negociada' }));
    } else {
      if (!(U.num(d.Parcelas) > 0 && U.num(d.ValorParcela) > 0)) throw new Error('Essa dívida não tem proposta parcelada.');
      const primeira = U.toIso(p.PrimeiraParcela) || U.addDays(data, 30);
      if (U.num(d.Entrada) > 0) criadas.push(Svc.salvarConta({ Descricao: 'Acordo ' + d.Credor + ' (entrada)', Categoria: 'Empréstimo', Valor: d.Entrada, Vencimento: data, Obs: 'Dívida negociada' }));
      criadas.push(Db.insert('FIN_Recorrencias', {
        Descricao: 'Acordo ' + d.Credor, Categoria: 'Empréstimo', Tipo: 'parcelada', Valor: U.num(d.ValorParcela),
        Dia: Number(primeira.slice(8, 10)), Inicio: U.comp(primeira), Parcelas: Math.round(U.num(d.Parcelas)), Fim: '', Ativa: true
      }));
      Svc.gerarRecorrencias();
    }
    Db.update('FIN_Dividas', d.ID, { Status: 'acordo', AtualizadoEm: Db.today(), Obs: ((d.Obs ? d.Obs + ' · ' : '') + 'Acordo ' + (p.forma === 'vista' ? 'à vista' : 'parcelado') + ' em ' + data.split('-').reverse().join('/')).slice(0, 300) });
    return { criadas: criadas.length };
  },

  capacidade() {
    const hoje = Db.today();
    const cfg = Svc.payrollConfig();
    const reg = Svc.registrosPonto();
    const liq = [], bru = [];
    for (let k = 1; k <= 8 && liq.length < 6; k++) {
      const comp = U.addMonths(U.comp(hoje), -k);
      try {
        const f = Payroll.calcFolha(comp, reg, cfg);
        if (f.totais.diasRegistrados > 0 || f.totaisVariaveis.diasRegistrados > 0) { liq.push(f.liquidoAjustado); bru.push(f.totalProventos); }
      } catch (e) { /* mês sem dados */ }
    }
    const recs = Db.all('FIN_Recorrencias').filter(r => r.Ativa !== false);
    const fixas = recs.filter(r => r.Tipo !== 'parcelada').reduce((s, r) => s + U.num(r.Valor), 0);
    const contas = Svc.contasEnriquecidas();
    const parcelas = recs.filter(r => r.Tipo === 'parcelada').reduce((s, r) => {
      const sp = Finance.saldoParcelado(r, contas, U.comp(hoje));
      return sp && sp.emAberto > 0 ? s + U.num(r.Valor) : s;
    }, 0);
    // empréstimos/financiamentos/consórcios: a parcela do mês
    let contratos = 0;
    try { contratos = Db.all('FIN_Contratos').filter(c => (c.Status || 'ativo') === 'ativo').reduce((s, c) => s + Credito.resumo(c, U.comp(hoje)).parcelaAtual, 0); } catch (e) { contratos = 0; }
    const g90 = Db.all('FIN_Gastos').filter(g => g.Data > U.addDays(hoje, -90)).reduce((s, g) => s + U.num(g.Valor), 0) / 3;
    const despesas = U.round2(fixas + parcelas + contratos + g90);
    let fgts = 0;
    try { fgts = Beneficios.fgts(reg, cfg, hoje, [], null).saldoHoje; } catch (e) { fgts = 0; }
    const snap = Db.all('INV_Snapshots').sort((a, b) => (a.Data < b.Data ? 1 : -1))[0];
    const macro = Kv.get('macro:' + hoje);
    const rendaLiquida = liq.length ? U.round2(Quant.mean(liq)) : 0;
    const saldo = Svc.saldoAtual().valor;
    return {
      rendaLiquida, rendaBruta: bru.length ? U.round2(Quant.mean(bru)) : 0, mesesBase: liq.length,
      despesasFixas: despesas, fixas: U.round2(fixas), parcelas: U.round2(parcelas + contratos), contratos: U.round2(contratos), gastosMedios: U.round2(g90),
      sobraMensal: U.round2(rendaLiquida - despesas), saldo, fgts, carteira: snap ? snap.Total : 0,
      reserva: U.round2(despesas * 6), cdiAnual: macro && macro.cdiAnual ? macro.cdiAnual : 13.65,
      horasLivresSemana: Math.max(5, 7 * 24 - 8 * 7 - 44 - 7 * 2.5 - 14) // sono, trabalho, deslocamento e refeições
    };
  },

  simular(p) {
    const cap = Svc.capacidade();
    const tipo = p.tipo || 'financiamento';
    if (tipo === 'financiamento') {
      const params = Object.assign({ rendaBruta: cap.rendaBruta, rendaLiquida: cap.rendaLiquida, despesasFixas: cap.despesasFixas }, p.params || {});
      const fin = Planos.financiamento(params);
      const comp = Planos.compararSistemas(params);
      const alug = U.num(params.aluguel) > 0 ? Planos.alugarOuComprar(fin, { anos: params.anosComparacao || 10, aluguel: params.aluguel, rendimentoAnual: params.rendimentoAnual || cap.cdiAnual * 0.85, valorizacaoAnual: params.valorizacaoAnual || 5, reajusteAluguelAnual: params.reajusteAluguel || 5 }) : null;
      delete fin.linhas;
      return { capacidade: cap, resultado: fin, comparacao: comp, alugar: alug, tabela: Planos.financiamento(params).linhas.filter((l, i) => i < 24 || (i + 1) % 12 === 0) };
    }
    if (tipo === 'meta') return { capacidade: cap, resultado: Planos.meta(Object.assign({ taxaAnual: cap.cdiAnual * 0.85 }, p.params)) };
    if (tipo === 'avista') return { capacidade: cap, resultado: Planos.aVistaOuParcelado(Object.assign({ rendimentoAnual: cap.cdiAnual * 0.85 }, p.params)) };
    throw new Error('Simulação desconhecida: ' + tipo);
  },

  planos() { return Db.all('PLAN_Planos').sort((a, b) => (a.AtualizadoEm < b.AtualizadoEm ? 1 : -1)); },
  salvarPlano(p) {
    if (!p.Nome) throw new Error('Dê um nome ao plano.');
    const reg = { Tipo: p.Tipo || 'financiamento', Nome: String(p.Nome).trim(), Params: p.Params || {}, Resumo: p.Resumo || {}, AtualizadoEm: Db.now() };
    return p.ID ? Db.update('PLAN_Planos', p.ID, reg) : Db.insert('PLAN_Planos', reg);
  },
  excluirPlano(p) { return Db.remove('PLAN_Planos', p.ID); },

  // ── Ideias ─────────────────────────────────────────────────
  ideias() {
    const cap = Svc.capacidade();
    const fin = { saldo: cap.saldo, sobraMensal: cap.sobraMensal, rendaLiquida: cap.rendaLiquida, cdiAnual: cap.cdiAnual, horasLivresSemana: cap.horasLivresSemana, reserva: Math.min(cap.saldo, cap.reserva) };
    return {
      capacidade: cap,
      ideias: Db.all('IDEIAS').sort((a, b) => (a.AtualizadoEm < b.AtualizadoEm ? 1 : -1)).map(i => Object.assign({}, i, { avaliacao: Planos.avaliarIdeia(i, fin) }))
    };
  },
  salvarIdeia(p) {
    if (!p.Titulo) throw new Error('Dê um título para a ideia.');
    const reg = { Titulo: String(p.Titulo).trim(), Descricao: p.Descricao || '', Categoria: p.Categoria || 'pessoal', Custo: U.num(p.Custo), RetornoMensal: U.num(p.RetornoMensal), HorasSemana: U.num(p.HorasSemana), Status: p.Status || 'nova', AtualizadoEm: Db.now() };
    if (p.FeedbackIA !== undefined) reg.FeedbackIA = p.FeedbackIA;
    return p.ID ? Db.update('IDEIAS', p.ID, reg) : Db.insert('IDEIAS', Object.assign({ FeedbackIA: '' }, reg));
  },
  excluirIdeia(p) { return Db.remove('IDEIAS', p.ID); },

  // ── Metas ──────────────────────────────────────────────────
  valorVinculo(v, cache) {
    if (!v || v === 'manual') return null;
    if (v === 'saldo') return Svc.saldoAtual().valor;
    // projeto do quadro: % das tarefas concluídas
    if (/^projeto:/.test(v)) {
      const id = v.slice(8), itens = Db.all('LIFE_Itens'), ids = {};
      itens.forEach(i => { ids[i.ID] = 1; });
      return Quadro.progresso(itens.filter(i => i.Modulo === 'tarefas' && i.ProjetoID === id && !(i.Pai && ids[i.Pai]))).pct;
    }
    const snap = cache.snap || (cache.snap = Db.all('INV_Snapshots').sort((a, b) => (a.Data < b.Data ? 1 : -1))[0] || { Total: 0 });
    if (v === 'carteira') return snap.Total;
    if (v === 'fgts' || v === 'patrimonio') {
      if (cache.fgts === undefined) { try { cache.fgts = Beneficios.fgts(Svc.registrosPonto(), Svc.payrollConfig(), Db.today(), [], null).saldoHoje; } catch (e) { cache.fgts = 0; } }
      return v === 'fgts' ? cache.fgts : Svc.saldoAtual().valor + snap.Total + cache.fgts;
    }
    return null;
  },
  metas() {
    const hoje = Db.today();
    const cache = {};
    return Db.all('METAS').map(m => Vida.meta(m, Svc.valorVinculo(m.Vinculo, cache), hoje)).sort((a, b) => {
      const fa = a.pct >= 100 ? 1 : 0, fb = b.pct >= 100 ? 1 : 0;
      if (fa !== fb) return fa - fb;
      return (a.prazo || '9') < (b.prazo || '9') ? -1 : 1;
    });
  },
  salvarMeta(p) {
    if (!p.Titulo) throw new Error('Dê um nome à meta.');
    const reg = { Titulo: String(p.Titulo).trim(), Tipo: p.Tipo || 'financeira', Alvo: U.num(p.Alvo), Inicial: U.num(p.Inicial), Atual: U.num(p.Atual), Unidade: p.Unidade || (p.Tipo === 'financeira' || !p.Tipo ? 'R$' : ''), Prazo: U.toIso(p.Prazo), Vinculo: p.Vinculo || 'manual', Status: p.Status || 'ativa', Obs: p.Obs || '' };
    return p.ID ? Db.update('METAS', p.ID, reg) : Db.insert('METAS', reg);
  },
  excluirMeta(p) { return Db.remove('METAS', p.ID); },

  // ── Hábitos & saúde ────────────────────────────────────────
  habitos() {
    const hoje = Db.today();
    const regs = Db.all('HAB_Registros');
    return Db.all('HAB_Habitos').filter(h => h.Ativo !== false).sort((a, b) => U.num(a.Ordem) - U.num(b.Ordem))
      .map(h => Vida.habito(h, regs.filter(r => r.HabitoID === h.ID).map(r => r.Data), hoje));
  },
  salvarHabito(p) {
    if (!p.Nome) throw new Error('Dê um nome ao hábito.');
    const reg = { Nome: String(p.Nome).trim(), Icone: p.Icone || '✔️', MetaSemana: U.clamp(U.num(p.MetaSemana) || 7, 1, 7), Ativo: p.Ativo !== false, Ordem: U.num(p.Ordem) };
    return p.ID ? Db.update('HAB_Habitos', p.ID, reg) : Db.insert('HAB_Habitos', reg);
  },
  excluirHabito(p) { Db.removeWhere('HAB_Registros', r => r.HabitoID === p.ID); return Db.remove('HAB_Habitos', p.ID); },
  marcarHabito(p) {
    const data = U.toIso(p.Data) || Db.today();
    const ex = Db.all('HAB_Registros').find(r => r.HabitoID === p.ID && r.Data === data);
    if (ex && p.feito !== true) { Db.remove('HAB_Registros', ex.ID); return { feito: false }; }
    if (!ex) Db.insert('HAB_Registros', { ID: p.ID + '|' + data, HabitoID: p.ID, Data: data });
    return { feito: true };
  },

  saude() {
    const hoje = Db.today();
    const regs = Db.all('SAU_Medidas');
    return { medidas: Object.keys(MEDIDAS).map(t => Vida.medida(t, regs, hoje)).filter(Boolean), tipos: MEDIDAS, recentes: regs.sort((a, b) => (a.Data < b.Data ? 1 : -1)).slice(0, 30) };
  },
  salvarMedida(p) {
    if (!MEDIDAS[p.Tipo]) throw new Error('Tipo de medida inválido.');
    const reg = { Data: U.toIso(p.Data) || Db.today(), Tipo: p.Tipo, Valor: U.num(p.Valor), Obs: p.Obs || '' };
    if (!reg.Valor) throw new Error('Informe o valor.');
    // uma medida por tipo por dia (peso, sono…): a nova substitui
    const ex = !p.ID && Db.all('SAU_Medidas').find(m => m.Tipo === reg.Tipo && m.Data === reg.Data && reg.Tipo !== 'treino' && reg.Tipo !== 'agua');
    if (ex) return Db.update('SAU_Medidas', ex.ID, reg);
    if ((reg.Tipo === 'agua') && !p.ID) {
      const ag = Db.all('SAU_Medidas').find(m => m.Tipo === 'agua' && m.Data === reg.Data);
      if (ag) return Db.update('SAU_Medidas', ag.ID, { Valor: U.num(ag.Valor) + reg.Valor });
    }
    return p.ID ? Db.update('SAU_Medidas', p.ID, reg) : Db.insert('SAU_Medidas', reg);
  },
  excluirMedida(p) { return Db.remove('SAU_Medidas', p.ID); },

  // ── Documentos & notas ─────────────────────────────────────
  documentos() {
    const hoje = Db.today();
    const ordem = { vencido: 0, 'vence logo': 1, ok: 2, 'sem validade': 3 };
    return Db.all('DOC_Itens').map(d => Vida.documento(d, hoje)).sort((a, b) => {
      if (ordem[a.status] !== ordem[b.status]) return ordem[a.status] - ordem[b.status];
      return (a.Validade || '9') < (b.Validade || '9') ? -1 : 1;
    });
  },
  salvarDocumento(p) {
    if (!p.Nome) throw new Error('Dê um nome ao documento.');
    const reg = { Nome: String(p.Nome).trim(), Tipo: p.Tipo || 'Outro', Numero: p.Numero || '', Validade: U.toIso(p.Validade), AvisoDias: U.num(p.AvisoDias) || 30, Obs: p.Obs || '' };
    return p.ID ? Db.update('DOC_Itens', p.ID, reg) : Db.insert('DOC_Itens', reg);
  },
  excluirDocumento(p) { return Db.remove('DOC_Itens', p.ID); },

  notas(p) {
    const q = U.fold((p && p.q) || '');
    return Db.all('NOTAS').filter(n => !q || U.fold(n.Titulo + ' ' + n.Texto + ' ' + n.Tags).indexOf(q) >= 0)
      .sort((a, b) => (b.Fixada - a.Fixada) || (a.AtualizadoEm < b.AtualizadoEm ? 1 : -1));
  },
  salvarNota(p) {
    if (!p.Titulo && !p.Texto) throw new Error('Escreva alguma coisa.');
    const reg = { Titulo: String(p.Titulo || String(p.Texto).split('\n')[0].slice(0, 60)).trim(), Texto: p.Texto || '', Tags: String(p.Tags || '').toLowerCase(), Fixada: !!p.Fixada, AtualizadoEm: Db.now() };
    return p.ID ? Db.update('NOTAS', p.ID, reg) : Db.insert('NOTAS', reg);
  },
  excluirNota(p) { return Db.remove('NOTAS', p.ID); },

  // ── Agenda ─────────────────────────────────────────────────
  agenda(p) {
    const hoje = Db.today();
    const dias = U.num(p && p.dias) || 45;
    const itens = [];
    Svc.contasEnriquecidas().filter(c => c.status !== 'paga').forEach(c => itens.push({ data: c.Vencimento < hoje ? hoje : c.Vencimento, tipo: 'conta', icone: '💸', titulo: c.Descricao + (c.Parcela ? ' ' + c.Parcela : ''), valor: -c.restante, detalhe: c.status === 'vencida' ? 'vencida em ' + c.Vencimento.split('-').reverse().slice(0, 2).join('/') : '' }));
    Db.all('FIN_Receitas').filter(r => U.num(r.Recebido) < U.num(r.Previsto)).forEach(r => itens.push({ data: r.Data, tipo: 'receita', icone: '💰', titulo: r.Descricao, valor: U.num(r.Previsto) - U.num(r.Recebido) }));
    Db.all('LIFE_Itens').filter(i => i.Modulo === 'tarefas' && !i.Feito && i.Data).forEach(i => itens.push({ data: i.Data, tipo: 'tarefa', icone: '✅', titulo: i.Titulo, detalhe: i.Prioridade === 'alta' ? 'prioridade alta' : '' }));
    Svc.documentos().filter(d => d.Validade).forEach(d => itens.push({ data: d.Validade, tipo: 'documento', icone: '📄', titulo: 'Vence: ' + d.Nome }));
    Db.all('LIFE_Itens').filter(i => i.Modulo === 'consulta' && !i.Feito && i.Data).forEach(i => itens.push({ data: i.Data, hora: i.Hora || '', tipo: 'consulta', icone: '🩺', titulo: i.Titulo, detalhe: i.Detalhe || '' }));
    Db.all('LIFE_Itens').filter(i => i.Modulo === 'remedio' && i.Data && !i.Feito).forEach(i => itens.push({ data: i.Data, tipo: 'remedio', icone: '💊', titulo: 'Fim do tratamento: ' + i.Titulo }));
    // faculdade: provas, entregas e aulas do Moodle (ou lançadas à mão) e avaliações com data e sem nota
    try {
      const disc = {}; Db.all('EST_Disciplinas').forEach(d => { disc[d.ID] = d.Nome; });
      const ICONE_EST = { prova: '📝', entrega: '📤', aula: '🎓', evento: '🎓' };
      Db.all('EST_Eventos').filter(e => !e.Feito && e.Data).forEach(e => itens.push({ data: e.Data, hora: e.Hora || '', tipo: 'estudo', icone: ICONE_EST[e.Tipo] || '🎓', titulo: e.Titulo, detalhe: disc[e.DisciplinaID] || e.Curso || '' }));
      Db.all('EST_Avaliacoes').filter(a => a.Data && !Estudos.temNota(a)).forEach(a => itens.push({ data: a.Data, tipo: 'estudo', icone: '📝', titulo: a.Nome + (disc[a.DisciplinaID] ? ' · ' + disc[a.DisciplinaID] : ''), detalhe: 'avaliação' }));
    } catch (e) { /* sem estudos */ }
    Db.all('METAS').filter(m => m.Prazo).forEach(m => itens.push({ data: m.Prazo, tipo: 'meta', icone: '🎯', titulo: 'Prazo da meta: ' + m.Titulo }));
    Svc.feriasRegistradas().forEach(f => { itens.push({ data: f.Inicio, tipo: 'ferias', icone: '🏖️', titulo: 'Início das férias (' + f.Dias + ' dias)' }); itens.push({ data: U.addDays(f.Inicio, U.num(f.Dias)), tipo: 'ferias', icone: '🏢', titulo: 'Volta das férias' }); });
    // salário/vale previstos ainda não lançados em Receitas
    try {
      const cfg = Svc.payrollConfig(), reg = Svc.registrosPonto();
      const lancadas = {};
      Db.all('FIN_Receitas').forEach(r => { if (r.Origem) lancadas[r.Origem] = true; });
      [U.comp(hoje), U.addMonths(U.comp(hoje), 1)].forEach(c => {
        const f = Payroll.calcFolha(c, reg, cfg);
        if (f.adiantamento && !lancadas['SAL:' + c + ':ADI']) itens.push({ data: f.dataAdiantamento, tipo: 'receita', icone: '💵', titulo: 'Vale ' + c.slice(5) + '/' + c.slice(0, 4) + ' (previsão)', valor: f.adiantamento });
        if (!lancadas['SAL:' + c + ':SAL']) itens.push({ data: f.dataPagamento, tipo: 'receita', icone: '💵', titulo: 'Salário ' + c.slice(5) + '/' + c.slice(0, 4) + ' (previsão)', valor: f.adiantamento ? f.saldoAReceber : f.liquidoAjustado });
      });
      const ano = Number(hoje.slice(0, 4));
      [ano, ano + 1].forEach(a => {
        const d = Beneficios.decimoTerceiro(a, reg, cfg, hoje);
        if (!d) return;
        if (!lancadas['13:' + a + ':1']) itens.push({ data: d.primeira.data, tipo: 'receita', icone: '🎁', titulo: '13º ' + a + ' — 1ª parcela (previsão)', valor: d.primeira.valor });
        if (!lancadas['13:' + a + ':2']) itens.push({ data: d.segunda.data, tipo: 'receita', icone: '🎁', titulo: '13º ' + a + ' — 2ª parcela (previsão)', valor: d.segunda.valor });
      });
    } catch (e) { /* sem salário configurado */ }
    try {
      const fer = Svc.feriadosMapa(hoje, U.addDays(hoje, dias));
      (Db.cfg('carros', []) || []).forEach(c => Rodizio.proximos(c, hoje, Math.min(dias, 21), fer).forEach(r => itens.push({ data: r.data, tipo: 'rodizio', icone: '🚗', titulo: 'Rodízio: ' + (c.apelido || c.placa), detalhe: r.texto })));
      Db.all('VIAGENS').filter(v => v.Ida && v.Status !== 'feita').forEach(v => {
        itens.push({ data: v.Ida, tipo: 'viagem', icone: '🧳', titulo: 'Viagem: ' + v.Destino });
        if (v.Volta) itens.push({ data: v.Volta, tipo: 'viagem', icone: '🏠', titulo: 'Volta de ' + v.Destino });
        Viagem.pendencias(v, hoje).forEach(c => { if (c.data) itens.push({ data: c.data < hoje ? hoje : c.data, tipo: 'viagem', icone: '☑️', titulo: c.texto, detalhe: 'viagem para ' + v.Destino + (c.atrasado ? ' · atrasado' : '') }); });
      });
      const ctxC = Svc.contextoCasa(hoje);
      (ctxC.casaPrevisoes || []).forEach(x => itens.push({ data: x.data, tipo: 'casa', icone: '🥫', titulo: 'Deve acabar: ' + x.nome }));
      Db.all('CASA_Itens').filter(i => i.Ativo !== false && i.Validade).forEach(i => itens.push({ data: i.Validade, tipo: 'casa', icone: '📆', titulo: 'Vence: ' + i.Nome }));
    } catch (e) { /* módulo casa sem dados */ }
    if (typeof Calendario !== 'undefined') {
      try { Calendario.eventos(hoje, dias).forEach(e => itens.push(Object.assign({ tipo: 'evento', icone: '📅' }, e))); } catch (e) { /* sem permissão */ }
    }
    return { hoje, itens: Vida.agenda(itens, hoje, dias) };
  },

  // ── Lançamento por texto ───────────────────────────────────
  executarComando(p) {
    const hoje = Db.today();
    const c = Vida.interpretar(p.texto, hoje);
    if (!c) return { entendeu: false };
    if (c.acao === 'erro') return { entendeu: true, ok: false, resumo: c.resumo };
    const feito = { entendeu: true, ok: true, resumo: c.resumo, acao: c.acao, desfazer: [] };
    const desfaz = (t, id) => feito.desfazer.push({ t, id });
    switch (c.acao) {
      case 'pagar': {
        const palavras = U.fold(c.Descricao).split(' ').filter(w => w.length >= 3);
        const conta = palavras.length && Svc.contasEnriquecidas().filter(x => x.status !== 'paga').find(x => palavras.some(w => U.fold(x.Descricao).indexOf(w) >= 0));
        if (conta) {
          const valor = Math.min(c.Valor, conta.restante);
          Svc.pagar({ ContaID: conta.ID, Valor: valor, Data: c.Data });
          const pg = Db.all('FIN_Pagamentos').filter(x => x.ContaID === conta.ID).sort((a, b) => (a.CriadoEm < b.CriadoEm ? 1 : -1))[0];
          desfaz('FIN_Pagamentos', pg.ID);
          feito.resumo = 'Pagamento de ' + U.brl(valor) + ' na conta “' + conta.Descricao + '”' + (valor < conta.restante ? ' (falta ' + U.brl(conta.restante - valor) + ')' : ' — quitada');
        } else {
          const g = Svc.salvarGasto({ Valor: c.Valor, Descricao: c.Descricao || 'Pagamento', Categoria: c.Categoria, Data: c.Data });
          desfaz('FIN_Gastos', g.ID);
          feito.resumo = 'Não achei conta aberta com esse nome: lancei como gasto de ' + U.brl(c.Valor) + ' (' + c.Categoria + ').';
        }
        break;
      }
      case 'gasto': { const g = Svc.salvarGasto({ Valor: c.Valor, Descricao: c.Descricao, Categoria: c.Categoria, Data: c.Data }); desfaz('FIN_Gastos', g.ID); feito.resumo += ' (' + c.Categoria + ')'; break; }
      case 'receita': { const r = Svc.salvarReceita({ Descricao: c.Descricao, Tipo: 'Extra', Previsto: c.Valor, Recebido: c.Valor, Data: c.Data }); desfaz('FIN_Receitas', r.ID); break; }
      case 'conta': { const k = Svc.salvarConta({ Descricao: c.Descricao, Valor: c.Valor, Vencimento: c.Vencimento, Categoria: c.Categoria }); desfaz('FIN_Contas', k.ID); break; }
      case 'tarefa': { const t = Svc.salvarItem({ Modulo: 'tarefas', Titulo: c.Titulo, Data: c.Data }); desfaz('LIFE_Itens', t.ID); if (c.Data) feito.resumo += ' · ' + c.Data.split('-').reverse().slice(0, 2).join('/'); break; }
      case 'compras': c.Itens.forEach(n => { const t = Svc.salvarItem({ Modulo: 'compras', Titulo: n }); desfaz('LIFE_Itens', t.ID); }); break;
      case 'medida': { const m = Svc.salvarMedida({ Tipo: c.Tipo, Valor: c.Valor, Data: c.Data }); desfaz('SAU_Medidas', m.ID); break; }
      case 'habito': {
        const nome = U.fold(c.Nome);
        const h = Db.all('HAB_Habitos').find(x => nome.indexOf(U.fold(x.Nome)) >= 0 || U.fold(x.Nome).indexOf(nome) >= 0);
        if (!h) return { entendeu: true, ok: false, resumo: 'Não achei o hábito “' + c.Nome + '”. Cadastre em Hábitos & saúde.' };
        const r = Svc.marcarHabito({ ID: h.ID, Data: c.Data, feito: true });
        desfaz('HAB_Registros', h.ID + '|' + c.Data);
        feito.resumo = r.feito ? 'Hábito “' + h.Nome + '” marcado' : feito.resumo;
        break;
      }
      case 'banco': {
        const r = Svc.salvarAjusteBanco({ comp: c.comp, horas: c.horas, obs: c.obs || 'Lançado por texto' });
        const aj = r.folha.bancoHoras && r.folha.bancoHoras.ajustes[r.folha.bancoHoras.ajustes.length - 1];
        if (aj) feito.desfazer.push({ t: 'BANCO_AJUSTE', id: aj.id, comp: c.comp });
        break;
      }
      case 'ponto': { Svc.salvarDiaPonto({ Data: c.Data, Tipo: c.Tipo, Marcacoes: c.Marcacoes }); break; }
      case 'ideia': { const i = Svc.salvarIdeia({ Titulo: c.Titulo }); desfaz('IDEIAS', i.ID); break; }
      case 'nota': { const n = Svc.salvarNota({ Texto: c.Texto }); desfaz('NOTAS', n.ID); break; }
      case 'casa': {
        const it = Svc.acharItemCasa(c.Nome);
        if (!it && c.Tipo === 'abriu') return { entendeu: false };   // "abri uma conta…" não é da casa: vai para a IA
        if (!it) return { entendeu: true, ok: false, resumo: 'Não achei “' + c.Nome + '” na Casa. Cadastre o item em Casa → Itens (com a quantidade) e eu passo a acompanhar.' };
        const r = Svc.eventoCasa({ ID: it.ID, Tipo: c.Tipo, Data: c.Data });
        desfaz('CASA_Eventos', r.evento.ID);
        feito.resumo = (c.Tipo === 'abriu' ? 'Abriu: ' : 'Acabou: ') + it.Nome + ' · em casa: ' + r.sit.estoque + (r.sit.mediaDias ? ' · dura ~' + String(r.sit.mediaDias).replace('.', ',') + (r.sit.mediaDias === 1 ? ' dia' : ' dias') : '') + (r.foiParaLista ? ' · foi para a lista de compras' : '');
        break;
      }
      case 'look': {
        if (!c.ocasiao) return { entendeu: true, ok: false, resumo: 'Para onde você vai?', opcoes: Object.keys(OCASIOES).map(k => ({ label: OCASIOES[k].nome, texto: 'look ' + k })) };
        const r = Svc.sugerirLook({ ocasiao: c.ocasiao, evitar: c.evitar });
        const clima = r.clima ? ' (' + Math.round(r.clima.max) + '°C' + (r.clima.chuva >= 50 ? ', chuva ' + r.clima.chuva + '%' : '') + ')' : '';
        return {
          entendeu: true, ok: false, look: r,
          resumo: 'Look para ' + r.ocasiao.toLowerCase() + clima + ': ' + (r.pecas.length ? r.pecas.map(p => p.Nome).join(' + ') : 'faltam peças') + '. ' + (r.texto || r.motivos.join(' ')) + (r.faltam.length ? ' Falta cadastrar: ' + r.faltam.join(', ') + '.' : ''),
          opcoes: r.ids.length ? [{ label: 'Vou com este', texto: 'usei look ' + r.ids.join(',') }, { label: 'Outro', texto: 'look ' + c.ocasiao + ' sem:' + (c.evitar || []).concat(r.ids).join(',') }] : []
        };
      }
      case 'usarLook': { Svc.usarLook({ ids: c.ids }); feito.resumo = 'Anotado: ' + c.ids.length + ' peça(s) usadas hoje. Amanhã eu evito repetir.'; break; }
      case 'rodizio': {
        const cs = Svc.carros().lista;
        if (!cs.length) return { entendeu: true, ok: false, resumo: 'Cadastre o carro (placa) em Casa → Carro e eu aviso os dias de rodízio.' };
        return { entendeu: true, ok: false, resumo: cs.map(x => x.hojeRodizio.restrito ? 'Hoje: ' + x.hojeRodizio.texto : (x.apelido || 'Carro') + ': livre hoje' + (x.proximos[0] ? '; próximo rodízio ' + x.proximos[0].data.split('-').reverse().slice(0, 2).join('/') : '') + '.').join(' ') };
      }
      default: return { entendeu: false };
    }
    return feito;
  },

  desfazerComando(p) {
    (p.desfazer || []).forEach(d => {
      if (d.t === 'BANCO_AJUSTE') Svc.excluirAjusteBanco({ id: d.id, comp: d.comp });
      else if (SCHEMA_COLS[d.t]) Db.remove(d.t, d.id);
    });
    return true;
  }
});
