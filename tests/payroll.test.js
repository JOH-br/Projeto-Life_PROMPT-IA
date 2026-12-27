const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const { U, Payroll } = load({ today: '2026-12-26' });
const cfg = Payroll.config({ salarioBase: 3000 });
const fer = Payroll.feriados(cfg, [2026]);
const dia = (data, marc, tipo) => Payroll.calcDia(data, { Marcacoes: marc, Tipo: tipo }, cfg, fer);
const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('feriados nacionais 2026 incluem Sexta-feira Santa e Consciência Negra', () => {
  const f = U.feriadosNacionais(2026);
  assert.ok(f.includes('2026-04-03'));   // Páscoa 05/04/2026
  assert.ok(f.includes('2026-11-20'));
  assert.equal(f.length, 10);
});

test('hora extra simples: 10h num dia de 8h = 2h a 50%', () => {
  const r = dia('2026-12-01', '08:00 12:00 13:00 19:00');
  assert.equal(r.he, 120);
  assert.equal(r.atraso, 0);
});

test('tolerância de 10 min: 5 min a menos não desconta, 15 min desconta tudo', () => {
  assert.equal(dia('2026-12-01', '08:05 12:00 13:00 17:00').atraso, 0);
  assert.equal(dia('2026-12-01', '08:15 12:00 13:00 17:00').atraso, 15);
  assert.equal(dia('2026-12-01', '08:00 12:00 13:00 17:11').he, 11); // passou de 10 → conta tudo
});

test('adicional noturno com hora reduzida (22h–23h = 68,57 min)', () => {
  const r = dia('2026-12-02', '14:00 18:00 19:00 23:00');
  near(r.noturno, 60 * 60 / 52.5);
  assert.equal(r.he, 0); // 8,57 min a mais fica na tolerância
});

test('virada de meia-noite: 22:00–02:00 e 03:00–07:00', () => {
  const r = dia('2026-12-03', '22:00 02:00 03:00 07:00');
  near(r.noturno, 360 * 60 / 52.5);           // 22–02 + 03–05 = 6h reais
  near(r.he, 480 + 360 * (60 / 52.5 - 1) - 480); // a redução da hora noturna vira extra
});

test('domingo trabalhado é 100%', () => {
  const r = dia('2026-12-06', '08:00 12:00');
  assert.equal(r.he100, 240);
  assert.equal(r.he, 0);
});

test('sábado sem jornada (5x2) trabalhado é HE 50%, não 100%', () => {
  const r = dia('2026-12-05', '08:00 12:00');
  assert.equal(r.he, 240);
  assert.equal(r.he100, 0);
  assert.equal(r.descanso, false);
});

test('dia útil sem batidas mas registrado = falta', () => {
  const r = dia('2026-12-01', '', 'normal');
  assert.equal(r.falta, true);
});

test('INSS progressivo 2026', () => {
  assert.equal(Payroll.inss(3000, cfg.inss), 248.60);
  assert.equal(Payroll.inss(10000, cfg.inss), 988.09); // teto
});

test('IRRF 2026 com a redução da Lei 15.270', () => {
  assert.equal(Payroll.irrf(3000, 248.60, 0, cfg.irrf).valor, 0);   // até 5 mil zera
  assert.equal(Payroll.irrf(5000, 501.51, 0, cfg.irrf).valor, 0);
  const seis = Payroll.irrf(6000, 641.51, 0, cfg.irrf);
  assert.equal(seis.reducao, 179.75);
  assert.equal(seis.valor, 385.10);
  assert.equal(Payroll.irrf(10000, 988.09, 0, cfg.irrf).valor, 1569.55); // sem redução
});

test('folha de dezembro/2026: DSR, HE e líquido', () => {
  const reg = {
    '2026-12-01': { Marcacoes: '08:00 12:00 13:00 19:00' },   // +2h
    '2026-12-06': { Marcacoes: '08:00 12:00' }                // domingo 4h a 100%
  };
  const f = Payroll.calcFolha('2026-12', reg, { salarioBase: 3000 });
  assert.equal(f.totais.diasDsr, 5);   // 4 domingos + Natal
  assert.equal(f.totais.diasUteis, 26);
  const vh = 3000 / 220;
  const he50 = 2 * vh * 1.5, he100 = 4 * vh * 2;
  const dsr = (he50 + he100) / 26 * 5;
  const bruto = 3000 + U.round2(he50) + U.round2(he100) + U.round2(dsr);
  near(f.totalProventos, bruto);
  near(f.baseInss, bruto);
  const inss = Payroll.inss(bruto, Payroll.config().inss);
  near(f.liquido, bruto - inss); // abaixo de 5 mil: IR zero
  assert.equal(f.adiantamento, 1200);
  assert.equal(f.dataAdiantamento, '2026-12-18'); // 20/12 é domingo → sexta 18
  assert.equal(f.dataPagamento, '2027-01-07');    // 5º dia útil (seg–sáb, 01/01 feriado)
  assert.equal(f.parcial, true);
});

test('período de ponto com fechamento no dia 20', () => {
  const p = Payroll.periodo('2026-12', Payroll.config({ diaFechamentoPonto: 20 }));
  assert.deepEqual({ ...p }, { inicio: '2026-11-21', fim: '2026-12-20' });
  const marco = Payroll.periodo('2027-03', Payroll.config({ diaFechamentoPonto: 30 }));
  assert.deepEqual({ ...marco }, { inicio: '2027-03-01', fim: '2027-03-30' }); // fev tem 28 → começa 01/03
});

test('falta tira o dia e o DSR da semana', () => {
  const f = Payroll.calcFolha('2026-12', { '2026-12-02': { Tipo: 'falta', Marcacoes: '' } }, { salarioBase: 3000 });
  const nomes = f.descontos.map(d => d.nome);
  assert.ok(nomes.includes('Faltas'));
  assert.ok(nomes.includes('DSR perdido por falta'));
  assert.equal(f.descontos.find(d => d.nome === 'Faltas').valor, 100);
});

test('calibração: fator sugerido = média RH/calculado', () => {
  const c = Payroll.calibracao([
    { Competencia: '2026-10', LiquidoCalculado: 3000, LiquidoRH: 3030 },
    { Competencia: '2026-11', LiquidoCalculado: 3100, LiquidoRH: 3069 }
  ]);
  assert.equal(c.meses, 2);
  near(c.erroAbsMedioPct, (0.99 + 1.01) / 2, 0.02);
  near(c.fatorSugerido, (1.01 + 0.99) / 2, 0.001);
});
