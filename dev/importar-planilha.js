/**
 * Converte a planilha antiga de folha ("Projeto - Folha de Pgmt.xlsx") num backup do Life.
 *
 *   node dev/importar-planilha.js ["Projeto - Folha de Pgmt.xlsx"] [dados/dados-reais.json]
 *
 * Lê:
 *  - Parametros: jornada, %s (HE, noturno), descontos fixos (VA/VR/VT/sindical), bonificação,
 *    tabelas INSS/IRRF, escala da semana, histórico de salário, feriados para o DSR;
 *  - Dias Trabalhados: entrada/saída, horas absolutas, abono, compensação e quitação de banco,
 *    feriados marcados.
 * As regras que a planilha aplica nas fórmulas (intervalo de 1h, banco até 2h/dia, tolerância
 * de 10 min, HE/noturno pagos no mês seguinte, salário proporcional às horas) viram configuração.
 *
 * O JSON gerado é importado no app em Módulos → Backup → Importar (ou sozinho pelo preview).
 */
const fs = require('fs');
const path = require('path');
const { readXlsx, serialToIso, fracToMin } = require('./xlsx');
const { load } = require('./load');

const ROOT = path.join(__dirname, '..');
const entrada = process.argv[2] || path.join(ROOT, 'Projeto - Folha de Pgmt.xlsx');
const saida = process.argv[3] || path.join(ROOT, 'dados', 'dados-reais.json');

function converter(arquivo) {
  const { U } = load({ today: '2026-01-01' });
  const wb = readXlsx(arquivo);
  const P = wb.sheets['Parametros'];
  const D = wb.sheets['Dias Trabalhados'];
  if (!P || !D) throw new Error('Abas "Parametros" e "Dias Trabalhados" não encontradas.');

  // Parâmetros por nome (coluna A → B)
  const par = {};
  for (let r = 2; r <= 60; r++) {
    const k = P.get('A' + r);
    if (k) par[String(k).trim()] = Number(P.get('B' + r));
  }
  const pct = k => Math.round((par[k] || 0) * 10000) / 100;
  const cargaDiaria = fracToMin(par['Carga Horaria Diaria'] || 0.3333);

  // Escala: D17:J17 = seg..dom, D18:J18 = 1/0
  const cols = ['D', 'E', 'F', 'G', 'H', 'I', 'J'];
  const escala = cols.map(c => Number(P.get(c + '18')) === 1);  // seg..dom
  const jornadaSemanaMin = [escala[6], escala[0], escala[1], escala[2], escala[3], escala[4], escala[5]]
    .map(on => (on ? cargaDiaria : 0));

  // Histórico de salário: I3:J15
  const salarioHistorico = [];
  for (let r = 3; r <= 30; r++) {
    const d = P.get('I' + r), v = P.get('J' + r);
    if (Number(d) > 0 && Number(v) > 0) salarioHistorico.push({ desde: serialToIso(d), valor: Number(v) });
  }
  salarioHistorico.sort((a, b) => (a.desde < b.desde ? -1 : 1));

  // INSS: D3:G6 (aliquota, min, max, dedução) ; IRRF: D10:G14
  const inssFaixas = [];
  for (let r = 3; r <= 6; r++) if (P.get('F' + r)) inssFaixas.push([Number(P.get('F' + r)), Math.round(Number(P.get('D' + r)) * 10000) / 100]);
  const irrfFaixas = [];
  for (let r = 10; r <= 14; r++) {
    if (P.get('F' + r) === undefined) continue;
    const max = Number(P.get('F' + r));
    irrfFaixas.push([max >= 99999 ? null : max, Math.round(Number(P.get('D' + r)) * 10000) / 100, Number(P.get('G' + r)) || 0]);
  }

  // Feriados: lista do DSR (D22:D40) + marcados na coluna C de Dias Trabalhados
  const feriados = {};
  for (let r = 22; r <= 40; r++) { const v = P.get('D' + r); if (v && !isNaN(Number(v))) feriados[serialToIso(v)] = true; }

  const ponto = [];
  const um = v => v === '1' || v === 'TRUE' || v === 'true';
  for (let r = 2; r <= 400; r++) {
    const a = D.get('A' + r);
    if (!a || isNaN(Number(a))) continue;
    const data = serialToIso(a);
    if (um(D.get('C' + r))) feriados[data] = true;
    const abono = um(D.get('D' + r)), comp = um(D.get('E' + r));
    const quit = D.get('F' + r), abs = D.get('G' + r), ent = D.get('H' + r), sai = D.get('I' + r);
    const marc = ent !== undefined && sai !== undefined ? U.fmtMin(fracToMin(ent) % 1440).padStart(5, '0') + ' ' + U.fmtMin(fracToMin(sai) % 1440).padStart(5, '0') : '';
    let tipo = 'normal', horas = '';
    if (quit !== undefined && Number(quit)) { tipo = 'quitacao'; horas = U.fmtMin(fracToMin(quit)).padStart(5, '0'); }
    else if (comp) tipo = 'compensado';
    else if (abono) tipo = 'abono';
    if (abs !== undefined && Number(abs) && tipo !== 'quitacao') horas = U.fmtMin(fracToMin(abs)).padStart(5, '0');
    if (tipo === 'normal' && !marc && !horas) continue;
    ponto.push({ ID: data, Data: data, Tipo: tipo, Marcacoes: marc, Horas: horas, Obs: 'planilha', AtualizadoEm: '' });
  }

  const anos = {};
  Object.keys(feriados).forEach(d => { anos[d.slice(0, 4)] = true; });
  const nacionais = {};
  Object.keys(anos).forEach(a => U.feriadosNacionais(Number(a)).forEach(d => { nacionais[d] = true; }));
  const feriadosExtras = Object.keys(feriados).filter(d => !nacionais[d]).sort();

  const outrosDescontos = [['Desc. V.A.', 'VA'], ['Desc. V.R.', 'VR'], ['Desc. V.T.', 'VT'], ['Contrib. Sindical', 'Contribuição sindical']]
    .filter(([k]) => par[k] > 0).map(([k, nome]) => ({ nome, valor: par[k] }));
  const outrosProventos = par['Bonificação'] > 0 ? [{ nome: 'Bonificação', valor: par['Bonificação'] }] : [];

  const payroll = {
    salarioBase: salarioHistorico.length ? salarioHistorico[salarioHistorico.length - 1].valor : 0,
    salarioHistorico,
    admissao: salarioHistorico.length ? salarioHistorico[0].desde : '',
    horasMensais: par['Jornada mensal'] || 220,
    jornadaSemanaMin,
    diasDescanso: [0],
    intervaloAutoMin: 60,
    bancoHoras: true,
    bancoLimiteDiarioMin: 120,
    toleranciaMin: 10,
    salarioProporcionalHoras: true,
    variaveisMesSeguinte: true,
    horaNoturnaNaJornada: false,
    horaNoturnaReduzida: true,
    noturnoInicio: '22:00',
    noturnoFim: '05:00',
    noturnoPct: pct('Adicional noturno'),
    heDiaUtilPct: pct('H.E. 50%'),
    heDescansoPct: pct('H.E. 100%'),
    dsrSobreVariaveis: true,
    descontarAtrasos: false,
    descontarFaltasDsr: false,
    adiantamentoPct: 40,
    diaAdiantamento: 15,            // vale no dia 15 (ou no dia útil anterior)
    regraPagamento: 'ultimoDiaUtil', // salário no último dia útil do mês
    outrosDescontos,
    outrosProventos,
    feriadosExtras,
    inss: { vigencia: '2026', faixas: inssFaixas },
    irrf: { vigencia: '2026', faixas: irrfFaixas }
  };

  return {
    formato: 'life-backup', versao: 1, geradoEm: new Date().toISOString().slice(0, 19).replace('T', ' '),
    origem: path.basename(arquivo),
    tabelas: {
      CFG: [{ ID: 'payroll', Chave: 'payroll', Valor: payroll, AtualizadoEm: '' }],
      PONTO_Dias: ponto
    }
  };
}

if (require.main === module) {
  const b = converter(entrada);
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  fs.writeFileSync(saida, JSON.stringify(b, null, 1));
  const p = b.tabelas.CFG[0].Valor;
  console.log('Gerado:', saida);
  console.log('  dias de ponto:', b.tabelas.PONTO_Dias.length, '·', b.tabelas.PONTO_Dias[0] && b.tabelas.PONTO_Dias[0].Data, 'a', b.tabelas.PONTO_Dias.slice(-1)[0] && b.tabelas.PONTO_Dias.slice(-1)[0].Data);
  console.log('  salários:', p.salarioHistorico.map(s => s.desde + ' ' + s.valor).join(' | '));
  console.log('  jornada (dom..sáb):', p.jornadaSemanaMin.join(' '), '· noturno', p.noturnoPct + '%', '· descontos', JSON.stringify(p.outrosDescontos));
  console.log('  feriados extras:', p.feriadosExtras.join(' '));
}

module.exports = { converter };
