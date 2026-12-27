/**
 * 92_Setup.js — cria/atualiza a planilha DB_Life. Idempotente: pode rodar quantas vezes quiser.
 * Rodar pelo editor do Apps Script: selecione setupLife e clique em Executar.
 */
const SETUP = {
  PASTA: 'Life',
  PLANILHA: 'DB_Life',
  COR_CABECALHO: '#1f2937',
  COR_TEXTO: '#f9fafb'
};

/**
 * Manutenção só do dono, pelo editor. Com o web app público, qualquer função sem "_" no fim pode ser chamada
 * pela página: um visitante anônimo não tem e-mail (getActiveUser vazio), então é recusado aqui.
 */
function soDono_() {
  let quem = '';
  try { quem = Session.getActiveUser().getEmail(); } catch (e) { quem = ''; }
  if (!quem || quem !== Session.getEffectiveUser().getEmail()) throw new Error('Só o dono do app pode rodar isto, pelo editor do Apps Script.');
}

function setupLife() {
  soDono_();
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const id = props.getProperty('LIFE_SPREADSHEET_ID');
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  // A versão antiga (DB_Life_Master) usava a mesma propriedade: guarda o id dela e cria uma DB_Life nova,
  // sem tocar na antiga (abas com o mesmo nome e colunas diferentes se misturariam).
  if (ss && ss.getName() !== SETUP.PLANILHA) {
    props.setProperty('LIFE_SPREADSHEET_ID_LEGADO', ss.getId());
    console.log('Planilha antiga preservada: ' + ss.getName() + ' — ' + ss.getUrl());
    ss = null;
  }
  if (!ss) {
    const pasta = pastaLife_();
    ss = SpreadsheetApp.create(SETUP.PLANILHA);
    DriveApp.getFileById(ss.getId()).moveTo(pasta);
    props.setProperty('LIFE_SPREADSHEET_ID', ss.getId());
    console.log('Planilha criada: ' + ss.getUrl());
  }
  ss.setSpreadsheetTimeZone('America/Sao_Paulo');

  Object.keys(SCHEMA_COLS).forEach(t => configurarAba_(ss, t, SCHEMA_COLS[t]));

  const padrao = ss.getSheets().find(s => /^(Página1|Sheet1|Planilha1)$/.test(s.getName()));
  if (padrao && ss.getSheets().length > 1) ss.deleteSheet(padrao);

  console.log('Life pronto. Planilha: ' + ss.getUrl());
  return ss.getUrl();
}

function pastaLife_() {
  const it = DriveApp.getRootFolder().getFoldersByName(SETUP.PASTA);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(SETUP.PASTA);
}

function configurarAba_(ss, nome, cols) {
  let sh = ss.getSheetByName(nome);
  if (!sh) sh = ss.insertSheet(nome);

  // Mantém colunas existentes (mesmo se reordenadas) e acrescenta as novas no fim.
  const lastCol = Math.max(1, sh.getLastColumn());
  const atual = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String).filter(Boolean);
  const header = atual.slice();
  cols.forEach(c => { if (header.indexOf(c.name) < 0) header.push(c.name); });
  sh.getRange(1, 1, 1, header.length).setValues([header])
    .setBackground(SETUP.COR_CABECALHO).setFontColor(SETUP.COR_TEXTO).setFontWeight('bold');
  sh.setFrozenRows(1);

  // Texto puro em datas/horários/JSON: impede o Sheets de converter "2026-12-26" ou "08:00".
  const linhas = Math.max(sh.getMaxRows() - 1, 1);
  cols.forEach(c => {
    const col = header.indexOf(c.name) + 1;
    const r = sh.getRange(2, col, linhas, 1);
    if (c.type === 'n') r.setNumberFormat('#,##0.00');
    else if (c.type !== 'b') r.setNumberFormat('@');
  });
}

/** Apaga TODOS os dados (mantém as abas). Útil para recomeçar depois de testar. */
function resetarDadosLife() {
  soDono_();
  const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('LIFE_SPREADSHEET_ID'));
  Object.keys(SCHEMA_COLS).forEach(t => {
    const sh = ss.getSheetByName(t);
    if (sh && sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  });
}
