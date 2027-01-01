/**
 * Regras da planilha antiga de folha (banco de horas, intervalo automático, noturno 30%,
 * variáveis pagas no mês seguinte, salário proporcional às horas, histórico de salário).
 * Valores fictícios, conferidos à mão.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { load } = require('../dev/load');

const CFG = {
  salarioBase: 1500,
  salarioHistorico: [{ desde: '2025-01-01', valor: 1500 }, { desde: '2026-09-01', valor: 2000 }],
  admissao: '2025-01-01',
  jornadaSemanaMin: [0, 480, 480, 480, 480, 480, 0],
  intervaloAutoMin: 60,
  bancoHoras: true,
  bancoLimiteDiarioMin: 120,
  toleranciaMin: 10,
  salarioProporcionalHoras: true,
  variaveisMesSeguinte: true,
  horaNoturnaNaJornada: false,
  noturnoPct: 30,
  descontarAtrasos: false,
  descontarFaltasDsr: false,
  outrosDescontos: [{ nome: 'VA', valor: 10 }, { nome: 'VR', valor: 20 }, { nome: 'VT', valor: 30 }, { nome: 'Sindical', valor: 15 }]
};
// admissão no meio do mês (para testar o salário proporcional)
const CFG_ADMISSAO = Object.assign({}, CFG, {
  admissao: '2026-02-16',
  salarioHistorico: [{ desde: '2026-02-16', valor: 1500 }, { desde: '2026-09-01', valor: 2000 }]
});

function dia(L, data, reg) {
  const cfg = L.Payroll.config(CFG);
  const fer = L.Payroll.feriados(cfg, [2026]);
  return { ...L.Payroll.calcDia(data, reg, cfg, fer) };
}

test('noite com 2 batidas: tira 1h de intervalo, 12 min vão para o banco', () => {
  const L = load();
  const d = dia(L, '2026-03-02', { Tipo: 'normal', Marcacoes: '22:00 07:12' });
  assert.strictEqual(d.trabalhado, 492);           // 9:12 − 1:00
  assert.strictEqual(d.bh, 12);
  assert.strictEqual(d.he, 0);
  assert.strictEqual(d.normal, 480);
  assert.ok(Math.abs(d.noturno - 360 * 8 / 7) < 1e-9); // 22h–5h = 7h − 1h de intervalo, hora reduzida
});

test('saldo acima de 2h: 2h no banco, o resto é HE 50%', () => {
  const L = load();
  const d = dia(L, '2026-05-04', { Tipo: 'normal', Marcacoes: '21:10 08:30' });
  assert.strictEqual(d.trabalhado, 620);           // 11:20 − 1:00
  assert.strictEqual(d.bh, 120);
  assert.strictEqual(d.he, 20);
});

test('tolerância de 10 min: nada vai para o banco', () => {
  const L = load();
  const d = dia(L, '2026-02-11', { Tipo: 'normal', Marcacoes: '22:00 07:04' });
  assert.strictEqual(d.bh, 0);
  assert.strictEqual(d.he, 0);
  assert.strictEqual(d.normal, 484);
});

test('domingo com horas informadas à mão = tudo HE 100%', () => {
  const L = load();
  const d = dia(L, '2026-02-15', { Tipo: 'normal', Marcacoes: '13:00 21:25', Horas: '08:25' });
  assert.strictEqual(d.he100, 505);
  assert.strictEqual(d.noturno, 0);
  assert.strictEqual(d.bh, 0);
});

test('abono paga a jornada; batidas só contam no noturno', () => {
  const L = load();
  const d = dia(L, '2026-06-24', { Tipo: 'abono', Marcacoes: '23:36 06:36' });
  assert.strictEqual(d.trabalhado, 480);
  assert.strictEqual(d.normal, 480);
  assert.ok(Math.abs(d.noturno - (324 - 60) * 8 / 7) < 1e-9);
});

test('compensação tira a jornada do banco; quitação paga o banco como HE', () => {
  const L = load();
  const c = dia(L, '2026-05-15', { Tipo: 'compensado', Marcacoes: '' });
  assert.strictEqual(c.bh, -480);
  assert.strictEqual(c.normal, 480);
  const q = dia(L, '2026-02-28', { Tipo: 'quitacao', Horas: '03:16' });
  assert.strictEqual(q.he, 196);
  assert.strictEqual(q.bh, -196);
});

test('salário vigente pelo histórico', () => {
  const L = load();
  const cfg = L.Payroll.config(CFG);
  assert.strictEqual(L.Payroll.salarioEm(cfg, '2024-12-31'), 0);   // antes da admissão
  assert.strictEqual(L.Payroll.salarioEm(cfg, '2026-08-31'), 1500);
  assert.strictEqual(L.Payroll.salarioEm(cfg, '2026-09-01'), 2000);
});

function fevereiro() {
  const reg = {};
  for (let d = 16; d <= 28; d++) {
    const iso = '2026-02-' + String(d).padStart(2, '0');
    const wd = new Date(iso + 'T12:00:00').getDay();
    if (wd >= 1 && wd <= 5) reg[iso] = { Data: iso, Tipo: 'normal', Marcacoes: '22:00 07:00' };
  }
  return reg;
}

test('admissão no dia 16: salário proporcional às horas (10 de 20 dias)', () => {
  const L = load();
  const f = L.Payroll.calcFolha('2026-02', fevereiro(), CFG_ADMISSAO);
  const sal = f.proventos.find(p => p.nome === 'Salário');
  assert.strictEqual(sal.valor, 750);               // 1500 × 10/20
  assert.strictEqual(f.proventos.length, 1);        // variáveis de janeiro = nada
  assert.strictEqual(f.totais.diasPrevistos, 0);
});

test('março paga o noturno de fevereiro + DSR pelos dias de março', () => {
  const L = load();
  const f = L.Payroll.calcFolha('2026-03', fevereiro(), CFG_ADMISSAO);
  const v = n => (f.proventos.find(p => p.nome.startsWith(n)) || {}).valor;
  assert.strictEqual(v('Salário'), 1500);           // março ainda sem batidas = previsto cheio
  assert.strictEqual(v('Adicional noturno'), 140.26); // 10 × 6h × 8/7 = 68,57h × 1500/220 × 30%
  assert.strictEqual(v('DSR'), 26.97);              // 140,26 ÷ 26 dias úteis × 5 domingos
  assert.strictEqual(f.totalProventos, 1667.23);
  const desc = f.descontos.reduce((s, d) => s + d.valor, 0);
  assert.strictEqual(L.U.round2(desc), L.U.round2(f.descontos.find(d => d.nome === 'INSS').valor + 75));
});

test('backup: importa ponto e configuração, exporta igual', () => {
  const L = load({ today: '2026-12-26' });
  const r = L.Api.call('backup.importar', { backup: { formato: 'life-backup', versao: 1, tabelas: {
    CFG: [{ Chave: 'payroll', Valor: CFG }],
    PONTO_Dias: [{ ID: '2026-02-15', Data: '2026-02-15', Tipo: 'normal', Marcacoes: '13:00 21:25', Horas: '08:25' }]
  } } });
  assert.ok(r.ok, r.erro);
  const b = L.Api.call('backup.exportar').data;
  assert.strictEqual(b.tabelas.PONTO_Dias.length, 1);
  assert.strictEqual(b.tabelas.PONTO_Dias[0].Horas, '08:25');
  assert.strictEqual(L.Svc.payrollConfig().noturnoPct, 30);
  // reimportar no modo mesclar não duplica
  L.Api.call('backup.importar', { backup: b });
  assert.strictEqual(L.Db.all('PONTO_Dias').length, 1);
});

test('colar linhas: h= horas à mão e quitação', () => {
  const L = load({ today: '2026-12-26' });
  const r = L.Api.call('ponto.importar', { texto: '15/02/2026 13:00 21:25 h=8:25\n2026-02-28 quitação 3:16\n2026-03-06 abono' }).data;
  assert.strictEqual(r.importados, 3);
  const p = L.Svc.registrosPonto();
  assert.strictEqual(p['2026-02-15'].Horas, '08:25');
  assert.strictEqual(p['2026-02-15'].Marcacoes, '13:00 21:25');
  assert.strictEqual(p['2026-02-28'].Tipo, 'quitacao');
  assert.strictEqual(p['2026-02-28'].Horas, '03:16');
  assert.strictEqual(p['2026-03-06'].Tipo, 'abono');
});
