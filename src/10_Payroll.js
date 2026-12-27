/**
 * 10_Payroll.js — motor de cálculo de salário a partir do ponto (CLT). Funções puras.
 *
 * Tudo que varia de empresa para empresa está em PAYROLL_DEFAULTS e é editável na tela
 * Salário → Configuração. As tabelas de INSS/IRRF também ficam lá (atualizar todo janeiro).
 *
 * Fluxo:  dia (batidas) → calcDia → calcPeriodo (soma do período de ponto)
 *         → calcFolha (rubricas, INSS, IRRF, líquido, adiantamento, datas de pagamento)
 */
const PAYROLL_DEFAULTS = {
  salarioBase: 3000,
  // reajustes/promoções: [{desde:'yyyy-mm-dd', valor}] — vale o último com desde ≤ data (vazio = salarioBase)
  salarioHistorico: [],
  admissao: '',                  // 'yyyy-mm-dd' — dias antes não são trabalhados (salário proporcional)
  adicionaisFixos: 0,            // periculosidade/insalubridade/etc. (entra no valor-hora)
  horasMensais: 220,
  // Com só 2 batidas (entrada/saída), desconta este intervalo do dia (e do período noturno).
  intervaloAutoMin: 0,
  // Banco de horas: o saldo do dia (fora da tolerância) vai para o banco até o limite diário;
  // o que passar do limite vira HE. Saldo negativo vira débito no banco (não desconta).
  bancoHoras: false,
  bancoLimiteDiarioMin: 120,
  // Salário = salário × horas normais cumpridas ÷ horas a cumprir do mês (falta já sai aqui).
  salarioProporcionalHoras: false,
  // HE e adicional noturno do mês M são pagos na folha de M+1 (DSR pelos dias de M+1).
  variaveisMesSeguinte: false,
  // Bônus da hora reduzida entra nas horas trabalhadas (CLT). false = só no adicional.
  horaNoturnaNaJornada: true,
  // jornada contratual em minutos, de domingo (0) a sábado (6)
  jornadaSemanaMin: [0, 480, 480, 480, 480, 480, 0],
  // mudanças de jornada: [{desde:'yyyy-mm-dd', semanaMin:[dom..sáb]}] — vale a última com desde ≤ dia
  jornadaHistorico: [],
  // lançamentos manuais no banco de horas: [{id, comp:'yyyy-mm', min (+/−), obs}] — contam só naquele mês
  bancoAjustes: [],
  // descontos/proventos pontuais do holerite (consignado CLT, coparticipação, bônus…):
  // [{id, comp:'yyyy-mm', tipo:'desconto'|'provento', nome, valor, parcelas (1 = só o mês), incide (entra na base de INSS/IR)}]
  lancamentosMes: [],
  // dia de repouso semanal remunerado (DSR). Trabalho nele = HE 100%.
  // Dia sem jornada que NÃO é descanso (ex.: sábado no 5x2) = HE no % de dia útil.
  diasDescanso: [0],
  toleranciaMin: 10,             // art. 58 §1º CLT: até 10 min/dia não conta (nem HE, nem atraso)
  heDiaUtilPct: 50,
  heDescansoPct: 100,            // domingo, feriado ou folga trabalhada
  noturnoInicio: '22:00',
  noturnoFim: '05:00',
  noturnoPct: 20,
  horaNoturnaReduzida: true,     // 52min30s = 1h
  descontarAtrasos: true,
  descontarFaltasDsr: true,      // falta injustificada também tira o DSR da semana
  dsrSobreVariaveis: true,       // reflexo de HE e noturno no DSR (Súmula 172 TST)
  diaFechamentoPonto: 0,         // 0 = mês civil; 20 = ponto de 21/mês anterior a 20/mês
  dependentes: 0,
  vtValorMensal: 0,              // custo do VT no mês (0 = não usa)
  vtPct: 6,
  outrosProventos: [],           // [{nome, valor}]
  outrosDescontos: [],           // [{nome, valor}] ex.: plano de saúde, VR
  adiantamentoPct: 40,           // % do salário base pago como vale (0 = não tem)
  diaAdiantamento: 20,
  regraPagamento: 'quintoDiaUtil', // 'quintoDiaUtil' (mês seguinte) | 'diaFixo' (mês seguinte) | 'ultimoDiaUtil' (do próprio mês)
  diaPagamento: 5,
  fatorCalibracao: 1,            // multiplicador aplicado ao líquido (ajuste fino contra o RH)
  feriadosExtras: [],            // ['yyyy-mm-dd'] estaduais/municipais/ponte
  inss: {
    vigencia: '2026',
    faixas: [[1621.00, 7.5], [2902.84, 9], [4354.27, 12], [8475.55, 14]]
  },
  irrf: {
    vigencia: '2026',
    faixas: [[2428.80, 0, 0], [2826.65, 7.5, 182.16], [3751.05, 15, 394.16], [4664.68, 22.5, 675.49], [null, 27.5, 908.73]],
    deducaoDependente: 189.59,
    descontoSimplificado: 607.20,
    // Lei 15.270/2025: redução mensal do imposto
    redutorIsencaoAte: 5000.00,  // até aqui o imposto zera (redução até redutorMaximo)
    redutorMaximo: 312.89,
    redutorLimite: 7350.00,      // entre 5.000,01 e 7.350: redução = A − B × rendimento
    redutorA: 978.62,
    redutorB: 0.133145
  }
};

const TIPOS_DIA = {
  normal: 'Normal',
  folga: 'Folga',
  feriado: 'Feriado',
  falta: 'Falta',
  abono: 'Abono (jornada paga)',
  atestado: 'Atestado',
  ferias: 'Férias',
  compensado: 'Compensação (banco)',
  quitacao: 'Quitação de banco (vira HE)'
};

/** Tipos de holerite real para a comparação com o RH. */
const TIPOS_HOLERITE = {
  mensal: 'Mensal (vale + salário)',
  '13-1': '13º · 1ª parcela',
  '13-2': '13º · 2ª parcela',
  ferias: 'Férias'
};

const Payroll = {
  config(cfg) {
    const c = Object.assign({}, PAYROLL_DEFAULTS, cfg || {});
    c.inss = Object.assign({}, PAYROLL_DEFAULTS.inss, (cfg || {}).inss || {});
    c.irrf = Object.assign({}, PAYROLL_DEFAULTS.irrf, (cfg || {}).irrf || {});
    return c;
  },

  /** Salário vigente numa data (histórico de reajustes; sem histórico = salarioBase). */
  salarioEm(cfg, iso) {
    const h = (cfg.salarioHistorico || []).filter(x => x && x.desde && U.num(x.valor) > 0)
      .map(x => ({ desde: U.toIso(x.desde), valor: U.num(x.valor) }))
      .sort((a, b) => (a.desde < b.desde ? -1 : 1));
    if (!h.length) return U.num(cfg.salarioBase);
    let v = 0;
    h.forEach(x => { if (x.desde <= iso) v = x.valor; });
    return v;
  },

  /** Jornada da semana (min, dom..sáb) vigente num dia: a inicial ou a última mudança com desde ≤ dia. */
  jornadaEm(cfg, iso) {
    let j = cfg.jornadaSemanaMin, desde = '';
    (cfg.jornadaHistorico || []).forEach(h => {
      const d = h && U.toIso(h.desde);
      if (d && d <= iso && d >= desde && Array.isArray(h.semanaMin) && h.semanaMin.length === 7) { j = h.semanaMin; desde = d; }
    });
    return j;
  },

  /** Soma (min) dos lançamentos manuais do banco de horas de uma competência. */
  ajusteBanco(cfg, comp) {
    return (cfg.bancoAjustes || []).reduce((s, a) => s + (a && a.comp === comp ? U.num(a.min) : 0), 0);
  },

  /** Lançamentos pontuais que caem na competência (com o número da parcela). */
  lancamentosEm(cfg, comp) {
    const out = [];
    (cfg.lancamentosMes || []).forEach(l => {
      if (!l || !l.comp || !(U.num(l.valor) > 0)) return;
      const n = Math.max(1, Math.round(U.num(l.parcelas) || 1));
      for (let k = 0; k < n; k++) {
        if (U.addMonths(l.comp, k) === comp) { out.push(Object.assign({}, l, { parcela: k + 1, parcelas: n })); break; }
      }
    });
    return out;
  },

  valorHora(cfg, salario) {
    const s = salario === undefined ? U.num(cfg.salarioBase) : salario;
    return (s + U.num(cfg.adicionaisFixos)) / (U.num(cfg.horasMensais) || 220);
  },

  /** Conjunto de feriados (nacionais + extras) para os anos informados. */
  feriados(cfg, anos) {
    const set = {};
    anos.forEach(a => U.feriadosNacionais(a).forEach(d => { set[d] = true; }));
    (cfg.feriadosExtras || []).forEach(d => { if (d) set[U.toIso(d)] = true; });
    return set;
  },

  /** Lê "08:00 12:00 13:00 17:48" (ou com vírgulas/traços) → [480, 720, 780, 1068] */
  parseMarcacoes(txt) {
    if (Array.isArray(txt)) return txt.map(U.hm).filter(v => v !== null);
    return String(txt || '').split(/[\s,;|–—-]+/).map(U.hm).filter(v => v !== null);
  },

  /** Minutos noturnos dentro de [a, b] (minutos absolutos a partir de 00:00 do dia). */
  minutosNoturnos(a, b, cfg) {
    const ini = U.hm(cfg.noturnoInicio), fim = U.hm(cfg.noturnoFim);
    let total = 0;
    for (let k = -1; k <= 2; k++) {
      const ws = (k - 1) * 1440 + ini;     // ex.: 22:00 do dia anterior
      const we = k * 1440 + fim;           // até 05:00 do dia k
      total += Math.max(0, Math.min(b, we) - Math.max(a, ws));
    }
    return total;
  },

  /**
   * Calcula um dia.
   * @param {string} data 'yyyy-mm-dd'
   * @param {{Tipo?:string, Marcacoes?:string}|null} reg  registro do ponto (null = sem registro)
   * @param {object} cfg
   * @param {object} feriados  { 'yyyy-mm-dd': true }
   */
  calcDia(data, reg, cfg, feriados, opts) {
    const wd = U.weekday(data);
    const ehFeriado = !!feriados[data];
    const tipo = (reg && reg.Tipo) || (ehFeriado ? 'feriado' : 'normal');
    const jornadaContrato = U.num(Payroll.jornadaEm(cfg, data)[wd]);
    const descanso = ehFeriado || tipo === 'feriado' || tipo === 'folga' || (cfg.diasDescanso || [0]).indexOf(wd) >= 0;
    const jornada = descanso ? 0 : jornadaContrato;
    const tol = U.num(cfg.toleranciaMin);

    const out = {
      data, diaSemana: wd, tipo, feriado: ehFeriado, descanso, jornada,
      previsto: !reg, trabalhado: 0, normal: 0, noturno: 0, he: 0, he100: 0, bh: 0, atraso: 0, falta: false,
      marcacoes: '', horas: '', alerta: ''
    };

    if (cfg.admissao && data < U.toIso(cfg.admissao)) {
      out.previsto = false;
      out.preAdmissao = true;
      return out;
    }

    if (!reg) {
      // Sem registro: assume jornada cumprida (é o que permite prever o mês antes de acabar).
      out.trabalhado = jornada;
      out.normal = jornada;
      if (jornada && opts && opts.noturnoMedio) out.noturno = opts.noturnoMedio;
      return out;
    }

    if (tipo === 'quitacao') {
      // Horas do banco pagas como HE no % de dia útil.
      const q = U.hm(reg.Horas) || 0;
      out.horas = reg.Horas ? U.fmtMin(q) : '';
      out.he = q;
      out.bh = -q;
      if (!q) out.alerta = 'Informe em "Horas" quantas horas do banco foram pagas.';
      return out;
    }

    const marcs = Payroll.parseMarcacoes(reg.Marcacoes);
    out.marcacoes = marcs.map(U.fmtMin).join(' ');
    if (marcs.length % 2 === 1) out.alerta = 'Número ímpar de batidas — a última foi ignorada.';

    // Ajusta virada de meia-noite: cada batida é sempre depois da anterior.
    const abs = [];
    marcs.forEach((m, i) => {
      let v = m;
      if (i > 0) while (v <= abs[i - 1]) v += 1440;
      abs.push(v);
    });

    let trab = 0, not = 0;
    for (let i = 0; i + 1 < abs.length; i += 2) {
      trab += abs[i + 1] - abs[i];
      not += Payroll.minutosNoturnos(abs[i], abs[i + 1], cfg);
    }
    const intervalo = U.num(cfg.intervaloAutoMin);
    if (intervalo > 0 && abs.length === 2) {
      trab = Math.max(0, trab - intervalo);
      not = Math.max(0, not - intervalo);   // intervalo tirado dentro do período noturno
    }
    // "Horas" informadas à mão substituem o cálculo pelas batidas (o noturno continua vindo delas).
    const manual = reg.Horas !== undefined && reg.Horas !== '' && reg.Horas !== null ? U.hm(reg.Horas) : null;
    if (manual !== null) { trab = manual; out.horas = U.fmtMin(manual); }

    const notEq = cfg.horaNoturnaReduzida ? not * 60 / 52.5 : not;
    const trabEq = trab + (cfg.horaNoturnaNaJornada ? notEq - not : 0);
    out.trabalhado = trabEq;
    out.noturno = notEq;

    if (tipo === 'falta') {
      out.falta = trab === 0;
      if (!out.falta) out.alerta = 'Marcado como falta mas tem batidas — considerei as horas trabalhadas.';
      else return out;
    }
    if (tipo === 'abono') {
      // Jornada paga como se cumprida (como a planilha e o RH); batidas só contam para o adicional noturno.
      // "Horas" preenchida é a hora absoluta do dia e manda.
      if (manual !== null) { out.trabalhado = manual; out.normal = manual; return out; }
      out.trabalhado = jornada || jornadaContrato;
      out.normal = out.trabalhado;
      return out;
    }
    if (tipo === 'compensado' && cfg.bancoHoras) {
      // Folga paga com horas do banco.
      out.trabalhado = jornada || jornadaContrato;
      out.normal = out.trabalhado;
      out.bh = -out.trabalhado;
      return out;
    }
    if (tipo === 'ferias') {
      // Férias são pagas à parte (antes de começar): o dia sai do salário do mês e das horas a cumprir.
      out.ferias = true;
      out.jornada = 0;
      out.trabalhado = 0;
      out.noturno = 0;
      return out;
    }
    if (tipo === 'atestado' || tipo === 'compensado') {
      // Jornada abonada: não gera atraso; horas além da jornada contam como HE.
      const extra = trabEq - jornada;
      if (trab > 0 && extra > tol) out.he = extra;
      out.trabalhado = Math.max(trabEq, jornada);
      out.normal = jornada;
      return out;
    }

    if (descanso) {
      out.he100 = trabEq;              // tudo que trabalhar no descanso é extra a 100%
      return out;
    }

    if (trab === 0 && jornada > 0 && tipo === 'normal') {
      out.falta = true;
      out.alerta = 'Dia útil sem batidas — contado como falta.';
      return out;
    }

    const diff = trabEq - jornada;
    if (cfg.bancoHoras) {
      const lim = U.num(cfg.bancoLimiteDiarioMin);
      if (diff > lim) { out.bh = lim; out.he = diff - lim; }
      else if (Math.abs(diff) > tol) out.bh = diff;
      out.normal = trabEq - out.he - out.bh;
      return out;
    }
    if (Math.abs(diff) <= tol) { out.normal = trabEq; return out; }
    if (diff > 0) out.he = diff; else out.atraso = -diff;
    out.normal = trabEq - out.he;
    return out;
  },

  /** Datas de início/fim do período de ponto que é pago na competência. */
  periodo(comp, cfg) {
    const f = U.num(cfg.diaFechamentoPonto);
    if (!f) return { inicio: comp + '-01', fim: comp + '-' + U.pad(U.daysInMonth(comp)) };
    const prev = U.addMonths(comp, -1);
    return { inicio: U.addDays(U.dateInComp(prev, f), 1), fim: U.dateInComp(comp, f) };
  },

  /**
   * Noturno médio (min) dos últimos dias de jornada registrados até `ate` — usado para prever
   * o adicional dos dias ainda sem batida de quem trabalha à noite.
   */
  noturnoMedio(registros, cfg, ate, fer) {
    const datas = Object.keys(registros).filter(d => d <= ate).sort().reverse();
    const vals = [];
    for (const d of datas) {
      const r = registros[d];
      if (!r || (r.Tipo && r.Tipo !== 'normal')) continue;
      const x = Payroll.calcDia(d, r, cfg, fer);
      if (x.jornada > 0 && x.trabalhado > 0) vals.push(x.noturno);
      if (vals.length >= 20) break;
    }
    if (!vals.length) return 0;
    return vals.reduce((s, v) => s + v, 0) / vals.length;
  },

  /** Saldo do banco de horas (min) de todos os dias registrados até `ate`. */
  saldoBanco(registros, cfgIn, ate) {
    const cfg = Payroll.config(cfgIn);
    if (!cfg.bancoHoras) return 0;
    const datas = Object.keys(registros).filter(d => d <= ate);
    const anos = {};
    datas.forEach(d => { anos[d.slice(0, 4)] = true; });
    const fer = Payroll.feriados(cfg, Object.keys(anos).map(Number));
    const dias = datas.reduce((s, d) => s + Payroll.calcDia(d, registros[d], cfg, fer).bh, 0);
    const compAte = ate.slice(0, 7);
    const manual = (cfg.bancoAjustes || []).reduce((s, a) => s + (a && a.comp && a.comp <= compAte ? U.num(a.min) : 0), 0);
    return dias + manual;
  },

  /**
   * Soma o período. registros = { 'yyyy-mm-dd': {Tipo, Marcacoes, Horas} }
   */
  calcPeriodo(comp, registros, cfg) {
    cfg = Payroll.config(cfg);
    const p = Payroll.periodo(comp, cfg);
    const anos = [Number(p.inicio.slice(0, 4)) - 1, Number(p.inicio.slice(0, 4)), Number(p.fim.slice(0, 4))];
    const fer = Payroll.feriados(cfg, anos);
    const opts = { noturnoMedio: Payroll.noturnoMedio(registros, cfg, p.fim, fer) };
    const dias = [];
    const tot = { trabalhado: 0, normal: 0, aCumprir: 0, noturno: 0, he: 0, he100: 0, bh: 0, atraso: 0, faltas: 0, diasDsr: 0, diasUteis: 0, semanasComFalta: 0, diasPrevistos: 0, diasRegistrados: 0, diasJornada: 0, diasFerias: 0 };
    const semanasFalta = {};
    for (let d = p.inicio; d <= p.fim; d = U.addDays(d, 1)) {
      const r = Payroll.calcDia(d, registros[d] || null, cfg, fer, opts);
      dias.push(r);
      tot.trabalhado += r.trabalhado;
      tot.normal += r.normal;
      tot.aCumprir += r.jornada;
      if (r.jornada) tot.diasJornada++;
      tot.noturno += r.noturno;
      tot.he += r.he;
      tot.he100 += r.he100;
      tot.bh += r.bh;
      tot.atraso += r.atraso;
      if (r.ferias) tot.diasFerias++;
      if (r.previsto) { if (r.jornada) tot.diasPrevistos++; }
      else if (!r.preAdmissao) tot.diasRegistrados++;
      if (r.falta) {
        tot.faltas++;
        semanasFalta[U.addDays(d, -r.diaSemana)] = true; // chave = domingo da semana
      }
      // DSR: domingos e feriados do período
      if (r.diaSemana === 0 || r.feriado) tot.diasDsr++; else tot.diasUteis++;
    }
    tot.semanasComFalta = Object.keys(semanasFalta).length;
    return { comp, periodo: p, dias, totais: tot };
  },

  /**
   * INSS progressivo pela tabela com "parcela a deduzir" (como a planilha e a tabela oficial):
   * base × alíquota da faixa − dedução (já arredondada em centavos), limitado ao teto.
   */
  inss(base, tabela) {
    const f = tabela.faixas;
    if (!(base > 0) || !f.length) return 0;
    const sl = Math.min(base, f[f.length - 1][0]);
    let k = f.findIndex(([teto]) => sl <= teto);
    if (k < 0) k = f.length - 1;
    let ded = 0, ant = 0;
    for (let i = 0; i < k; i++) { ded += (f[i][0] - ant) * (f[k][1] - f[i][1]) / 100; ant = f[i][0]; }
    return U.round2(Math.max(0, sl * f[k][1] / 100 - U.round2(ded)));
  },

  /**
   * IRRF mensal com a redução da Lei 15.270/2025.
   * @param rendimento  rendimentos tributáveis do mês (bruto sujeito ao IR)
   * @param inss        contribuição previdenciária
   */
  irrf(rendimento, inss, dependentes, t) {
    const legais = inss + dependentes * t.deducaoDependente;
    const deducao = Math.max(legais, t.descontoSimplificado);
    const base = Math.max(0, rendimento - deducao);
    let imposto = 0;
    for (const [teto, pct, parcela] of t.faixas) {
      if (teto === null || base <= teto) { imposto = base * pct / 100 - parcela; break; }
    }
    imposto = Math.max(0, imposto);
    let reducao = 0;
    if (rendimento <= t.redutorIsencaoAte) reducao = Math.min(imposto, t.redutorMaximo);
    else if (rendimento <= t.redutorLimite) reducao = Math.max(0, t.redutorA - t.redutorB * rendimento);
    return {
      base: U.round2(base),
      deducao: U.round2(deducao),
      usouSimplificado: t.descontoSimplificado > legais,
      impostoTabela: U.round2(imposto),
      reducao: U.round2(Math.min(reducao, imposto)),
      valor: U.round2(Math.max(0, imposto - reducao))
    };
  },

  /** N-ésimo dia útil (seg–sáb, sem feriados) do mês. */
  nDiaUtil(comp, n, cfg) {
    const fer = Payroll.feriados(cfg, [Number(comp.slice(0, 4))]);
    let count = 0;
    for (let day = 1; day <= U.daysInMonth(comp); day++) {
      const d = U.dateInComp(comp, day);
      if (U.weekday(d) !== 0 && !fer[d]) count++;
      if (count === n) return d;
    }
    return U.dateInComp(comp, U.daysInMonth(comp));
  },

  /** Último dia útil bancário (seg–sex, sem feriado) da competência. */
  ultimoDiaUtil(comp, cfg) {
    return Payroll.diaUtilAnterior(U.dateInComp(comp, 31), cfg);
  },

  /** Dia de pagamento antecipado para o dia útil anterior se cair em domingo/feriado. */
  diaUtilAnterior(iso, cfg) {
    const fer = Payroll.feriados(cfg, [Number(iso.slice(0, 4))]);
    let d = iso;
    while (U.weekday(d) === 0 || U.weekday(d) === 6 || fer[d]) d = U.addDays(d, -1);
    return d;
  },

  /**
   * Folha completa da competência.
   * Retorna rubricas (proventos/descontos), totais e datas de pagamento.
   */
  calcFolha(comp, registros, cfgIn) {
    const cfg = Payroll.config(cfgIn);
    const per = Payroll.calcPeriodo(comp, registros, cfg);
    const t = per.totais;
    const base = Payroll.salarioEm(cfg, per.periodo.fim);
    const vh = Payroll.valorHora(cfg, base);
    const diaria = base / 30;

    // Variáveis (HE, noturno): do próprio período ou do anterior (pagas no mês seguinte).
    let tv = t, vhV = vh, refV = '';
    if (cfg.variaveisMesSeguinte) {
      const perAnt = Payroll.calcPeriodo(U.addMonths(comp, -1), registros, cfg);
      tv = perAnt.totais;
      vhV = Payroll.valorHora(cfg, Payroll.salarioEm(cfg, perAnt.periodo.fim));
      refV = ' (ponto ' + U.addMonths(comp, -1).slice(5) + '/' + U.addMonths(comp, -1).slice(0, 4) + ')';
    }
    // simulador "se eu fizer X horas extras": minutos a mais nas variáveis (com DSR, INSS e IR de verdade)
    if (cfg.simularExtra) {
      const x = cfg.simularExtra;
      tv = Object.assign({}, tv, { he: tv.he + U.num(x.he), he100: tv.he100 + U.num(x.he100), noturno: tv.noturno + U.num(x.noturno) });
    }

    const prov = [];
    const desc = [];
    const add = (arr, nome, ref, valor, incideInss = true) => {
      const v = U.round2(valor);
      if (v) arr.push({ nome, ref, valor: v, incideInss });
    };

    // Dias de férias saem do salário do mês (as férias são pagas à parte).
    const fatorFerias = t.diasFerias ? Math.max(0, 30 - t.diasFerias) / 30 : 1;
    const baseMes = base * fatorFerias;
    const proporcional = !!cfg.salarioProporcionalHoras && t.aCumprir > 0;
    let horasSalario = null;
    if (proporcional) {
      horasSalario = Math.max(0, Math.min(t.normal, t.aCumprir));
      add(prov, 'Salário', U.fmtMin(horasSalario) + ' de ' + U.fmtMin(t.aCumprir) + (t.diasFerias ? ' · ' + t.diasFerias + 'd férias' : ''), baseMes * horasSalario / t.aCumprir);
    } else if (!(cfg.salarioProporcionalHoras && t.diasFerias)) {
      add(prov, 'Salário base', t.diasFerias ? (30 - Math.min(30, t.diasFerias)) + ' dias' : '30 dias', baseMes);
    }
    add(prov, 'Adicionais fixos', '', U.num(cfg.adicionaisFixos));
    const vHe = tv.he / 60 * vhV * (1 + U.num(cfg.heDiaUtilPct) / 100);
    const vHe100 = tv.he100 / 60 * vhV * (1 + U.num(cfg.heDescansoPct) / 100);
    const vNot = tv.noturno / 60 * vhV * U.num(cfg.noturnoPct) / 100;
    add(prov, 'Hora extra ' + cfg.heDiaUtilPct + '%' + refV, U.fmtMin(tv.he), vHe);
    add(prov, 'Hora extra ' + cfg.heDescansoPct + '%' + refV, U.fmtMin(tv.he100), vHe100);
    add(prov, 'Adicional noturno ' + cfg.noturnoPct + '%' + refV, U.fmtMin(tv.noturno), vNot);
    const variaveis = U.round2(vHe) + U.round2(vHe100) + U.round2(vNot);
    if (cfg.dsrSobreVariaveis && variaveis > 0 && t.diasUteis > 0) {
      add(prov, 'DSR sobre variáveis', t.diasDsr + '/' + t.diasUteis, variaveis / t.diasUteis * t.diasDsr);
    }
    (cfg.outrosProventos || []).forEach(o => add(prov, o.nome || 'Outro provento', '', U.num(o.valor), o.incideInss !== false));
    const pontuais = Payroll.lancamentosEm(cfg, comp);
    const refParc = l => (l.parcelas > 1 ? l.parcela + '/' + l.parcelas + ' · ' : '') + 'do mês';
    const addPontual = (arr, l, incide) => {
      const n = arr.length;
      add(arr, l.nome || (l.tipo === 'provento' ? 'Provento do mês' : 'Desconto do mês'), refParc(l), U.num(l.valor), incide);
      if (arr.length > n) Object.assign(arr[n], { pontual: true, lancId: l.id });
    };
    pontuais.filter(l => l.tipo === 'provento').forEach(l => addPontual(prov, l, l.incide !== false));

    // Com salário proporcional, falta e atraso já saíram nas horas.
    if (t.faltas && !proporcional) add(desc, 'Faltas', t.faltas + ' dia(s)', t.faltas * diaria);
    if (t.faltas && cfg.descontarFaltasDsr) add(desc, 'DSR perdido por falta', t.semanasComFalta + ' sem.', t.semanasComFalta * diaria);
    if (t.atraso && cfg.descontarAtrasos && !proporcional) add(desc, 'Atrasos / saídas antecipadas', U.fmtMin(t.atraso), t.atraso / 60 * vh);
    // desconto pontual que reduz a base (ex.: falta lançada pelo RH) entra antes do INSS
    pontuais.filter(l => l.tipo !== 'provento' && l.incide).forEach(l => addPontual(desc, l));

    const totalProv = prov.reduce((s, r) => s + r.valor, 0);
    const descontoPonto = desc.reduce((s, r) => s + r.valor, 0);
    const baseInss = Math.max(0, prov.filter(r => r.incideInss).reduce((s, r) => s + r.valor, 0) - descontoPonto);
    const inss = Payroll.inss(baseInss, cfg.inss);
    add(desc, 'INSS', '', inss);
    const ir = Payroll.irrf(baseInss, inss, U.num(cfg.dependentes), cfg.irrf);
    add(desc, 'IRRF', ir.reducao ? 'redução ' + U.brl(ir.reducao) : '', ir.valor);
    if (U.num(cfg.vtValorMensal) > 0) add(desc, 'Vale-transporte', cfg.vtPct + '%', Math.min(base * U.num(cfg.vtPct) / 100, U.num(cfg.vtValorMensal)));
    (cfg.outrosDescontos || []).forEach(o => add(desc, o.nome || 'Outro desconto', '', U.num(o.valor)));
    // consignado, coparticipação etc.: saem do líquido, sem mexer em INSS/IR
    pontuais.filter(l => l.tipo !== 'provento' && !l.incide).forEach(l => addPontual(desc, l));

    const totalDesc = desc.reduce((s, r) => s + r.valor, 0);
    const liquido = U.round2(totalProv - totalDesc);
    const fator = U.num(cfg.fatorCalibracao) || 1;
    const liquidoAjustado = U.round2(liquido * fator);
    const adiantamento = U.round2(base * U.num(cfg.adiantamentoPct) / 100);
    const saldoBanco = Payroll.saldoBanco(registros, cfg, per.periodo.fim);
    const proxComp = U.addMonths(comp, 1);

    return {
      comp,
      periodo: per.periodo,
      dias: per.dias,
      totais: t,
      totaisVariaveis: tv,
      salario: base,
      horasSalario,
      bancoHoras: cfg.bancoHoras ? {
        dias: t.bh,
        ajuste: Payroll.ajusteBanco(cfg, comp),
        ajustes: (cfg.bancoAjustes || []).filter(a => a && a.comp === comp),
        mes: t.bh + Payroll.ajusteBanco(cfg, comp),
        saldo: saldoBanco
      } : null,
      valorHora: U.round2(vh),
      proventos: prov,
      descontos: desc,
      totalProventos: U.round2(totalProv),
      totalDescontos: U.round2(totalDesc),
      baseInss: U.round2(baseInss),
      irrf: ir,
      liquido,
      fatorCalibracao: fator,
      liquidoAjustado,
      adiantamento,
      saldoAReceber: U.round2(liquidoAjustado - adiantamento),
      dataAdiantamento: adiantamento ? Payroll.diaUtilAnterior(U.dateInComp(comp, cfg.diaAdiantamento), cfg) : '',
      dataPagamento: cfg.regraPagamento === 'ultimoDiaUtil'
        ? Payroll.ultimoDiaUtil(comp, cfg)
        : cfg.regraPagamento === 'diaFixo'
          ? Payroll.diaUtilAnterior(U.dateInComp(proxComp, cfg.diaPagamento), cfg)
          : Payroll.nDiaUtil(proxComp, U.num(cfg.diaPagamento) || 5, cfg),
      diasFerias: t.diasFerias,
      parcial: t.diasPrevistos > 0 || (tv !== t && tv.diasPrevistos > 0)
    };
  },

  /**
   * Compara o calculado com o RH.  historico = [{Competencia, LiquidoCalculado, LiquidoRH}]
   * fatorSugerido = média de RH/calculado (aplicar em fatorCalibracao).
   */
  calibracao(historico) {
    const v = (historico || []).filter(h => U.num(h.LiquidoCalculado) > 0 && U.num(h.LiquidoRH) > 0);
    if (!v.length) return { meses: 0, erroMedioPct: null, erroAbsMedioPct: null, fatorSugerido: 1, linhas: [] };
    const linhas = v.map(h => {
      const c = U.num(h.LiquidoCalculado), r = U.num(h.LiquidoRH);
      return { comp: h.Competencia, calculado: c, rh: r, erroPct: U.round2((c - r) / r * 100) };
    });
    const media = linhas.reduce((s, l) => s + l.erroPct, 0) / linhas.length;
    const abs = linhas.reduce((s, l) => s + Math.abs(l.erroPct), 0) / linhas.length;
    const fator = v.reduce((s, h) => s + U.num(h.LiquidoRH) / U.num(h.LiquidoCalculado), 0) / v.length;
    return {
      meses: linhas.length,
      erroMedioPct: U.round2(media),
      erroAbsMedioPct: U.round2(abs),
      acertoPct: U.round2(100 - abs),
      fatorSugerido: Math.round(fator * 10000) / 10000,
      linhas
    };
  }
};
