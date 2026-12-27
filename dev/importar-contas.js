/**
 * Lê "Controle de Contas.xlsx" (planilha pessoal) e gera dados/contas-reais.json no formato de backup do
 * Life, para importar em Módulos → Backup → Importar arquivo (modo MESCLAR: não apaga nada).
 *
 *  - CONTAS: contas fixas e parcelamentos viram FIN_Recorrencias (o app gera os próximos meses);
 *    o histórico até o mês atual vira FIN_Contas, e as marcadas "pago" ganham o pagamento.
 *  - SALARIO: valores recebidos → FIN_Receitas (recebidas).
 *  - GASTOS AO DIA → FIN_Gastos (categoria pelo texto).
 *  - DIVIDAS → FIN_Dividas (proposta parcelada lida do texto).
 *  - A aba Acoes fica de fora (posições vendidas).
 * IDs fixos (prefixo "pl-"): importar de novo atualiza em vez de duplicar.
 *
 * Uso: node dev/importar-contas.js [caminho.xlsx] [hoje aaaa-mm-dd]
 */
const fs = require('fs');
const path = require('path');
const { readXlsx, serialToIso } = require('./xlsx');
const { load } = require('./load');

const ARQ = process.argv[2] || path.join(__dirname, '..', 'Controle de Contas.xlsx');
const HOJE = process.argv[3] || new Date().toISOString().slice(0, 10);
const L = load({ today: HOJE });
const U = L.U;

function linhas(sh) {
  const col = s => s.split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
  const g = {};
  for (const [ref, v] of sh.cells) {
    const m = ref.match(/([A-Z]+)(\d+)/);
    (g[+m[2]] = g[+m[2]] || {})[String.fromCharCode(64 + col(m[1]))] = v;
  }
  return Object.keys(g).map(Number).sort((a, b) => a - b).slice(1).map(r => g[r]);   // sem o cabeçalho
}
const slug = s => U.fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const num = v => Math.round(Number(v) * 100) / 100;

// Contas que se repetem → recorrência (dia, valor atual, categoria). Parceladas: início e nº de parcelas.
// O mapa real (nomes das contas da planilha pessoal) fica em dados/contas-mapa.json, fora do repositório;
// sem ele vale este exemplo. Chave = nome da conta sem acento, em minúsculas.
const MAPA_LOCAL = path.join(__dirname, '..', 'dados', 'contas-mapa.json');
const RECORRENTES = fs.existsSync(MAPA_LOCAL) ? JSON.parse(fs.readFileSync(MAPA_LOCAL, 'utf8')) : {
  'aluguel': { cat: 'Contas da casa', tipo: 'fixa' },
  'agua': { cat: 'Contas da casa', tipo: 'fixa' },
  'luz': { cat: 'Contas da casa', tipo: 'fixa', obs: 'valor estimado: ajuste quando a conta chegar' },
  'internet': { cat: 'Contas da casa', tipo: 'fixa' },
  'curso de idiomas': { cat: 'Educação', tipo: 'parcelada' }
};
function categoria(nome) {
  const f = U.fold(nome);
  if (/pensao/.test(f)) return 'Pessoal';
  if (/^cc |cartao|terceiros/.test(f)) return 'Cartão de crédito';
  if (/emprestimo/.test(f)) return 'Empréstimo';
  if (/bach|faculdade|curso/.test(f)) return 'Educação';
  if (/luz|agua|internet/.test(f)) return 'Contas da casa';
  if (/buffet|festa/.test(f)) return 'Lazer';
  return 'Outros';
}

function converter(arq) {
  const wb = readXlsx(arq).sheets;
  const compHoje = U.comp(HOJE);
  const agora = HOJE + ' 00:00:00';
  const t = { FIN_Recorrencias: [], FIN_Contas: [], FIN_Pagamentos: [], FIN_Receitas: [], FIN_Gastos: [], FIN_Dividas: [] };

  // ── CONTAS ──
  const contas = linhas(wb.CONTAS).filter(r => r.A && r.D).map(r => ({
    nome: String(r.A).trim(), chave: U.fold(String(r.A).trim()), parcela: String(r.B || '').replace(/\s/g, ''),
    valor: num(r.C), venc: serialToIso(r.D), pago: /^pago/.test(U.fold(String(r.E || '').trim()))
  }));
  const recs = {};
  Object.keys(RECORRENTES).forEach(k => {
    const ocorr = contas.filter(c => c.chave === k).sort((a, b) => (a.venc < b.venc ? -1 : 1));
    if (!ocorr.length) return;
    const def = RECORRENTES[k];
    const ult = ocorr[ocorr.length - 1];
    const atual = ocorr.filter(c => U.comp(c.venc) <= compHoje).pop() || ult;
    const parc = def.tipo === 'parcelada' ? (ocorr[0].parcela.match(/\/(\d+)/) || [])[1] : null;
    const rec = {
      ID: 'pl-rec-' + slug(k), Descricao: ocorr[0].nome, Categoria: def.cat, Tipo: def.tipo,
      Valor: def.tipo === 'parcelada' ? ocorr[0].valor : (ocorr.filter(c => c.valor > 0).pop() || atual).valor,
      Dia: Number(atual.venc.slice(8, 10)),
      Inicio: U.comp(ocorr[0].venc), Parcelas: parc ? Number(parc) : 0, Fim: '', Ativa: true, CriadoEm: agora
    };
    recs[k] = rec;
    t.FIN_Recorrencias.push(rec);
  });
  // histórico até o mês atual (o que vem depois as recorrências geram)
  const vistos = {};
  contas.filter(c => U.comp(c.venc) <= compHoje && c.valor > 0).forEach(c => {
    const rec = recs[c.chave];
    let id = 'pl-c-' + slug(c.nome) + '-' + c.venc + (c.parcela && c.parcela !== '1' ? '-' + c.parcela.replace('/', 'de') : '');
    while (vistos[id]) id += 'b';
    vistos[id] = true;
    t.FIN_Contas.push({
      ID: id, Descricao: c.nome, Categoria: rec ? rec.Categoria : categoria(c.nome), Valor: c.valor, Vencimento: c.venc,
      Competencia: U.comp(c.venc), RecorrenciaID: rec ? rec.ID : '', Parcela: c.parcela && c.parcela !== '1' ? c.parcela : '',
      Obs: 'importado da planilha', CriadoEm: agora
    });
    if (c.pago) t.FIN_Pagamentos.push({ ID: 'pl-p-' + id.slice(5), ContaID: id, Data: c.venc, Valor: c.valor, Forma: '', Obs: 'pago (planilha)', CriadoEm: agora });
  });

  // ── SALARIO (recebido) ──
  linhas(wb.SALARIO).filter(r => r.A && r.D).forEach((r, i) => {
    const dia = serialToIso(r.A);
    const ref = r.C ? serialToIso(r.C) : dia;
    t.FIN_Receitas.push({
      ID: 'pl-r-' + dia + '-' + i, Descricao: 'Recebido · ref. ' + ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(ref.slice(5, 7)) - 1] + '/' + ref.slice(0, 4),
      Tipo: 'Salário', Previsto: num(r.D), Recebido: num(r.D), Data: dia, Competencia: U.comp(dia), Origem: 'planilha', RecebidoEm: dia, CriadoEm: agora
    });
  });

  // ── GASTOS AO DIA ──
  linhas(wb['GASTOS AO DIA']).filter(r => r.A && r.D).forEach((r, i) => {
    const desc = String(r.C || 'Gasto').trim();
    const bonito = desc.toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase());
    t.FIN_Gastos.push({ ID: 'pl-g-' + serialToIso(r.A) + '-' + i, Data: serialToIso(r.A), Descricao: bonito, Categoria: L.Vida.categoria(U.fold(desc)), Valor: num(r.D), Forma: '', CriadoEm: agora });
  });

  // ── DIVIDAS ──
  linhas(wb.DIVIDAS).filter(r => r.A).forEach(r => {
    const prop = L.Finance.lerProposta(r.F || '');
    t.FIN_Dividas.push({
      ID: 'pl-d-' + slug(r.A), Credor: String(r.A).trim(), Inicio: r.B ? serialToIso(r.B) : '',
      ValorOriginal: num(r.C || 0), ValorAtual: num(r.D || 0), VistaValor: num(r.E || 0),
      Entrada: prop.entrada, Parcelas: prop.parcelas, ValorParcela: prop.parcela,
      Status: 'aberta', Obs: r.F ? 'Proposta parcelada: ' + String(r.F).trim() : '', AtualizadoEm: HOJE, CriadoEm: agora
    });
  });

  return { formato: 'life-backup', versao: 1, modoSugerido: 'mesclar', geradoEm: new Date().toISOString(), origem: 'Controle de Contas.xlsx (importar no modo mesclar)', tabelas: t };
}

module.exports = { converter };

if (require.main === module) {
  const b = converter(ARQ);
  const out = path.join(__dirname, '..', 'dados', 'contas-reais.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(b, null, 1));
  const t = b.tabelas;
  console.log('dados/contas-reais.json gerado (importar no modo MESCLAR):');
  Object.keys(t).forEach(k => console.log('  ' + k.padEnd(18), t[k].length));
  console.log('  fixas/parcelas:', t.FIN_Recorrencias.map(r => r.Descricao + ' ' + r.Valor + (r.Parcelas ? ' (' + r.Parcelas + 'x desde ' + r.Inicio + ')' : '') + ' dia ' + r.Dia).join(' · '));
  console.log('  contas em aberto até hoje:', t.FIN_Contas.filter(c => !t.FIN_Pagamentos.some(p => p.ContaID === c.ID)).map(c => c.Descricao + ' ' + c.Vencimento + ' ' + c.Valor).join(' · '));
}
