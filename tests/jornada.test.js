/**
 * Mudança de jornada com data (redução de 30 min a partir de 07/12/2026) e
 * ajustes manuais do banco de horas que contam só no mês lançado.
 */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../dev/load');

const CFG = {
  salarioHistorico: [{ desde: '2025-01-01', valor: 1500 }, { desde: '2026-09-01', valor: 2000 }], admissao: '2025-01-01',
  jornadaSemanaMin: [0, 480, 480, 480, 480, 480, 0], intervaloAutoMin: 60, bancoHoras: true, bancoLimiteDiarioMin: 120, toleranciaMin: 10,
  salarioProporcionalHoras: true, variaveisMesSeguinte: true, horaNoturnaNaJornada: false, noturnoPct: 30,
  jornadaHistorico: [{ desde: '2026-12-07', semanaMin: [0, 450, 450, 450, 450, 450, 0] }]
};

test('jornada muda a partir da data: 8:00 até 06/12, 7:30 desde 07/12', () => {
  const L = load({ today: '2026-12-27' });
  const P = L.Payroll;
  assert.deepStrictEqual(Array.from(P.jornadaEm(CFG, '2026-12-04')), [0, 480, 480, 480, 480, 480, 0]);
  assert.strictEqual(P.jornadaEm(CFG, '2026-12-07')[1], 450);
  const fer = P.feriados(P.config(CFG), [2026]);
  // sexta 04/12: 21:00 → 06:00 com 1h de intervalo = 8:00 → sem saldo
  const antes = P.calcDia('2026-12-04', { Tipo: 'normal', Marcacoes: '21:00 06:00' }, P.config(CFG), fer);
  assert.strictEqual(antes.jornada, 480);
  assert.strictEqual(antes.bh, 0);
  // segunda 07/12: a nova saída 05:30 fecha a jornada; sair 06:00 vira +30 no banco
  const novo = P.calcDia('2026-12-07', { Tipo: 'normal', Marcacoes: '21:00 05:30' }, P.config(CFG), fer);
  assert.strictEqual(novo.jornada, 450);
  assert.strictEqual(novo.bh, 0);
  const velho = P.calcDia('2026-12-07', { Tipo: 'normal', Marcacoes: '21:00 06:00' }, P.config(CFG), fer);
  assert.strictEqual(velho.bh, 30);
});

test('horas a cumprir do mês somam as duas jornadas', () => {
  const L = load({ today: '2026-12-27' });
  const P = L.Payroll;
  const sem = P.calcPeriodo('2026-12', {}, Object.assign({}, CFG, { jornadaHistorico: [] })).totais.aCumprir;
  const com = P.calcPeriodo('2026-12', {}, CFG).totais.aCumprir;
  const p = P.calcPeriodo('2026-12', {}, CFG);
  const diasNovos = p.dias.filter(d => d.data >= '2026-12-07' && d.jornada).length;
  assert.strictEqual(sem - com, diasNovos * 30);
  // salário proporcional: cumprindo a jornada nova, recebe o salário cheio
  const f = P.calcFolha('2026-12', {}, CFG);
  assert.strictEqual(f.proventos[0].valor, 2000);
});

test('ajuste manual do banco conta só no mês lançado e no saldo daí em diante', () => {
  const L = load({ today: '2026-12-27' });
  L.Svc.salvarPayrollConfig(CFG);
  const r1 = L.Svc.salvarAjusteBanco({ comp: '2026-11', horas: '-1:30', obs: 'RH descontou' });
  assert.strictEqual(r1.folha.bancoHoras.ajuste, -90);
  assert.strictEqual(r1.folha.bancoHoras.ajustes.length, 1);
  L.Svc.salvarAjusteBanco({ comp: '2026-12', horas: '+0:45', obs: 'compensação' });
  const out = L.Svc.calcularSalario({ comp: '2026-10' }).folha.bancoHoras;
  const nov = L.Svc.calcularSalario({ comp: '2026-11' }).folha.bancoHoras;
  const dez = L.Svc.calcularSalario({ comp: '2026-12' }).folha.bancoHoras;
  assert.strictEqual(out.ajuste, 0);
  assert.strictEqual(nov.mes, nov.dias - 90);
  assert.strictEqual(dez.ajuste, 45);
  assert.strictEqual(nov.saldo - out.saldo, nov.dias - 90);
  assert.strictEqual(dez.saldo - nov.saldo, dez.dias + 45);
  // excluir tira do mês e do saldo
  L.Svc.excluirAjusteBanco({ id: dez.ajustes[0].id, comp: '2026-12' });
  assert.strictEqual(L.Svc.calcularSalario({ comp: '2026-12' }).folha.bancoHoras.ajuste, 0);
  assert.throws(() => L.Svc.salvarAjusteBanco({ comp: '2026-12', horas: 'abc' }), /h:mm/);
  // só número = minutos
  assert.strictEqual(L.Svc.salvarAjusteBanco({ comp: '2026-12', horas: '-20' }).folha.bancoHoras.ajuste, -20);
});

test('lançamento por texto: "banco -0:45 compensação" e desfazer', () => {
  const L = load({ today: '2026-12-27' });
  L.Svc.salvarPayrollConfig(CFG);
  const r = L.Svc.executarComando({ texto: 'banco -0:45 compensação do dia 05' });
  assert.ok(r.entendeu, JSON.stringify(r));
  let b = L.Svc.calcularSalario({ comp: '2026-12' }).folha.bancoHoras;
  assert.strictEqual(b.ajuste, -45);
  assert.match(b.ajustes[0].obs, /compensação/);
  L.Svc.desfazerComando({ desfazer: r.desfazer });
  b = L.Svc.calcularSalario({ comp: '2026-12' }).folha.bancoHoras;
  assert.strictEqual(b.ajuste, 0);
  const r2 = L.Svc.executarComando({ texto: 'banco de horas +1:10' });
  assert.ok(r2.entendeu);
  assert.strictEqual(L.Svc.calcularSalario({ comp: '2026-12' }).folha.bancoHoras.ajuste, 70);
});

test('desconto pontual com parcelas sai do líquido sem mexer em INSS/IR; provento pontual entra na base', () => {
  const L = load({ today: '2026-12-27' });
  L.Svc.salvarPayrollConfig(CFG);
  const base = L.Svc.calcularSalario({ comp: '2026-07' }).folha;
  const r = L.Svc.salvarLancamentoMes({ comp: '2026-07', tipo: 'desconto', nome: 'Desconto pontual', valor: 100, parcelas: 3 });
  const jul = r.folha;
  assert.strictEqual(L.U.round2(base.liquido - jul.liquido), 100);
  assert.strictEqual(jul.descontos.find(d => d.nome === 'INSS').valor, base.descontos.find(d => d.nome === 'INSS').valor);
  assert.strictEqual(jul.descontos.find(d => d.pontual).ref, '1/3 · do mês');
  assert.strictEqual(L.Svc.calcularSalario({ comp: '2026-09' }).folha.descontos.find(d => d.pontual).ref, '3/3 · do mês');
  assert.ok(!L.Svc.calcularSalario({ comp: '2026-10' }).folha.descontos.some(d => d.pontual));
  // provento com incidência aumenta o INSS
  const b = L.Svc.salvarLancamentoMes({ comp: '2026-10', tipo: 'provento', nome: 'Bônus', valor: 500 }).folha;
  const semB = L.Payroll.calcFolha('2026-10', L.Svc.registrosPonto(), Object.assign({}, L.Svc.payrollConfig(), { lancamentosMes: [] }));
  assert.ok(b.descontos.find(d => d.nome === 'INSS').valor > semB.descontos.find(d => d.nome === 'INSS').valor);
  // excluir tira todas as parcelas
  L.Svc.excluirLancamentoMes({ id: jul.descontos.find(d => d.pontual).lancId, comp: '2026-08' });
  assert.ok(!L.Svc.calcularSalario({ comp: '2026-08' }).folha.descontos.some(d => d.pontual));
});

test('comparação com o RH: calculado refeito na hora, por tipo (mensal, 13º, férias)', () => {
  const L = load({ today: '2026-12-27' });
  L.Svc.salvarPayrollConfig(CFG);
  L.Svc.salvarHolerite({ Competencia: '2026-07', LiquidoRH: 1700 });
  L.Svc.salvarHolerite({ Competencia: '2026-11', Tipo: '13-1', LiquidoRH: 1300 });
  L.Svc.salvarHolerite({ Competencia: '2026-07', Tipo: 'mensal', LiquidoRH: 1800 });   // mesmo mês e tipo: atualiza
  let s = L.Svc.calcularSalario({ comp: '2026-12' });
  assert.strictEqual(s.historico.length, 2);
  const jul = s.historico.find(h => h.Tipo === 'mensal');
  assert.strictEqual(jul.LiquidoRH, 1800);
  assert.strictEqual(jul.LiquidoCalculado, L.Svc.calcularSalario({ comp: '2026-07' }).folha.liquido);
  const d13 = s.historico.find(h => h.Tipo === '13-1');
  assert.ok(d13.LiquidoCalculado > 0);
  assert.strictEqual(s.calibracao.meses, 1);   // 13º fica fora da média mensal
  // um desconto pontual muda o calculado sem regravar o holerite
  L.Svc.salvarLancamentoMes({ comp: '2026-07', tipo: 'desconto', nome: 'Coparticipação', valor: 50 });
  s = L.Svc.calcularSalario({ comp: '2026-12' });
  assert.strictEqual(L.U.round2(jul.LiquidoCalculado - s.historico.find(h => h.Tipo === 'mensal').LiquidoCalculado), 50);
  // férias sem registro: avisa
  L.Svc.salvarHolerite({ Competencia: '2027-02', Tipo: 'ferias', LiquidoRH: 3000 });
  const f = L.Svc.calcularSalario({ comp: '2026-12' }).historico.find(h => h.Tipo === 'ferias');
  assert.strictEqual(f.LiquidoCalculado, 0);
  assert.match(f.aviso, /Registre/);
});

test('INSS pela tabela com parcela a deduzir (igual à planilha)', () => {
  const L = load();
  const t = L.PAYROLL_DEFAULTS.inss;
  assert.strictEqual(L.Payroll.inss(2700.10, t), 218.69);
  assert.strictEqual(L.Payroll.inss(1621, t), 121.58);
  assert.strictEqual(L.Payroll.inss(20000, t), L.Payroll.inss(8475.55, t));   // teto
  assert.strictEqual(L.Payroll.inss(0, t), 0);
});
