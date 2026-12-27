/**
 * 19_Credito.js — empréstimos, financiamentos e consórcios em andamento (puro).
 *
 *  - Empréstimo / financiamento: Price (parcela fixa) ou SAC (amortização fixa), taxa ao mês,
 *    encargos fixos por mês (seguro, tarifa). Amortização extra no mês escolhido, reduzindo
 *    o PRAZO (mantém a parcela) ou a PARCELA (mantém o prazo).
 *  - Consórcio: carta de crédito + taxa de administração + fundo de reserva divididos no prazo,
 *    reajuste anual da carta (INCC/IPCA), contemplação por sorteio ou lance (livre ou embutido).
 *    Não tem juros: antecipar parcela não economiza taxa; o custo real depende de QUANDO sai a carta.
 *
 * Regras de referência (conferir no contrato):
 *  - CDC art. 52 §2º e Resolução CMN 3.516: na quitação/amortização antecipada o banco abate os juros
 *    futuros (paga-se o saldo devedor) e não pode cobrar tarifa de liquidação antecipada.
 *  - Consórcio: Lei 11.795/2008; taxa de administração típica 12–20% do prazo todo; fundo de reserva 1–3%.
 */
const TIPOS_CONTRATO = { emprestimo: 'Empréstimo', financiamento: 'Financiamento', consorcio: 'Consórcio' };
const CATEGORIA_CONTRATO = { emprestimo: 'Empréstimo', financiamento: 'Financiamento', consorcio: 'Consórcio' };

const Credito = {
  /** Lista de amortizações/lances guardada no contrato (JSON), ordenada por mês. */
  amortizacoes(c) {
    let a = c && c.Amortizacoes;
    if (typeof a === 'string') { try { a = a ? JSON.parse(a) : []; } catch (e) { a = []; } }
    return (Array.isArray(a) ? a : []).filter(x => x && x.comp && U.num(x.valor) > 0)
      .map(x => ({ id: x.id || '', comp: String(x.comp).slice(0, 7), valor: U.round2(U.num(x.valor)), modo: x.modo === 'parcela' ? 'parcela' : 'prazo', tipo: x.tipo || 'extra', data: x.data || '' }))
      .sort((a1, b1) => (a1.comp < b1.comp ? -1 : a1.comp > b1.comp ? 1 : 0));
  },

  /**
   * Saldo no início do contrato. Price com a parcela do contrato informada: o valor presente das
   * parcelas pela taxa (inclui IOF/seguro financiados, por isso pode passar do valor recebido).
   */
  saldoInicial(c) {
    const tipo = TIPOS_CONTRATO[c.Tipo] ? c.Tipo : 'emprestimo';
    if (tipo === 'consorcio') return U.num(c.Valor) * (1 + U.num(c.TaxaAdm) / 100 + U.num(c.FundoReserva) / 100);
    const pmt = U.num(c.Parcela) - U.num(c.Encargos);
    if (String(c.Sistema).toUpperCase() !== 'SAC' && pmt > 0) {
      const i = U.num(c.TaxaMes) / 100, n = Math.max(1, Math.round(U.num(c.Prazo)));
      return i ? pmt * (1 - Math.pow(1 + i, -n)) / i : pmt * n;
    }
    return U.num(c.Valor);
  },

  /** Número de parcelas Price que quitam `saldo` com parcela `pmt` (arredonda para cima). */
  nper(saldo, i, pmt) {
    if (saldo <= 0.005) return 0;
    if (!i) return Math.ceil(saldo / pmt - 1e-9);
    const x = 1 - saldo * i / pmt;
    if (x <= 0) return Infinity;
    return Math.ceil(-Math.log(x) / Math.log(1 + i) - 1e-9);
  },

  /**
   * Cronograma mês a mês. extras = amortizações a mais (simulação), somadas às do contrato.
   * Linha: { k, comp, parcela, juros, amortizacao, encargos, extra, saldo, credito }
   */
  cronograma(c, extras) {
    const tipo = TIPOS_CONTRATO[c.Tipo] ? c.Tipo : 'emprestimo';
    const n = Math.max(1, Math.round(U.num(c.Prazo)));
    const inicio = String(c.Inicio || '').slice(0, 7) || U.comp(Db.today());
    const enc = U.num(c.Encargos);
    const amorts = Credito.amortizacoes(c).concat(Credito.amortizacoes({ Amortizacoes: extras || [] }));
    const porComp = {};
    amorts.forEach(a => {
      // amortização anterior ao início entra no 1º mês
      const comp = a.comp < inicio ? inicio : a.comp;
      (porComp[comp] = porComp[comp] || []).push(a);
    });
    return tipo === 'consorcio' ? Credito.cronogramaConsorcio(c, n, inicio, enc, porComp) : Credito.cronogramaEmprestimo(c, n, inicio, enc, porComp);
  },

  cronogramaEmprestimo(c, n, inicio, enc, porComp) {
    const i = U.num(c.TaxaMes) / 100;
    const sac = String(c.Sistema).toUpperCase() === 'SAC';
    let saldo = Credito.saldoInicial(c);
    let restantes = n;
    let pmt = !sac && U.num(c.Parcela) - enc > 0 ? U.num(c.Parcela) - enc : Planos.pmt(saldo, i, n);
    let amortSac = saldo / n;
    const linhas = [];
    for (let k = 1; k <= n * 3 && saldo > 0.005; k++) {
      const comp = U.addMonths(inicio, k - 1);
      const juros = saldo * i;
      let amort = sac ? amortSac : pmt - juros;
      if (restantes <= 1 || amort > saldo) amort = saldo;
      amort = Math.max(0, amort);
      saldo -= amort;
      restantes--;
      let extra = 0;
      (porComp[comp] || []).forEach(a => {
        if (saldo <= 0.005) return;
        const v = Math.min(saldo, a.valor);
        saldo -= v; extra += v;
        if (saldo <= 0.005) return;
        if (a.modo === 'parcela') {
          // mantém o prazo: a parcela cai
          if (sac) amortSac = saldo / Math.max(1, restantes); else pmt = Planos.pmt(saldo, i, Math.max(1, restantes));
        } else {
          // mantém a parcela: o prazo cai
          restantes = sac ? Math.ceil(saldo / amortSac - 1e-9) : Credito.nper(saldo, i, pmt);
        }
      });
      linhas.push({ k, comp, parcela: U.round2(juros + amort + enc), juros: U.round2(juros), amortizacao: U.round2(amort), encargos: U.round2(enc), extra: U.round2(extra), saldo: U.round2(Math.max(0, saldo)), credito: 0 });
    }
    return linhas;
  },

  /**
   * Consórcio: saldo = % do plano que falta × (carta + taxa adm + fundo). A carta e o saldo são
   * reajustados a cada 12 meses. Lance embutido sai da própria carta (não sai do bolso).
   */
  cronogramaConsorcio(c, n, inicio, enc, porComp) {
    const adm = U.num(c.TaxaAdm) / 100, fr = U.num(c.FundoReserva) / 100, reaj = U.num(c.Reajuste) / 100;
    let carta = U.num(c.Valor);
    let saldo = carta * (1 + adm + fr);
    let restantes = n;
    let parcelaFixa = null;   // depois de um lance que reduz o prazo, a parcela fica onde estava
    const contemplacao = String(c.Contemplacao || '').slice(0, 7);
    const linhas = [];
    for (let k = 1; k <= n * 2 && saldo > 0.005; k++) {
      const comp = U.addMonths(inicio, k - 1);
      if (k > 1 && (k - 1) % 12 === 0 && reaj) { carta *= 1 + reaj; saldo *= 1 + reaj; if (parcelaFixa) parcelaFixa *= 1 + reaj; }
      let amort = parcelaFixa ? Math.min(saldo, parcelaFixa) : saldo / Math.max(1, restantes);
      if (restantes <= 1) amort = saldo;
      saldo -= amort;
      restantes--;
      let extra = 0, embutido = 0;
      (porComp[comp] || []).forEach(a => {
        if (saldo <= 0.005) return;
        const v = Math.min(saldo, a.valor);
        saldo -= v;
        if (a.tipo === 'lanceEmbutido') embutido += v; else extra += v;
        if (saldo <= 0.005) return;
        if (a.modo === 'parcela') { parcelaFixa = null; }
        else { const p = parcelaFixa || amort; parcelaFixa = p; restantes = Math.ceil(saldo / p - 1e-9); }
      });
      const credito = contemplacao && comp === contemplacao ? U.round2(carta - embutido) : 0;
      linhas.push({ k, comp, parcela: U.round2(amort + enc), juros: 0, amortizacao: U.round2(amort), encargos: U.round2(enc), extra: U.round2(extra), embutido: U.round2(embutido), saldo: U.round2(Math.max(0, saldo)), credito, carta: U.round2(carta) });
    }
    return linhas;
  },

  /** Resumo do contrato em `hojeComp`: parcelas pagas são as de meses anteriores. */
  resumo(c, hojeComp, linhasIn) {
    const linhas = linhasIn || Credito.cronograma(c);
    const pagasLs = linhas.filter(l => l.comp < hojeComp);
    const futuras = linhas.filter(l => l.comp >= hojeComp);
    const atual = futuras[0] || null;
    const soma = (ls, f) => U.round2(ls.reduce((s, l) => s + U.num(f(l)), 0));
    const tipo = TIPOS_CONTRATO[c.Tipo] ? c.Tipo : 'emprestimo';
    const inicial = Credito.saldoInicial(c);
    const saldoAntes = pagasLs.length ? pagasLs[pagasLs.length - 1].saldo : U.round2(inicial);
    // amortização feita neste mês já baixou o saldo
    const saldoHoje = U.round2(Math.max(0, saldoAntes - (atual && atual.comp === hojeComp ? U.num(atual.extra) + U.num(atual.embutido) : 0)));
    const i = U.num(c.TaxaMes) / 100;
    const out = {
      tipo, total: linhas.length, pagas: pagasLs.length, restantes: futuras.length,
      pctPago: linhas.length ? Math.round(pagasLs.length / linhas.length * 100) : 0,
      parcelaAtual: atual ? atual.parcela : 0, compAtual: atual ? atual.comp : null,
      termino: linhas.length ? linhas[linhas.length - 1].comp : null,
      saldoDevedor: saldoHoje,
      totalPago: soma(linhas, l => l.parcela + l.extra), totalJuros: soma(linhas, l => l.juros), totalEncargos: soma(linhas, l => l.encargos),
      jaPago: soma(pagasLs, l => l.parcela + l.extra), aPagar: soma(futuras, l => l.parcela + l.extra),
      jurosRestantes: soma(futuras, l => l.juros),
      taxaAnualPct: i ? (Math.pow(1 + i, 12) - 1) * 100 : 0,
      // quitar hoje: o saldo devedor (o banco abate os juros futuros — CDC art. 52 §2º)
      quitarHoje: tipo === 'consorcio' ? null : saldoHoje,
      economiaQuitando: tipo === 'consorcio' ? null : U.round2(soma(futuras, l => l.parcela - l.encargos + (l.comp === hojeComp ? 0 : l.extra)) - saldoHoje)
    };
    if (tipo !== 'consorcio') {
      out.valorFinanciado = U.round2(inicial);
      // parcela do contrato acima do que o valor recebido explica: IOF/seguro financiados → CET
      const extra = U.round2(inicial - U.num(c.Valor));
      if (U.num(c.Parcela) > 0 && U.num(c.Valor) > 0 && extra > 1) {
        out.financiadoExtra = extra;
        out.cetMesPct = Credito.taxaDaParcela(U.num(c.Valor), Math.max(1, Math.round(U.num(c.Prazo))), U.num(c.Parcela));
        if (out.cetMesPct !== null) out.cetAnualPct = (Math.pow(1 + out.cetMesPct / 100, 12) - 1) * 100;
      }
    }
    if (tipo === 'consorcio') {
      const cont = linhas.find(l => l.credito > 0);
      out.contemplado = !!cont;
      out.contemplacao = cont ? cont.comp : null;
      out.creditoRecebido = cont ? cont.credito : 0;
      out.cartaAtual = atual ? atual.carta : (linhas.length ? linhas[linhas.length - 1].carta : U.num(c.Valor));
      out.custoTotalPct = U.num(c.Valor) ? U.round2((out.totalPago - out.totalEncargos) / U.num(c.Valor) * 100 - 100) : null;
    }
    return out;
  },

  /**
   * Taxa implícita (ao ano) do consórcio se a carta sair no mês m: o fluxo é pagar as parcelas
   * e receber a carta no mês m. Cedo = custo de um "empréstimo"; tarde = rendimento de juntar dinheiro.
   */
  custoConsorcio(c, m) {
    const ls = Credito.cronograma(Object.assign({}, c, { Contemplacao: '' }));
    if (!ls.length) return null;
    m = Math.max(1, Math.min(ls.length, Math.round(m)));
    const carta = ls[m - 1].carta;
    const fluxo = ls.map((l, k) => -(l.parcela + l.extra) + (k === m - 1 ? carta : 0));
    const r = Planos.tir(fluxo);
    return { mes: m, comp: ls[m - 1].comp, carta: U.round2(carta), taxaMesPct: r === null ? null : r * 100, taxaAnualPct: r === null ? null : (Math.pow(1 + r, 12) - 1) * 100 };
  },

  /** Cenários de contemplação (1º mês, um quarto, metade, fim) para quem ainda não foi contemplado. */
  cenariosConsorcio(c) {
    const n = Math.max(1, Math.round(U.num(c.Prazo)));
    const ms = [1, Math.round(n / 4), Math.round(n / 2), n].filter((m, i, a) => m >= 1 && a.indexOf(m) === i);
    return ms.map(m => Credito.custoConsorcio(c, m)).filter(Boolean);
  },

  /**
   * Simula uma amortização extra de `valor` em `comp` nos dois modos.
   * ctx: { hojeComp, cdiAnualPct }
   */
  simularAmortizacao(c, valor, comp, ctx) {
    ctx = ctx || {};
    valor = U.round2(U.num(valor));
    if (!(valor > 0)) throw new Error('Informe o valor da amortização.');
    const hojeComp = ctx.hojeComp || U.comp(Db.today());
    comp = String(comp || hojeComp).slice(0, 7);
    const base = Credito.cronograma(c);
    const rb = Credito.resumo(c, hojeComp, base);
    const tipo = rb.tipo;
    const modo = m => {
      const ls = Credito.cronograma(c, [{ comp, valor, modo: m }]);
      const r = Credito.resumo(c, hojeComp, ls);
      const depois = ls.find(l => l.comp > comp);
      return {
        modo: m, meses: ls.length, mesesAMenos: base.length - ls.length, termino: r.termino,
        novaParcela: depois ? depois.parcela : 0,
        parcelaAntes: (base.find(l => l.comp > comp) || {}).parcela || 0,
        totalPago: r.totalPago, economia: U.round2(rb.totalPago - r.totalPago), jurosEvitados: U.round2(rb.totalJuros - r.totalJuros)
      };
    };
    const prazo = modo('prazo'), parcela = modo('parcela');
    const taxaAA = rb.taxaAnualPct;
    const cdi = U.num(ctx.cdiAnualPct);
    const cdiLiq = cdi ? cdi * 0.85 : null;   // CDI líquido aproximado (IR de 15% em prazo longo)
    let veredito;
    if (tipo === 'consorcio') {
      veredito = { id: 'consorcio', nivel: 'dica', titulo: 'No consórcio não há juros a evitar', texto: 'A taxa de administração é a mesma com ou sem antecipação. Antecipar só faz sentido como lance para ser contemplado antes, ou para fugir do reajuste anual da carta' + (U.num(c.Reajuste) ? ' (' + U.num(c.Reajuste).toString().replace('.', ',') + '% a.a.)' : '') + '.' };
    } else if (cdiLiq !== null && taxaAA > 0) {
      if (taxaAA > cdiLiq + 0.5) veredito = { id: 'amortizar', nivel: 'ok', titulo: 'Amortizar compensa', texto: 'Cada real amortizado “rende” ' + Credito.pc(taxaAA) + '% a.a. garantido e sem IR (os juros do contrato), contra ~' + Credito.pc(cdiLiq) + '% a.a. do CDI líquido. Mantenha a reserva de emergência antes.' };
      else if (taxaAA < cdiLiq - 0.5) veredito = { id: 'investir', nivel: 'aviso', titulo: 'Investir rende mais', texto: 'O contrato cobra ' + Credito.pc(taxaAA) + '% a.a., menos que o CDI líquido (~' + Credito.pc(cdiLiq) + '% a.a.). Deixar o dinheiro aplicado e pagar a parcela normal sai mais barato.' };
      else veredito = { id: 'empate', nivel: 'dica', titulo: 'Praticamente empata', texto: 'Juros do contrato (' + Credito.pc(taxaAA) + '% a.a.) e CDI líquido (~' + Credito.pc(cdiLiq) + '% a.a.) estão próximos. Amortizar dá segurança; investir dá liquidez.' };
    } else {
      veredito = { id: 'amortizar', nivel: 'dica', titulo: 'Amortizar reduz juros', texto: 'Sem o CDI de hoje para comparar. Amortizar evita juros de ' + Credito.pc(taxaAA) + '% a.a.' };
    }
    return {
      valor, comp, tipo, saldoDevedor: rb.saldoDevedor, taxaAnualPct: taxaAA, cdiLiquidoPct: cdiLiq,
      prazo, parcela, melhor: prazo.economia >= parcela.economia ? 'prazo' : 'parcela', veredito
    };
  },

  pc(n) { return (Math.round(n * 100) / 100).toFixed(2).replace('.', ','); },

  /** Descobre a taxa ao mês a partir da parcela (Price): útil quando o contrato só mostra a parcela. */
  taxaDaParcela(valor, n, parcela) {
    const t = Finance.taxaImplicita(valor, 0, n, parcela);
    return t === null ? null : t * 100;
  },

  /**
   * Consórcio × financiamento × juntar dinheiro para o mesmo bem.
   * p: { valor, entrada, prazo, taxaFinAnual, taxaAdm, fundo, reajuste, contemplacaoMes, rendimentoAnual }
   */
  compararConsorcio(p) {
    const valor = U.num(p.valor), entrada = U.num(p.entrada), prazo = Math.max(1, Math.round(U.num(p.prazo) || 60));
    if (!(valor > 0)) throw new Error('Informe o valor do bem.');
    const iFin = Planos.mensal(U.num(p.taxaFinAnual) || 0);
    const fin = Credito.cronograma({ Tipo: 'financiamento', Sistema: p.sistema || 'PRICE', Valor: Math.max(0, valor - entrada), TaxaMes: iFin * 100, Prazo: prazo, Inicio: '2000-01', Encargos: U.num(p.encargos) });
    const cons = { Tipo: 'consorcio', Valor: valor, Prazo: prazo, TaxaAdm: U.num(p.taxaAdm) || 15, FundoReserva: U.num(p.fundo) || 2, Reajuste: U.num(p.reajuste) || 0, Inicio: '2000-01' };
    const consLs = Credito.cronograma(cons);
    const m = Math.max(1, Math.min(prazo, Math.round(U.num(p.contemplacaoMes) || prazo / 2)));
    const custo = Credito.custoConsorcio(cons, m);
    // juntar: guardar a parcela do financiamento rendendo até ter o valor (corrigido pelo reajuste)
    const iInv = Planos.mensal(U.num(p.rendimentoAnual) || 10);
    const reajM = Planos.mensal(U.num(p.reajuste) || 0);
    const guardar = fin.length ? fin[0].parcela : valor / prazo;
    let acum = entrada, mesesJuntar = 0, alvo = valor;
    while (acum < alvo && mesesJuntar < 600) { acum = acum * (1 + iInv) + guardar; alvo *= 1 + reajM; mesesJuntar++; }
    const totalFin = U.round2(entrada + fin.reduce((s, l) => s + l.parcela, 0));
    const totalCons = U.round2(consLs.reduce((s, l) => s + l.parcela, 0));
    return {
      financiamento: { parcela: fin.length ? fin[0].parcela : 0, ultima: fin.length ? fin[fin.length - 1].parcela : 0, total: totalFin, juros: U.round2(fin.reduce((s, l) => s + l.juros, 0)), temBemNoMes: 0 },
      consorcio: { parcela: consLs.length ? consLs[0].parcela : 0, ultima: consLs.length ? consLs[consLs.length - 1].parcela : 0, total: totalCons, temBemNoMes: m, cartaNoMes: custo ? custo.carta : valor, taxaAnualPct: custo ? custo.taxaAnualPct : null, cenarios: Credito.cenariosConsorcio(cons) },
      juntar: { guardaPorMes: U.round2(guardar), meses: mesesJuntar, total: U.round2(entrada + guardar * mesesJuntar), precoNoFim: U.round2(alvo) },
      resumo: Credito.textoComparacao(totalFin, totalCons, m, mesesJuntar, prazo)
    };
  },

  textoComparacao(totalFin, totalCons, m, mesesJuntar, prazo) {
    const partes = [];
    partes.push('Financiando, o bem é seu já no 1º mês e custa ' + U.brl(totalFin) + ' no total.');
    partes.push('No consórcio o total é ' + U.brl(totalCons) + (totalCons < totalFin ? ' (' + U.brl(totalFin - totalCons) + ' a menos)' : '') + ', mas o bem só vem quando for contemplado — aqui, no mês ' + m + ' de ' + prazo + '.');
    partes.push(mesesJuntar < 600 ? 'Guardando o valor da parcela do financiamento, você compraria à vista em ' + mesesJuntar + ' meses, sem juros nem taxa.' : 'Guardando a parcela, a meta não seria alcançada em 50 anos.');
    return partes.join(' ');
  }
};
