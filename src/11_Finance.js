/**
 * 11_Finance.js — regras do financeiro. Funções puras.
 *
 * Modelo:
 *  - Conta (FIN_Contas): uma obrigação com valor e vencimento. Pode vir de uma recorrência
 *    (aluguel, internet) ou de um parcelamento (3/10).
 *  - Pagamento (FIN_Pagamentos): quanto foi pago e quando. Uma conta aceita vários
 *    pagamentos → pagamento parcial e adiantado ficam naturais (pago = soma dos pagamentos).
 *  - Recorrência (FIN_Recorrencias): molde que gera as contas dos próximos meses.
 *  - Receita (FIN_Receitas): dinheiro que entra (previsto × recebido). O salário calculado
 *    pelo ponto vira receita prevista.
 *  - Gasto (FIN_Gastos): despesa do dia a dia que não é "conta" (mercado, lanche, uber).
 */
const TIPOS_RECORRENCIA = {
  fixa: 'Fixa (todo mês)',
  assinatura: 'Assinatura (cancelável)',
  parcelada: 'Parcelada (n vezes)'
};

const Finance = {
  /** Junta pagamentos às contas e calcula pago / restante / status. */
  enriquecer(contas, pagamentos, hoje) {
    const porConta = {};
    pagamentos.forEach(p => {
      (porConta[p.ContaID] = porConta[p.ContaID] || []).push(p);
    });
    return contas.map(c => {
      const pags = (porConta[c.ID] || []).slice().sort((a, b) => (a.Data < b.Data ? -1 : 1));
      const pago = U.round2(pags.reduce((s, p) => s + U.num(p.Valor), 0));
      const valor = U.num(c.Valor);
      const restante = U.round2(Math.max(0, valor - pago));
      const dias = c.Vencimento ? U.diffDays(hoje, c.Vencimento) : null;
      let status;
      if (restante <= 0.005) status = 'paga';
      else if (dias !== null && dias < 0) status = 'vencida';
      else if (pago > 0) status = 'parcial';
      else status = 'aberta';
      const adiantada = status === 'paga' && pags.length && pags[pags.length - 1].Data < c.Vencimento;
      return Object.assign({}, c, {
        pago, restante, status, diasParaVencer: dias, adiantada: !!adiantada,
        pctPago: valor ? Math.min(100, Math.round(pago / valor * 100)) : 100,
        pagamentos: pags
      });
    }).sort((a, b) => (a.Vencimento < b.Vencimento ? -1 : a.Vencimento > b.Vencimento ? 1 : 0));
  },

  /**
   * Contas que faltam ser geradas pelas recorrências até a competência `ate`.
   * Nunca gera meses anteriores a `desde` (normalmente o mês atual), para não criar
   * "vencidas" falsas de parcelamentos antigos.
   */
  gerarOcorrencias(recorrencias, contasExistentes, desde, ate) {
    const existe = {};
    contasExistentes.forEach(c => { if (c.RecorrenciaID) existe[c.RecorrenciaID + '|' + c.Competencia] = true; });
    const novas = [];
    recorrencias.forEach(r => {
      if (r.Ativa === false) return;
      const inicio = r.Inicio || desde;
      const n = U.num(r.Parcelas);
      const ultimo = r.Tipo === 'parcelada' && n > 0 ? U.addMonths(inicio, n - 1) : (r.Fim || ate);
      let comp = inicio > desde ? inicio : desde;
      const limite = ultimo < ate ? ultimo : ate;
      for (; comp <= limite; comp = U.addMonths(comp, 1)) {
        if (existe[r.ID + '|' + comp]) continue;
        const venc = U.dateInComp(comp, r.Dia);
        // vencimento anterior ao cadastro: já foi pago fora do app, não gera "vencida" falsa
        if (r.CriadoEm && venc < String(r.CriadoEm).slice(0, 10)) continue;
        const idx = Finance.mesesEntre(inicio, comp) + 1;
        novas.push({
          Descricao: r.Descricao,
          Categoria: r.Categoria,
          Valor: U.num(r.Valor),
          Vencimento: venc,
          Competencia: comp,
          RecorrenciaID: r.ID,
          Parcela: r.Tipo === 'parcelada' && n > 0 ? idx + '/' + n : '',
          Obs: ''
        });
      }
    });
    return novas;
  },

  mesesEntre(a, b) {
    const [ya, ma] = a.split('-').map(Number);
    const [yb, mb] = b.split('-').map(Number);
    return (yb - ya) * 12 + (mb - ma);
  },

  /** Quanto falta pagar de uma recorrência parcelada (dívida restante). */
  saldoParcelado(rec, contasEnriq, compAtual) {
    if (rec.Tipo !== 'parcelada') return null;
    const n = U.num(rec.Parcelas);
    const geradas = contasEnriq.filter(c => c.RecorrenciaID === rec.ID);
    // parcelas de meses anteriores ao cadastro não são geradas: consideradas pagas
    const primeira = geradas.length ? geradas.map(c => c.Competencia).sort()[0] : compAtual;
    const anteriores = Math.min(n, Math.max(0, Finance.mesesEntre(rec.Inicio, primeira)));
    const naoGeradas = Math.max(0, n - anteriores - geradas.length);
    const emAberto = geradas.reduce((s, c) => s + c.restante, 0) + naoGeradas * U.num(rec.Valor);
    return { total: n, pagas: anteriores + geradas.filter(c => c.status === 'paga').length, emAberto: U.round2(emAberto) };
  },

  /**
   * Fluxo de caixa projetado dia a dia.
   * Contas abertas entram no vencimento (vencidas entram hoje); receitas pendentes na data prevista.
   */
  projecao(saldoInicial, hoje, contasEnriq, receitas, dias) {
    const fim = U.addDays(hoje, dias || 60);
    const eventos = [];
    contasEnriq.forEach(c => {
      if (c.restante <= 0) return;
      const d = c.Vencimento < hoje ? hoje : c.Vencimento;
      if (d <= fim) eventos.push({ data: d, valor: -c.restante, descricao: c.Descricao + (c.Parcela ? ' ' + c.Parcela : ''), tipo: 'conta', id: c.ID });
    });
    receitas.forEach(r => {
      const falta = U.round2(U.num(r.Previsto) - U.num(r.Recebido));
      if (falta <= 0) return;
      const d = r.Data < hoje ? hoje : r.Data;
      if (d <= fim) eventos.push({ data: d, valor: falta, descricao: r.Descricao, tipo: 'receita', id: r.ID });
    });
    // no mesmo dia, receitas antes das contas
    eventos.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor));

    let saldo = U.num(saldoInicial);
    const pontos = [{ data: hoje, saldo: U.round2(saldo) }];
    eventos.forEach(e => {
      saldo = U.round2(saldo + e.valor);
      e.saldoApos = saldo;
      const last = pontos[pontos.length - 1];
      if (last.data === e.data) last.saldo = saldo; else pontos.push({ data: e.data, saldo });
    });
    // saldo de fim de dia (receitas do dia entram antes das contas do mesmo dia)
    let minimo = pontos[0];
    let primeiroNegativo = null;
    pontos.forEach(p => {
      if (p.saldo < minimo.saldo) minimo = p;
      if (p.saldo < 0 && !primeiroNegativo) primeiroNegativo = p.data;
    });
    minimo = { data: minimo.data, saldo: minimo.saldo };
    if (pontos[pontos.length - 1].data !== fim) pontos.push({ data: fim, saldo: U.round2(saldo) });
    return { inicio: hoje, fim, saldoInicial: U.round2(U.num(saldoInicial)), saldoFinal: U.round2(saldo), pontos, eventos, minimo, primeiroNegativo };
  },

  // ── Dívidas ──────────────────────────────────────────────
  /** "Entrada: R$59,90+12xR$52,40" | "24xR$187,35" → { entrada, parcelas, parcela } */
  lerProposta(txt) {
    const t = String(txt || '').replace(/\s/g, '').toLowerCase();
    const num = s => U.num(String(s).replace(/r\$/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    const ent = t.match(/entrada:?(?:de)?(r\$)?([\d.,]+)/);
    const par = t.match(/(\d{1,3})x(?:de)?(r\$)?([\d.,]+)/);
    return { entrada: ent ? num(ent[2]) : 0, parcelas: par ? Number(par[1]) : 0, parcela: par ? num(par[3]) : 0 };
  },

  /**
   * Juros mensais embutidos no parcelado em relação ao à vista: a taxa i em que
   * entrada + parcela × (1 − (1+i)^−n) / i = à vista. Null quando não dá para comparar.
   */
  taxaImplicita(vista, entrada, n, parcela) {
    if (!(vista > 0) || !(n > 0) || !(parcela > 0)) return null;
    const financiado = vista - entrada;
    if (financiado <= 0) return null;
    if (n * parcela <= financiado) return 0;
    const vp = i => parcela * (1 - Math.pow(1 + i, -n)) / i;
    let lo = 1e-9, hi = 1;
    if (vp(hi) > financiado) return null;   // mais de 100% ao mês: fora da escala
    for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (vp(mid) > financiado) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  },

  /**
   * Leitura de uma dívida e das propostas.
   * ctx: { hoje, cdiAnualPct (opcional), sobraMensal (opcional) }
   */
  analisarDivida(d, ctx) {
    const original = U.num(d.ValorOriginal), atual = U.num(d.ValorAtual) || original;
    const vista = U.num(d.VistaValor), entrada = U.num(d.Entrada), n = Math.round(U.num(d.Parcelas)), parcela = U.num(d.ValorParcela);
    const totalParcelado = n > 0 ? U.round2(entrada + n * parcela) : 0;
    const taxa = Finance.taxaImplicita(vista, entrada, n, parcela);
    const cdiMes = ctx.cdiAnualPct ? Math.pow(1 + ctx.cdiAnualPct / 100, 1 / 12) - 1 : null;
    const sobra = U.num(ctx.sobraMensal);
    const inicio = U.toIso(d.Inicio);
    const out = {
      original, atual, vista, entrada, parcelas: n, parcela, totalParcelado,
      descontoVistaPct: vista && atual ? U.round2((1 - vista / atual) * 100) : null,
      vistaSobreOriginalPct: vista && original ? U.round2(vista / original * 100) : null,
      economiaVista: totalParcelado && vista ? U.round2(totalParcelado - vista) : null,
      agioParceladoPct: totalParcelado && vista ? U.round2((totalParcelado / vista - 1) * 100) : null,
      taxaMesPct: taxa === null ? null : Math.round(taxa * 10000) / 100,
      taxaAnoPct: taxa === null ? null : Math.round((Math.pow(1 + taxa, 12) - 1) * 10000) / 100,
      cdiMesPct: cdiMes === null ? null : Math.round(cdiMes * 10000) / 100,
      parcelaSobrePct: parcela && sobra > 0 ? U.round2(parcela / sobra * 100) : null,
      mesesParaVista: vista && sobra > 0 ? Math.ceil(vista / sobra) : null,
      // CDC art. 43 §1º: o registro negativo fica no máximo 5 anos
      negativacaoAte: inicio ? U.addYears(inicio, 5) : '',
      anos: inicio ? Math.max(0, U.diffDays(inicio, ctx.hoje) / 365.25) : null
    };
    const pc = v => String(v).replace('.', ',');
    let veredito;
    if (!vista && !n) veredito = { id: 'sem', titulo: 'Sem proposta', texto: 'Peça uma proposta (no app do credor ou no Serasa Limpa Nome) e lance aqui para comparar.' };
    else if (vista && !n) veredito = { id: 'vista', titulo: 'Só à vista', texto: 'Proposta só à vista' + (out.descontoVistaPct !== null ? ': ' + pc(out.descontoVistaPct) + '% abaixo do valor com juros.' : '.') };
    else if (taxa === null || taxa === 0) veredito = { id: 'parcelar', titulo: 'Parcelar sai igual', texto: 'O parcelado não cobra juros sobre o à vista: parcelar e deixar o dinheiro rendendo é melhor.' };
    else if (cdiMes === null && taxa < 0.02) veredito = { id: 'comparar', titulo: 'Compare com o CDI', texto: 'O parcelado embute ' + pc(out.taxaMesPct) + '% a.m. Se o seu dinheiro guardado render mais que isso (CDI), parcelar é melhor; se render menos, pague à vista (economia de ' + U.brl(out.economiaVista) + ').' };
    else if (cdiMes !== null && taxa <= cdiMes) veredito = { id: 'parcelar', titulo: 'Parcelado é barato', texto: 'Os juros do parcelado (' + pc(out.taxaMesPct) + '% a.m.) são menores que o CDI (' + pc(out.cdiMesPct) + '% a.m.): o dinheiro guardado rende mais que o custo de parcelar.' };
    else veredito = { id: 'vista', titulo: 'À vista compensa', texto: 'O parcelado embute ' + pc(out.taxaMesPct) + '% a.m. (' + pc(out.taxaAnoPct) + '% a.a.)' + (cdiMes !== null ? ', acima do CDI (' + pc(out.cdiMesPct) + '% a.m.)' : '') + '. Pagando à vista você economiza ' + U.brl(out.economiaVista) + '.' };
    out.veredito = veredito;
    return out;
  },

  /**
   * Plano de quitação à vista com a sobra mensal: paga primeiro a que tem o maior ágio no parcelado
   * (cada real ali economiza mais). inicial = dinheiro já separado para isso.
   */
  planoDividas(analises, sobraMensal, inicial, compInicio) {
    // Onde o parcelado é mais barato que o CDI, a sugestão é parcelar: essas parcelas saem da sobra.
    const parcelar = analises.filter(a => a.veredito && a.veredito.id === 'parcelar' && a.parcelas > 0);
    const fila = analises.filter(a => a.vista > 0 && parcelar.indexOf(a) < 0).slice()
      .sort((a, b) => (U.num(b.agioParceladoPct) - U.num(a.agioParceladoPct)) || (a.vista - b.vista));
    const parcelasSugeridas = U.round2(parcelar.reduce((s, a) => s + a.parcela, 0));
    const entradasSugeridas = U.round2(parcelar.reduce((s, a) => s + a.entrada, 0));
    const passos = [];
    let caixa = U.num(inicial) - entradasSugeridas, mes = 0;
    const sobra = U.round2(U.num(sobraMensal) - parcelasSugeridas);
    for (const a of fila) {
      while (caixa < a.vista && sobra > 0 && mes < 240) { mes++; caixa += sobra; }
      if (caixa < a.vista) break;
      caixa -= a.vista;
      // paga no mês do último depósito que completou o valor (compInicio = mês do 1º depósito)
      passos.push({ id: a.id, credor: a.credor, valor: a.vista, comp: U.addMonths(compInicio, Math.max(0, mes - 1)), meses: mes, economia: a.economiaVista });
    }
    const parceladas = analises.filter(a => a.parcelas > 0);
    return {
      passos,
      parcelar: parcelar.map(a => ({ id: a.id, credor: a.credor, entrada: a.entrada, parcelas: a.parcelas, parcela: a.parcela, total: a.totalParcelado, taxaMesPct: a.taxaMesPct })),
      parcelasSugeridas, entradasSugeridas, sobraParaVista: sobra,
      totalVista: U.round2(fila.reduce((s, a) => s + a.vista, 0)),
      totalParcelado: U.round2(parceladas.reduce((s, a) => s + a.totalParcelado, 0)),
      parcelasMes: U.round2(parceladas.reduce((s, a) => s + a.parcela, 0)),
      entradas: U.round2(parceladas.reduce((s, a) => s + a.entrada, 0)),
      economia: U.round2(passos.reduce((s, p) => s + U.num(p.economia), 0)),
      quitadoEm: passos.length === fila.length && passos.length ? passos[passos.length - 1].comp : '',
      faltam: fila.length - passos.length
    };
  },

  /** Resumo de uma competência. */
  resumoMes(comp, contasEnriq, receitas, gastos) {
    const cs = contasEnriq.filter(c => c.Competencia === comp);
    const rs = receitas.filter(r => (r.Competencia || U.comp(r.Data)) === comp);
    const gs = gastos.filter(g => U.comp(g.Data) === comp && !g.CartaoID);   // compra no cartão entra pela fatura (uma conta)
    const soma = (arr, f) => U.round2(arr.reduce((s, x) => s + f(x), 0));
    const contasTotal = soma(cs, c => U.num(c.Valor));
    const contasPago = soma(cs, c => c.pago);
    const receitasPrevistas = soma(rs, r => U.num(r.Previsto));
    const receitasRecebidas = soma(rs, r => U.num(r.Recebido));
    const gastosTotal = soma(gs, g => U.num(g.Valor));
    const porCategoria = {};
    cs.forEach(c => { porCategoria[c.Categoria || 'Outros'] = (porCategoria[c.Categoria || 'Outros'] || 0) + U.num(c.Valor); });
    gs.forEach(g => { porCategoria[g.Categoria || 'Outros'] = (porCategoria[g.Categoria || 'Outros'] || 0) + U.num(g.Valor); });
    return {
      comp,
      contasTotal, contasPago, contasAPagar: U.round2(contasTotal - contasPago),
      qtdContas: cs.length, qtdPagas: cs.filter(c => c.status === 'paga').length,
      receitasPrevistas, receitasRecebidas, gastosTotal,
      sobraPrevista: U.round2(receitasPrevistas - contasTotal - gastosTotal),
      porCategoria: Object.keys(porCategoria).map(k => ({ categoria: k, valor: U.round2(porCategoria[k]) })).sort((a, b) => b.valor - a.valor)
    };
  }
};
