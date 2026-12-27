/**
 * 22_SvcCredito.js — casos de uso de empréstimos, financiamentos e consórcios (FIN_Contratos).
 * As parcelas viram contas do mês (RecorrenciaID = 'ct:' + ID), com o valor exato do cronograma
 * (SAC cai mês a mês; amortização muda o valor ou o prazo das contas futuras ainda não pagas).
 */
Object.assign(Svc, {
  cdiHoje() {
    try { const m = Kv.get('macro:' + Db.today()) || Svc.macro(); return m && (m.cdiAnual || m.cdi12m) || null; } catch (e) { return null; }
  },

  contratoPorId(id) {
    const c = Db.all('FIN_Contratos').find(x => x.ID === id);
    if (!c) throw new Error('Contrato não encontrado.');
    return c;
  },

  contratos() {
    const hoje = Db.today(), hc = U.comp(hoje);
    const cdi = Svc.cdiHoje();
    const lista = Db.all('FIN_Contratos').map(c => {
      const linhas = Credito.cronograma(c);
      const r = Credito.resumo(c, hc, linhas);
      const out = Object.assign({}, c, { Amortizacoes: Credito.amortizacoes(c), resumo: r });
      if (r.tipo === 'consorcio' && !r.contemplado) out.cenarios = Credito.cenariosConsorcio(c);
      if (r.tipo !== 'consorcio' && r.taxaAnualPct && cdi) {
        const liq = cdi * 0.85;
        out.dica = r.taxaAnualPct > liq + 0.5
          ? 'Juros de ' + Credito.pc(r.taxaAnualPct) + '% a.a. contra ~' + Credito.pc(liq) + '% do CDI líquido: dinheiro parado rende menos do que amortizar aqui.'
          : 'Juros de ' + Credito.pc(r.taxaAnualPct) + '% a.a., abaixo do CDI líquido (~' + Credito.pc(liq) + '%): não vale antecipar; deixe o dinheiro aplicado.';
      }
      return out;
    }).sort((a, b) => ((a.Status || 'ativo') === (b.Status || 'ativo') ? b.resumo.saldoDevedor - a.resumo.saldoDevedor : (a.Status === 'quitado' ? 1 : -1)));
    const ativos = lista.filter(c => (c.Status || 'ativo') === 'ativo');
    const soma = f => U.round2(ativos.reduce((s, c) => s + U.num(f(c)), 0));
    return {
      lista, cdiAnualPct: cdi, hojeComp: hc,
      resumo: {
        qtd: ativos.length, saldoDevedor: soma(c => c.resumo.tipo === 'consorcio' ? 0 : c.resumo.saldoDevedor),
        consorcioAPagar: soma(c => c.resumo.tipo === 'consorcio' ? c.resumo.aPagar : 0),
        parcelasMes: soma(c => c.resumo.parcelaAtual), jurosRestantes: soma(c => c.resumo.jurosRestantes)
      }
    };
  },

  /** Normaliza o formulário (taxa ao ano → ao mês; taxa a partir da parcela). */
  normalizarContrato(p) {
    const tipo = TIPOS_CONTRATO[p.Tipo] ? p.Tipo : 'emprestimo';
    const valor = U.round2(U.num(p.Valor));
    const prazo = Math.round(U.num(p.Prazo));
    if (!(valor > 0)) throw new Error(tipo === 'consorcio' ? 'Informe o valor da carta de crédito.' : 'Informe o valor emprestado/financiado.');
    if (!(prazo >= 1)) throw new Error('Informe o prazo em meses.');
    let taxaMes = U.num(p.TaxaMes);
    if (p.TaxaUnidade === 'aa' && taxaMes) taxaMes = Planos.mensal(taxaMes) * 100;
    if (tipo !== 'consorcio' && !taxaMes && U.num(p.ParcelaInformada) > 0) {
      const t = Credito.taxaDaParcela(valor, prazo, U.num(p.ParcelaInformada) - U.num(p.Encargos));
      if (t === null) throw new Error('Com essa parcela não dá para achar a taxa: confira valor, prazo e parcela.');
      taxaMes = t;
    }
    if (tipo !== 'consorcio' && taxaMes < 0) throw new Error('Taxa inválida.');
    const sistema = tipo === 'consorcio' ? '' : (String(p.Sistema).toUpperCase() === 'SAC' ? 'SAC' : 'PRICE');
    // Price: a parcela do contrato fica exatamente a informada (com a taxa, o saldo sai dela)
    const parcela = sistema === 'PRICE' && U.num(p.ParcelaInformada) > 0 ? U.round2(U.num(p.ParcelaInformada)) : 0;
    if (parcela && parcela <= U.num(p.Encargos)) throw new Error('A parcela precisa ser maior que o seguro + tarifa.');
    // contratou antes: "já paguei N" → a 1ª parcela foi N meses antes deste
    const pagas = Math.round(U.num(p.ParcelasPagas));
    if (pagas >= prazo) throw new Error('Já pagou todas as parcelas? Então cadastre como quitado (ou confira o prazo).');
    const inicio = pagas > 0 ? U.addMonths(U.comp(Db.today()), -pagas) : String(p.Inicio || U.comp(Db.today())).slice(0, 7);
    return {
      Tipo: tipo, Nome: String(p.Nome || TIPOS_CONTRATO[tipo]).trim(), Credor: String(p.Credor || '').trim(),
      Sistema: sistema,
      Valor: valor, TaxaMes: tipo === 'consorcio' ? 0 : Math.round(taxaMes * 1e6) / 1e6, Prazo: prazo, Parcela: parcela, Inicio: inicio,
      Dia: Math.min(31, Math.max(1, Math.round(U.num(p.Dia)) || 10)), Encargos: U.round2(U.num(p.Encargos)),
      TaxaAdm: tipo === 'consorcio' ? U.num(p.TaxaAdm) : 0, FundoReserva: tipo === 'consorcio' ? U.num(p.FundoReserva) : 0,
      Reajuste: tipo === 'consorcio' ? U.num(p.Reajuste) : 0,
      Categoria: p.Categoria || CATEGORIA_CONTRATO[tipo], Obs: p.Obs || ''
    };
  },

  /** Simula sem salvar (formulário). Só com ID: o cronograma do contrato salvo, com as amortizações. */
  simularContrato(p) {
    const c = p.ID && !p.Tipo ? Svc.contratoPorId(p.ID) : Svc.normalizarContrato(p);
    const linhas = Credito.cronograma(c);
    return { contrato: c, resumo: Credito.resumo(c, U.comp(Db.today()), linhas), linhas, cenarios: c.Tipo === 'consorcio' ? Credito.cenariosConsorcio(c) : null };
  },

  salvarContrato(p) {
    const reg = Object.assign(Svc.normalizarContrato(p), {
      GerarContas: p.GerarContas !== false, Status: ['ativo', 'quitado', 'encerrado'].indexOf(p.Status) >= 0 ? p.Status : 'ativo', AtualizadoEm: Db.today()
    });
    const c = p.ID ? Db.update('FIN_Contratos', p.ID, reg) : Db.insert('FIN_Contratos', Object.assign(reg, { Amortizacoes: '[]', Contemplacao: '', Credito: 0 }));
    Svc.sincronizarContrato(c);
    return c;
  },

  excluirContrato(p) {
    const removidas = Svc.removerContasFuturas('ct:' + p.ID, '0000-00');
    Db.remove('FIN_Contratos', p.ID);
    return { removidas };
  },

  /** Remove as contas do contrato ainda não pagas a partir de `desdeComp` (as pagas ficam no histórico). */
  removerContasFuturas(recId, desdeComp) {
    const pagas = {};
    Db.all('FIN_Pagamentos').forEach(x => { pagas[x.ContaID] = true; });
    const hoje = Db.today();
    return Db.removeWhere('FIN_Contas', c => c.RecorrenciaID === recId && !pagas[c.ID] && c.Competencia >= desdeComp && (c.Vencimento >= hoje || desdeComp === '0000-00'));
  },

  /**
   * Gera/atualiza as contas das parcelas do mês atual até o horizonte. Parcelas com vencimento
   * antes do cadastro do contrato contam como já pagas fora do app (não geram "vencidas" falsas).
   */
  sincronizarContrato(c) {
    const recId = 'ct:' + c.ID;
    const hoje = Db.today(), hc = U.comp(hoje);
    if ((c.Status || 'ativo') !== 'ativo' || c.GerarContas === false) { Svc.removerContasFuturas(recId, hc); return 0; }
    const ate = U.addMonths(hc, Svc.config().horizonteMeses - 1);
    const linhas = Credito.cronograma(c);
    const total = linhas.length;
    const pagas = {};
    Db.all('FIN_Pagamentos').forEach(x => { pagas[x.ContaID] = true; });
    const existentes = {};
    Db.all('FIN_Contas').filter(x => x.RecorrenciaID === recId).forEach(x => { existentes[x.Competencia] = x; });
    const criado = String(c.CriadoEm || hoje).slice(0, 10);
    const validas = {};
    let n = 0;
    linhas.forEach(l => {
      if (l.comp < hc || l.comp > ate) return;
      const venc = U.dateInComp(l.comp, c.Dia);
      if (venc < criado && !existentes[l.comp]) return;
      validas[l.comp] = true;
      const reg = { Descricao: c.Nome, Categoria: c.Categoria || CATEGORIA_CONTRATO[c.Tipo] || 'Empréstimo', Valor: l.parcela, Vencimento: venc, Competencia: l.comp, Parcela: l.k + '/' + total };
      const ex = existentes[l.comp];
      if (ex) {
        if (!pagas[ex.ID] && (ex.Valor !== reg.Valor || ex.Vencimento !== reg.Vencimento || ex.Parcela !== reg.Parcela || ex.Descricao !== reg.Descricao)) { Db.update('FIN_Contas', ex.ID, reg); n++; }
      } else { Db.insert('FIN_Contas', Object.assign(reg, { ID: 'r:' + recId + ':' + l.comp, RecorrenciaID: recId, Obs: TIPOS_CONTRATO[c.Tipo] || '' })); n++; }
    });
    // prazo encurtou (amortização): somem as parcelas que deixaram de existir
    Object.keys(existentes).forEach(comp => {
      const ex = existentes[comp];
      if (comp >= hc && !validas[comp] && !pagas[ex.ID] && !linhas.some(l => l.comp === comp)) { Db.remove('FIN_Contas', ex.ID); n++; }
    });
    return n;
  },

  sincronizarContratos() {
    let n = 0;
    Db.all('FIN_Contratos').forEach(c => { n += Svc.sincronizarContrato(c); });
    return n;
  },

  simularAmortizacao(p) {
    const c = Svc.contratoPorId(p.ID);
    return Credito.simularAmortizacao(c, p.Valor, p.Comp || (p.Data ? U.comp(U.toIso(p.Data)) : null), { hojeComp: U.comp(Db.today()), cdiAnualPct: Svc.cdiHoje() });
  },

  /**
   * Registra a amortização: entra no cronograma, sai do saldo como conta paga e as
   * contas futuras se ajustam (prazo menor ou parcela menor).
   */
  amortizar(p) {
    const c = Svc.contratoPorId(p.ID);
    const valor = U.round2(U.num(p.Valor));
    if (!(valor > 0)) throw new Error('Informe o valor.');
    const data = U.toIso(p.Data) || Db.today();
    const lista = Credito.amortizacoes(c);
    const tipo = p.tipo === 'lance' || p.tipo === 'lanceEmbutido' ? p.tipo : 'extra';
    const item = { id: 'a' + Date.now().toString(36), comp: U.comp(data), valor, modo: p.modo === 'parcela' ? 'parcela' : 'prazo', tipo, data };
    lista.push(item);
    const upd = { Amortizacoes: JSON.stringify(lista), AtualizadoEm: Db.today() };
    if (tipo !== 'lanceEmbutido') {
      const conta = Svc.salvarConta({ Descricao: (tipo === 'lance' ? 'Lance ' : 'Amortização ') + c.Nome, Categoria: c.Categoria || CATEGORIA_CONTRATO[c.Tipo], Valor: valor, Vencimento: data, Obs: 'Amortização extra (' + (item.modo === 'prazo' ? 'reduz prazo' : 'reduz parcela') + ')' });
      Db.insert('FIN_Pagamentos', { ContaID: conta.ID, Data: data, Valor: valor, Forma: p.Forma || 'Pix', Obs: 'amortização' });
      item.contaId = conta.ID;
      upd.Amortizacoes = JSON.stringify(lista);
    }
    const novo = Db.update('FIN_Contratos', c.ID, upd);
    const r = Credito.resumo(novo, U.comp(Db.today()));
    if (r.saldoDevedor <= 0.01 && r.restantes === 0) Db.update('FIN_Contratos', c.ID, { Status: 'quitado' });
    Svc.sincronizarContrato(Svc.contratoPorId(c.ID));
    return { contrato: Svc.contratoPorId(c.ID), resumo: r };
  },

  /** Desfaz uma amortização (e o pagamento que ela gerou). */
  desfazerAmortizacao(p) {
    const c = Svc.contratoPorId(p.ID);
    let a = c.Amortizacoes;
    try { a = typeof a === 'string' ? JSON.parse(a || '[]') : (a || []); } catch (e) { a = []; }
    const alvo = a.find(x => x.id === p.amortId);
    if (!alvo) throw new Error('Amortização não encontrada.');
    if (alvo.contaId) { Db.removeWhere('FIN_Pagamentos', x => x.ContaID === alvo.contaId); Db.remove('FIN_Contas', alvo.contaId); }
    Db.update('FIN_Contratos', c.ID, { Amortizacoes: JSON.stringify(a.filter(x => x.id !== p.amortId)), Status: 'ativo', AtualizadoEm: Db.today() });
    Svc.sincronizarContrato(Svc.contratoPorId(c.ID));
    return { ok: true };
  },

  /** Consórcio contemplado: mês, valor da carta recebida e lance (livre sai do bolso; embutido sai da carta). */
  contemplar(p) {
    const c = Svc.contratoPorId(p.ID);
    if (c.Tipo !== 'consorcio') throw new Error('Só consórcio é contemplado.');
    const comp = String(p.Comp || U.comp(Db.today())).slice(0, 7);
    Db.update('FIN_Contratos', c.ID, { Contemplacao: comp, AtualizadoEm: Db.today() });
    if (U.num(p.Lance) > 0) Svc.amortizar({ ID: c.ID, Valor: p.Lance, Data: U.dateInComp(comp, c.Dia), modo: p.modo || 'prazo', tipo: p.embutido ? 'lanceEmbutido' : 'lance' });
    else Svc.sincronizarContrato(Svc.contratoPorId(c.ID));
    return Svc.contratoPorId(c.ID);
  },

  compararConsorcio(p) {
    const cap = (() => { try { return Svc.capacidade(); } catch (e) { return null; } })();
    const cdi = Svc.cdiHoje();
    const r = Credito.compararConsorcio(Object.assign({ rendimentoAnual: cdi ? cdi * 0.85 : 10 }, p));
    if (cap && cap.rendaLiquida) {
      r.cabe = {
        rendaLiquida: cap.rendaLiquida, sobra: cap.sobraMensal,
        financiamentoPct: Math.round(r.financiamento.parcela / cap.rendaLiquida * 100), consorcioPct: Math.round(r.consorcio.parcela / cap.rendaLiquida * 100),
        financiamentoCabe: r.financiamento.parcela <= cap.sobraMensal, consorcioCabe: r.consorcio.parcela <= cap.sobraMensal
      };
    }
    return r;
  }
});
