/**
 * 13_Beneficios.js — FGTS acumulado, 13º salário, férias e simulação de rescisão. Funções puras.
 *
 * Regras usadas (CLT e leis citadas):
 *  - FGTS: 8% da remuneração do mês (salário, HE, adicional noturno, DSR, 13º, férias + 1/3),
 *    depositado até o dia 20 do mês seguinte (FGTS Digital). Rende 3% a.a. (JAM) + TR, creditados
 *    todo dia 10. A distribuição anual de lucros do FGTS não entra (varia por ano).
 *  - 13º (Lei 4.090/62 e 4.749/65): 1/12 por mês com 15+ dias trabalhados; base = salário + média das
 *    variáveis (horas médias × valor-hora atual, com reflexo no DSR). 1ª parcela até 30/11 sem
 *    descontos; 2ª até 20/12 com INSS e IRRF calculados só sobre o 13º (tributação exclusiva).
 *  - Férias (art. 129–145): 12 meses de período aquisitivo, 12 de concessivo; dias pela tabela de
 *    faltas do art. 130; 1/3 constitucional; abono pecuniário de até 1/3 dos dias (sem INSS/IRRF);
 *    pagas até 2 dias antes do início; IRRF calculado em separado do salário do mês.
 */
const BENEF_DEFAULTS = {
  fgtsPct: 8,
  fgtsJamAnualPct: 3,
  fgtsTrMensalPct: 0.15,         // TR média estimada (editável)
  fgtsSaldoInicial: 0,           // saldo de empregos anteriores (opcional)
  fgtsSaldoInicialEm: ''
};

const Beneficios = {
  config(cfg) {
    return Object.assign({}, BENEF_DEFAULTS, (cfg && cfg.beneficios) || {});
  },

  /** Admissão (ou 1º dia do ano do primeiro ponto). */
  admissao(cfg, registros) {
    if (cfg.admissao) return U.toIso(cfg.admissao);
    const d = Object.keys(registros || {}).sort()[0];
    return d || (new Date().getFullYear() + '-01-01');
  },

  /** Memo de folhas/períodos (o mesmo cálculo é usado por 13º, férias e FGTS). */
  memo(registros, cfg) {
    const folhas = {}, periodos = {};
    return {
      folha(comp) { return folhas[comp] || (folhas[comp] = Payroll.calcFolha(comp, registros, cfg)); },
      periodo(comp) { return periodos[comp] || (periodos[comp] = Payroll.calcPeriodo(comp, registros, cfg)); }
    };
  },

  /**
   * Valor mensal médio das variáveis (HE, HE100, noturno + DSR) nas competências de ponto `comps`,
   * pelas horas médias × valor-hora de hoje (é como o RH faz a média física de horas).
   */
  mediaVariaveis(comps, m, cfg, salario) {
    if (!comps.length) return { valor: 0, meses: 0, he: 0, he100: 0, noturno: 0 };
    const vh = Payroll.valorHora(cfg, salario);
    let tot = 0, he = 0, he100 = 0, not = 0;
    comps.forEach(c => {
      const t = m.periodo(c).totais;
      const v = t.he / 60 * vh * (1 + U.num(cfg.heDiaUtilPct) / 100)
        + t.he100 / 60 * vh * (1 + U.num(cfg.heDescansoPct) / 100)
        + t.noturno / 60 * vh * U.num(cfg.noturnoPct) / 100;
      const dsr = cfg.dsrSobreVariaveis && t.diasUteis ? t.diasDsr / t.diasUteis : 0;
      tot += v * (1 + dsr);
      he += t.he; he100 += t.he100; not += t.noturno;
    });
    const n = comps.length;
    return { valor: U.round2(tot / n), meses: n, he: he / n, he100: he100 / n, noturno: not / n };
  },

  /** Faltas injustificadas registradas entre a e b (inclusive). */
  faltas(registros, a, b) {
    return Object.keys(registros).filter(d => d >= a && d <= b && registros[d] && registros[d].Tipo === 'falta').length;
  },

  /** Dias de férias pela quantidade de faltas no período aquisitivo (art. 130 CLT). */
  diasDireito(faltas) {
    if (faltas <= 5) return 30;
    if (faltas <= 14) return 24;
    if (faltas <= 23) return 18;
    if (faltas <= 32) return 12;
    return 0;
  },

  /** Avos (meses com 15+ dias) entre a e b, descontando faltas em cada mês. */
  avos(a, b, registros) {
    let n = 0;
    const meses = [];
    // implementação por mês civil (13º) — férias usam avosAniversario
    let comp = a.slice(0, 7);
    while (comp <= b.slice(0, 7)) {
      const ini2 = comp + '-01' > a ? comp + '-01' : a;
      const fimMes = U.dateInComp(comp, 31);
      const fim2 = fimMes < b ? fimMes : b;
      const dias = U.diffDays(ini2, fim2) + 1 - Beneficios.faltas(registros, ini2, fim2);
      const conta = dias >= 15;
      if (conta) n++;
      meses.push({ comp, dias, conta });
      comp = U.addMonths(comp, 1);
    }
    return { avos: Math.min(12, n), meses };
  },

  /** Avos de férias: frações de 1 mês contadas a partir do início do período aquisitivo. */
  avosAniversario(inicio, ate, registros) {
    let n = 0;
    for (let k = 0; k < 12; k++) {
      const ini = U.addMonthsIso(inicio, k);
      if (ini > ate) break;
      const fimFrac = U.addDays(U.addMonthsIso(inicio, k + 1), -1);
      const fim = fimFrac < ate ? fimFrac : ate;
      if (U.diffDays(ini, fim) + 1 - Beneficios.faltas(registros, ini, fim) >= 15) n++;
    }
    return n;
  },

  // ── 13º salário ──────────────────────────────────────────
  decimoTerceiro(ano, registros, cfgIn, hoje, mIn) {
    const cfg = Payroll.config(cfgIn);
    const m = mIn || Beneficios.memo(registros, cfg);
    const adm = Beneficios.admissao(cfg, registros);
    const ini = adm > ano + '-01-01' ? adm : ano + '-01-01';
    const fim = ano + '-12-31';
    if (ini > fim) return null;
    const av = Beneficios.avos(ini, fim, registros);
    const salario = Payroll.salarioEm(cfg, ano + '-12-01');
    // média: meses de ponto do ano até novembro que já terminaram (ou o mês anterior a hoje)
    const ultimo = [ano + '-11', U.addMonths(U.comp(hoje), -1)].sort()[0];
    const comps = [];
    for (let c = ini.slice(0, 7); c <= ultimo; c = U.addMonths(c, 1)) comps.push(c);
    const media = Beneficios.mediaVariaveis(comps, m, cfg, salario);
    const remuneracao = salario + U.num(cfg.adicionaisFixos) + media.valor;
    const bruto = U.round2(remuneracao * av.avos / 12);
    const salNov = Payroll.salarioEm(cfg, ano + '-10-31') || salario;
    const p1 = U.round2((salNov + U.num(cfg.adicionaisFixos)) * av.avos / 12 / 2);
    const inss = Payroll.inss(bruto, cfg.inss);
    const t13 = Object.assign({}, cfg.irrf, { descontoSimplificado: 0 }); // 13º: só deduções legais
    const ir = Payroll.irrf(bruto, inss, U.num(cfg.dependentes), t13);
    const p2 = U.round2(bruto - p1 - inss - ir.valor);
    const d1 = Payroll.diaUtilAnterior(ano + '-11-30', cfg);
    const d2 = Payroll.diaUtilAnterior(ano + '-12-20', cfg);
    return {
      ano, avos: av.avos, meses: av.meses, salario, media, remuneracao: U.round2(remuneracao), bruto,
      primeira: { valor: p1, data: d1, paga: hoje > d1 },
      segunda: { bruto: U.round2(bruto - p1), inss, irrf: ir.valor, irrfReducao: ir.reducao, valor: p2, data: d2, paga: hoje > d2 },
      liquido: U.round2(p1 + p2), fgts: U.round2(bruto * Beneficios.config(cfg).fgtsPct / 100)
    };
  },

  // ── Férias ───────────────────────────────────────────────
  /** Períodos aquisitivos desde a admissão até `hoje` (+1 futuro). */
  periodosAquisitivos(adm, hoje) {
    const out = [];
    for (let k = 0; k < 40; k++) {
      const ini = U.addYears(adm, k);
      if (ini > hoje && k > 0) break;
      const fim = U.addDays(U.addYears(adm, k + 1), -1);
      out.push({ n: k + 1, inicio: ini, fim, disponivelEm: U.addDays(fim, 1), limite: U.addDays(U.addYears(fim, 1), 0), completo: fim < hoje });
    }
    return out;
  },

  /**
   * Simula férias.
   * opts: { inicio, dias (gozo), abonoDias (vendidos), adiantar13, periodo (n) }
   * gozadas: [{Inicio, Dias, AbonoDias, Periodo}] — férias já registradas (para saber o que falta).
   */
  ferias(registros, cfgIn, hoje, opts, gozadas, mIn) {
    const cfg = Payroll.config(cfgIn);
    const m = mIn || Beneficios.memo(registros, cfg);
    opts = opts || {};
    const adm = Beneficios.admissao(cfg, registros);
    const periodos = Beneficios.periodosAquisitivos(adm, hoje).map(p => {
      const faltas = Beneficios.faltas(registros, p.inicio, p.fim < hoje ? p.fim : hoje);
      const direito = Beneficios.diasDireito(faltas);
      const usados = (gozadas || []).filter(g => Number(g.Periodo) === p.n).reduce((s, g) => s + U.num(g.Dias) + U.num(g.AbonoDias), 0);
      const avos = p.completo ? 12 : Beneficios.avosAniversario(p.inicio, hoje, registros);
      return Object.assign(p, {
        faltas, direito, usados, saldo: Math.max(0, direito - usados), avos,
        proporcionais: U.round2(direito * avos / 12),
        status: p.completo ? (usados >= direito ? 'gozado' : hoje > p.limite ? 'vencido (em dobro)' : 'disponível') : 'em andamento'
      });
    });
    // período escolhido: o pedido, senão o mais antigo com saldo
    const alvo = periodos.find(p => p.n === Number(opts.periodo)) ||
      periodos.find(p => p.saldo > 0 && p.completo) || periodos.find(p => !p.completo) || periodos[periodos.length - 1];
    const direito = alvo.saldo || alvo.direito;
    const abonoDias = Math.min(Math.floor(direito / 3), Math.max(0, U.num(opts.abonoDias)));
    const dias = Math.max(0, Math.min(direito - abonoDias, U.num(opts.dias) || direito - abonoDias));
    let inicio = opts.inicio ? U.toIso(opts.inicio) : (alvo.disponivelEm > hoje ? alvo.disponivelEm : U.addDays(hoje, 30));
    // art. 134 §3º: não pode começar nos 2 dias antes de feriado ou do repouso semanal (domingo)
    const fer = Payroll.feriados(cfg, [Number(inicio.slice(0, 4)), Number(inicio.slice(0, 4)) + 1]);
    const descanso = d => U.weekday(d) === 0 || !!fer[d];
    const valido = d => U.ehDiaUtil(d, fer) && !descanso(U.addDays(d, 1)) && !descanso(U.addDays(d, 2));
    let ajustado = false;
    for (let i = 0; i < 14 && !valido(inicio); i++) { inicio = U.addDays(inicio, 1); ajustado = true; }
    const salario = Payroll.salarioEm(cfg, inicio);
    // média das variáveis: meses de ponto do período aquisitivo já fechados
    const ultimo = [alvo.fim.slice(0, 7), U.addMonths(U.comp(hoje), -1)].sort()[0];
    const comps = [];
    for (let c = alvo.inicio.slice(0, 7); c <= ultimo; c = U.addMonths(c, 1)) comps.push(c);
    const media = Beneficios.mediaVariaveis(comps.slice(-12), m, cfg, salario);
    const rem = salario + U.num(cfg.adicionaisFixos) + media.valor;
    const valorFerias = U.round2(rem / 30 * dias);
    const terco = U.round2(valorFerias / 3);
    const valorAbono = U.round2(rem / 30 * abonoDias);
    const tercoAbono = U.round2(valorAbono / 3);
    const inss = Payroll.inss(valorFerias + terco, cfg.inss);
    const ir = Payroll.irrf(valorFerias + terco, inss, U.num(cfg.dependentes), cfg.irrf);
    let adiant13 = 0;
    if (opts.adiantar13) {
      const d = Beneficios.decimoTerceiro(Number(inicio.slice(0, 4)), registros, cfg, hoje, m);
      adiant13 = d ? d.primeira.valor : 0;
    }
    const liquido = U.round2(valorFerias + terco + valorAbono + tercoAbono - inss - ir.valor + adiant13);
    const fim = U.addDays(inicio, dias - 1);
    return {
      periodos, periodo: alvo, direito, dias, abonoDias, inicio, fim, retorno: U.addDays(fim, 1), inicioAjustado: ajustado,
      dataPagamento: Payroll.diaUtilAnterior(U.addDays(inicio, -2), cfg),
      salario, media, remuneracao: U.round2(rem),
      valorFerias, terco, valorAbono, tercoAbono, inss, irrf: ir.valor, irrfReducao: ir.reducao, adiantamento13: adiant13,
      bruto: U.round2(valorFerias + terco + valorAbono + tercoAbono + adiant13),
      liquido,
      // o mês das férias: o salário vem com os dias de férias descontados
      impactoSalario: U.round2(salario / 30 * Math.min(30, dias)),
      fgts: U.round2((valorFerias + terco) * Beneficios.config(cfg).fgtsPct / 100)
    };
  },

  // ── FGTS ─────────────────────────────────────────────────
  /**
   * Extrato estimado do FGTS desde a admissão: depósito mensal (8% da remuneração),
   * 13º e férias, com juros (JAM 3% a.a. + TR) creditados todo dia 10.
   */
  fgts(registros, cfgIn, hoje, extras, mIn) {
    const cfg = Payroll.config(cfgIn);
    const b = Beneficios.config(cfg);
    const m = mIn || Beneficios.memo(registros, cfg);
    const adm = Beneficios.admissao(cfg, registros);
    const taxa = Math.pow(1 + b.fgtsJamAnualPct / 100, 1 / 12) - 1 + b.fgtsTrMensalPct / 100;
    const eventos = []; // {data, valor, desc, comp}
    const compHoje = U.comp(hoje);
    for (let c = adm.slice(0, 7); c <= compHoje; c = U.addMonths(c, 1)) {
      const f = m.folha(c);
      eventos.push({ data: U.dateInComp(U.addMonths(c, 1), 20), valor: U.round2(f.baseInss * b.fgtsPct / 100), base: f.baseInss, desc: 'Salário ' + c.slice(5) + '/' + c.slice(0, 4), comp: c, parcial: f.parcial });
    }
    (extras || []).forEach(e => { if (e && e.valor) eventos.push(e); });
    if (U.num(b.fgtsSaldoInicial) > 0) eventos.push({ data: U.toIso(b.fgtsSaldoInicialEm) || adm, valor: U.num(b.fgtsSaldoInicial), desc: 'Saldo anterior', comp: '' });
    eventos.sort((x, y) => (x.data < y.data ? -1 : 1));
    // percorre mês a mês: crédito de juros no dia 10 sobre o saldo do mês anterior
    const fimProj = U.addMonths(compHoje, 2);
    let saldo = 0, juros = 0, depositado = 0;
    const linhas = [];
    let i = 0;
    for (let c = adm.slice(0, 7); c <= fimProj; c = U.addMonths(c, 1)) {
      const dia10 = c + '-10';
      const j = U.round2(saldo * taxa);
      if (saldo > 0) { saldo = U.round2(saldo + j); juros = U.round2(juros + j); }
      let dep = 0;
      const desc = [];
      while (i < eventos.length && eventos[i].data.slice(0, 7) <= c) { dep += eventos[i].valor; desc.push(eventos[i].desc); i++; }
      saldo = U.round2(saldo + dep);
      depositado = U.round2(depositado + dep);
      linhas.push({ comp: c, juros: saldo > 0 ? j : 0, deposito: U.round2(dep), descricao: desc.join(' + '), saldo, previsto: dia10 > hoje || U.dateInComp(c, 20) > hoje });
    }
    const atual = linhas.filter(l => !l.previsto).slice(-1)[0] || { saldo: 0 };
    const aDepositar = eventos.filter(e => e.data > hoje && e.data.slice(0, 7) <= fimProj).reduce((s, e) => s + e.valor, 0);
    return {
      taxaMensalPct: U.round2(taxa * 10000) / 100,
      saldoHoje: atual.saldo,
      aDepositar: U.round2(aDepositar),
      depositado: U.round2(eventos.filter(e => e.data <= hoje).reduce((s, e) => s + e.valor, 0)),
      jurosAcumulados: U.round2(linhas.filter(l => !l.previsto).reduce((s, l) => s + l.juros, 0)),
      multa40: U.round2(atual.saldo * 0.4),
      linhas,
      eventos
    };
  },

  // ── Rescisão (simulação) ─────────────────────────────────
  /**
   * tipo: 'sem_justa_causa' | 'pedido' | 'acordo' (art. 484-A) | 'justa_causa'
   * avisoIndenizado: true (empresa paga o aviso) | false (trabalhado)
   */
  rescisao(registros, cfgIn, hoje, opts, gozadas, fgtsSaldo, mIn) {
    const cfg = Payroll.config(cfgIn);
    const m = mIn || Beneficios.memo(registros, cfg);
    opts = opts || {};
    const tipo = opts.tipo || 'sem_justa_causa';
    const data = U.toIso(opts.data) || hoje;
    const adm = Beneficios.admissao(cfg, registros);
    const salario = Payroll.salarioEm(cfg, data);
    const anos = Math.floor(U.mesesEntre(adm, data) / 12);
    const avisoDias = Math.min(90, 30 + 3 * anos);
    const indenizado = opts.avisoIndenizado !== false;
    const diasAviso = tipo === 'sem_justa_causa' && indenizado ? avisoDias : tipo === 'acordo' && indenizado ? Math.floor(avisoDias / 2) : 0;
    const projetada = U.addDays(data, diasAviso); // aviso indenizado projeta o contrato (art. 487 §1º)
    const linhas = [];
    const add = (nome, valor, tributa, obs) => { const v = U.round2(valor); if (v) linhas.push({ nome, valor: v, tributa: !!tributa, obs: obs || '' }); };
    const diaria = salario / 30;
    add('Saldo de salário', diaria * Number(data.slice(8, 10)), true, data.slice(8, 10) + ' dias');
    if (diasAviso) add('Aviso prévio indenizado', diaria * diasAviso, false, diasAviso + ' dias');
    const justa = tipo === 'justa_causa';
    const comps = [];
    for (let c = U.addMonths(U.comp(data), -12); c < U.comp(data); c = U.addMonths(c, 1)) if (c >= adm.slice(0, 7)) comps.push(c);
    const media = Beneficios.mediaVariaveis(comps, m, cfg, salario);
    const rem = salario + U.num(cfg.adicionaisFixos) + media.valor;
    if (!justa) {
      const ano = Number(projetada.slice(0, 4));
      const ini13 = adm > ano + '-01-01' ? adm : ano + '-01-01';
      const av = Beneficios.avos(ini13, projetada, registros).avos;
      const p1Paga = data > Payroll.diaUtilAnterior(data.slice(0, 4) + '-11-30', cfg) && data.slice(0, 4) === projetada.slice(0, 4);
      add('13º proporcional', rem * av / 12 * (tipo === 'acordo' ? 1 : 1), true, av + '/12');
      if (p1Paga) add('(−) 1ª parcela do 13º já paga', -rem * av / 12 / 2, false);
    }
    // férias
    const per = Beneficios.periodosAquisitivos(adm, projetada);
    let vencidas = 0, prop = 0;
    per.forEach(p => {
      const usados = (gozadas || []).filter(g => Number(g.Periodo) === p.n).reduce((s, g) => s + U.num(g.Dias) + U.num(g.AbonoDias), 0);
      const direito = Beneficios.diasDireito(Beneficios.faltas(registros, p.inicio, p.fim));
      if (p.fim < projetada) vencidas += Math.max(0, direito - usados);
      else if (!justa) prop += direito * Beneficios.avosAniversario(p.inicio, projetada, registros) / 12;
    });
    if (vencidas) { add('Férias vencidas', rem / 30 * vencidas, false, vencidas + ' dias'); add('1/3 sobre férias vencidas', rem / 30 * vencidas / 3, false); }
    if (prop) { add('Férias proporcionais', rem / 30 * prop, false, U.round2(prop) + ' dias'); add('1/3 sobre férias proporcionais', rem / 30 * prop / 3, false); }
    if (tipo === 'pedido' && !indenizado && opts.descontarAviso) add('(−) Aviso prévio não cumprido', -salario, false);
    const baseInss = linhas.filter(l => l.tributa).reduce((s, l) => s + l.valor, 0);
    const inss = Payroll.inss(Math.max(0, baseInss), cfg.inss);
    const ir = Payroll.irrf(Math.max(0, baseInss), inss, U.num(cfg.dependentes), cfg.irrf);
    const totalVerbas = linhas.reduce((s, l) => s + l.valor, 0);
    const fgts = U.num(fgtsSaldo);
    const multaPct = tipo === 'sem_justa_causa' ? 40 : tipo === 'acordo' ? 20 : 0;
    const saquePct = tipo === 'sem_justa_causa' ? 100 : tipo === 'acordo' ? 80 : 0;
    return {
      tipo, data, dataProjetada: projetada, avisoDias, diasAviso, anos, salario, media,
      linhas, inss, irrf: ir.valor,
      liquidoVerbas: U.round2(totalVerbas - inss - ir.valor),
      fgtsSaldo: U.round2(fgts), multaFgts: U.round2(fgts * multaPct / 100), multaPct,
      saqueFgts: U.round2(fgts * saquePct / 100 + fgts * multaPct / 100), saquePct,
      seguroDesemprego: tipo === 'sem_justa_causa',
      totalDisponivel: U.round2(totalVerbas - inss - ir.valor + fgts * saquePct / 100 + fgts * multaPct / 100)
    };
  },

  /** Tudo junto para a tela de benefícios (um memo só). */
  resumo(registros, cfgIn, hoje, gozadas, opts) {
    const cfg = Payroll.config(cfgIn);
    const m = Beneficios.memo(registros, cfg);
    opts = opts || {};
    const ano = Number(hoje.slice(0, 4));
    const d13 = Beneficios.decimoTerceiro(ano, registros, cfg, hoje, m);
    const d13prox = Beneficios.decimoTerceiro(ano + 1, registros, cfg, hoje, m);
    const ferias = Beneficios.ferias(registros, cfg, hoje, opts.ferias, gozadas, m);
    // eventos extras no FGTS: 13º (1ª parcela deposita em dez, 2ª em jan) e férias registradas
    const extras = [];
    for (let a = Number(Beneficios.admissao(cfg, registros).slice(0, 4)); a <= ano; a++) {
      const d = a === ano ? d13 : Beneficios.decimoTerceiro(a, registros, cfg, hoje, m);
      if (!d) continue;
      const pct = Beneficios.config(cfg).fgtsPct / 100;
      extras.push({ data: a + '-12-20', valor: U.round2(d.primeira.valor * pct), desc: '13º 1ª parcela', comp: a + '-11' });
      extras.push({ data: (a + 1) + '-01-20', valor: U.round2((d.bruto - d.primeira.valor) * pct), desc: '13º 2ª parcela', comp: a + '-12' });
    }
    (gozadas || []).forEach(g => {
      const f = Beneficios.ferias(registros, cfg, hoje, { inicio: g.Inicio, dias: g.Dias, abonoDias: g.AbonoDias, periodo: g.Periodo }, [], m);
      extras.push({ data: U.dateInComp(U.addMonths(U.comp(f.dataPagamento), 1), 20), valor: f.fgts, desc: 'Férias', comp: U.comp(f.dataPagamento) });
    });
    const fgts = Beneficios.fgts(registros, cfg, hoje, extras, m);
    const resc = Beneficios.rescisao(registros, cfg, hoje, opts.rescisao, gozadas, fgts.saldoHoje, m);
    return { hoje, admissao: Beneficios.admissao(cfg, registros), decimo: d13, decimoProximo: d13prox, ferias, fgts, rescisao: resc, config: Beneficios.config(cfg) };
  }
};
