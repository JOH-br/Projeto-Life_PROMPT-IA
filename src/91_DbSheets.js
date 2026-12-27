/**
 * 91_DbSheets.js — implementação de Db sobre Google Sheets (só roda no servidor).
 *
 * - Cada tabela é lida inteira uma vez por requisição (getValues em lote) e fica em cache.
 * - Colunas são achadas pelo nome do cabeçalho: dá para reordenar colunas na planilha.
 * - Gravações vão direto para a linha certa; o lock fica em api() (90_WebApp.js).
 * - Sincronização (27_Sync.js): toda gravação carimba SyncEm (quem/quando editou) e SyncSeq (quando o
 *   servidor gravou); exclusões deixam lápide em SYNC_Excluidos; cada tabela alterada guarda o horário
 *   nas propriedades do script (SYNC_T_<tabela>) para o aparelho só ler o que mudou.
 */
const Db = (function () {
  const cache = {};
  let sujo = false;   // houve gravação nesta execução (90_WebApp usa para invalidar o cache das telas)
  let modoSync = false;
  const tocadas = {};
  let ultimoSeq = 0;
  function seq_() { ultimoSeq = Math.max(ultimoSeq + 1, Date.now()); return ultimoSeq; }
  function carimbar_(t, o) {
    if (!modoSync || !o.SyncEm) o.SyncEm = U.carimbo('srv');
    o.SyncSeq = seq_();
    tocadas[t] = true;
  }

  function ss_() {
    const id = PropertiesService.getScriptProperties().getProperty('LIFE_SPREADSHEET_ID');
    if (!id) throw new Error('Planilha não configurada: rode setupLife() no editor do Apps Script.');
    const s = SpreadsheetApp.openById(id);
    if (s.getName() !== 'DB_Life') throw new Error('A planilha configurada é a da versão antiga: rode setupLife() no editor do Apps Script.');
    return s;
  }

  let ssCache = null;
  function ss() { return ssCache || (ssCache = ss_()); }

  function load(t) {
    if (cache[t]) return cache[t];
    const cols = SCHEMA_COLS[t];
    if (!cols) throw new Error('Tabela desconhecida: ' + t);
    let sh = ss().getSheetByName(t);
    if (!sh) {
      // tabela nova no schema: cria a aba com o cabeçalho (setupLife() formata depois, se quiser)
      sh = ss().insertSheet(t);
      sh.getRange(1, 1, 1, cols.length).setValues([cols.map(c => c.name)]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sujo = true;
    }
    const values = sh.getDataRange().getValues();
    let header = (values[0] || []).map(String);
    // Coluna nova no schema e ainda não na planilha: cria no fim (sem precisar rodar setupLife de novo).
    const faltam = cols.map(c => c.name).filter(n => header.indexOf(n) < 0);
    if (faltam.length) {
      sh.getRange(1, header.length + 1, 1, faltam.length).setValues([faltam]).setFontWeight('bold');
      header = header.concat(faltam);
      sujo = true;
    }
    const types = {};
    cols.forEach(c => { types[c.name] = c.type; });
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const r = values[i];
      if (r.every(v => v === '' || v === null)) continue;
      const o = {};
      header.forEach((h, j) => { if (types[h]) o[h] = coerce_(types[h], r[j]); });
      o.__row = i + 1;
      rows.push(o);
    }
    cache[t] = { sh, header, types, rows };
    return cache[t];
  }

  function toCells(tb, obj) {
    return tb.header.map(h => {
      if (!tb.types[h]) return '';
      const v = obj[h];
      if (v === undefined || v === null) return '';
      if (tb.types[h] === 'j') return JSON.stringify(v);
      if (tb.types[h] === 'b') return !!v;
      if (tb.types[h] === 'n') return U.num(v);
      return String(v);
    });
  }

  function clean(o) {
    const c = Object.assign({}, o);
    delete c.__row;
    return c;
  }

  function now() {
    return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  }

  return {
    today() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); },
    now,

    all(t) { return load(t).rows.map(clean); },

    insert(t, obj) {
      sujo = true;
      const tb = load(t);
      const o = Object.assign({}, obj);
      if (!o.ID) o.ID = Utilities.getUuid().slice(0, 13);
      if (tb.types.CriadoEm && !o.CriadoEm) o.CriadoEm = now();
      carimbar_(t, o);
      const row = tb.sh.getLastRow() + 1;
      const fmt = tb.header.map(h => (tb.types[h] === 'n' ? '#,##0.00' : tb.types[h] === 'b' ? 'General' : '@'));
      tb.sh.getRange(row, 1, 1, tb.header.length).setNumberFormats([fmt]).setValues([toCells(tb, o)]);
      o.__row = row;
      tb.rows.push(o);
      return clean(o);
    },

    /** Insere várias linhas com uma gravação só (importação/restauração). */
    insertMany(t, objs) {
      sujo = true;
      const tb = load(t);
      if (!objs.length) return 0;
      const os = objs.map(obj => {
        const o = Object.assign({}, obj);
        if (!o.ID) o.ID = Utilities.getUuid().slice(0, 13);
        if (tb.types.CriadoEm && !o.CriadoEm) o.CriadoEm = now();
        carimbar_(t, o);
        return o;
      });
      const row = tb.sh.getLastRow() + 1;
      const fmt = tb.header.map(h => (tb.types[h] === 'n' ? '#,##0.00' : tb.types[h] === 'b' ? 'General' : '@'));
      tb.sh.getRange(row, 1, os.length, tb.header.length)
        .setNumberFormats(os.map(() => fmt))
        .setValues(os.map(o => toCells(tb, o)));
      delete cache[t];
      return os.length;
    },

    /** Apaga todas as linhas de dados da tabela (mantém o cabeçalho). */
    clear(t) {
      sujo = true;
      const tb = load(t);
      const last = tb.sh.getLastRow();
      if (last > 1) tb.sh.deleteRows(2, last - 1);
      delete cache[t];
      // restauração: os aparelhos baixam tudo de novo
      PropertiesService.getScriptProperties().setProperty('SYNC_EPOCA', 'e' + seq_());
      tocadas[t] = true;
    },

    update(t, id, patch) {
      sujo = true;
      const tb = load(t);
      const o = tb.rows.find(r => r.ID === id);
      if (!o) throw new Error('Registro não encontrado em ' + t + ': ' + id);
      Object.keys(patch).forEach(k => { if (k !== 'ID' && k !== '__row' && tb.types[k]) o[k] = coerce_(tb.types[k], patch[k]); });
      carimbar_(t, o);
      tb.sh.getRange(o.__row, 1, 1, tb.header.length).setValues([toCells(tb, o)]);
      return clean(o);
    },

    remove(t, id) {
      return this.removeWhere(t, r => r.ID === id) > 0;
    },

    removeWhere(t, fn, em) {
      const tb = load(t);
      const fora = tb.rows.filter(r => fn(clean(r)));
      const alvo = fora.map(r => r.__row).sort((a, b) => b - a);
      alvo.forEach(row => tb.sh.deleteRow(row));
      if (alvo.length) { sujo = true; delete cache[t]; tocadas[t] = true; } // linhas mudaram de posição: relê na próxima
      if (fora.length && t !== 'SYNC_Excluidos') {
        const ids = {};
        fora.forEach(r => { ids[t + '|' + r.ID] = 1; });
        this.removeWhere('SYNC_Excluidos', x => ids[x.ID]);
        const antes = modoSync;
        modoSync = true;
        try { this.insertMany('SYNC_Excluidos', fora.map(r => ({ ID: t + '|' + r.ID, Tabela: t, Linha: r.ID, SyncEm: em || U.carimbo('srv') }))); }
        finally { modoSync = antes; }
      }
      return alvo.length;
    },

    // ── sincronização (27_Sync.js) ──
    gravarSync(t, row, existe) {
      modoSync = true;
      try {
        const tb = load(t);
        if (existe !== false && tb.rows.some(r => r.ID === row.ID)) return this.update(t, row.ID, row);
        return this.insert(t, row);
      } finally { modoSync = false; }
    },
    excluirSync(t, id, em) {
      modoSync = true;
      try { return this.removeWhere(t, r => r.ID === id, em); } finally { modoSync = false; }
    },
    tabelasDesde(desde) {
      const props = PropertiesService.getScriptProperties().getProperties();
      return Object.keys(props).filter(k => k.indexOf('SYNC_T_') === 0 && Number(props[k]) >= desde).map(k => k.slice(7));
    },
    epoca() { return PropertiesService.getScriptProperties().getProperty('SYNC_EPOCA') || 'e0'; },

    cfg(chave, padrao) {
      const r = load('CFG').rows.find(x => x.Chave === chave);
      return r && r.Valor !== null && r.Valor !== '' ? r.Valor : padrao;
    },

    setCfg(chave, valor) {
      const tb = load('CFG');
      const r = tb.rows.find(x => x.Chave === chave);
      if (r) return this.update('CFG', r.ID, { Valor: valor, AtualizadoEm: now() });
      return this.insert('CFG', { ID: chave, Chave: chave, Valor: valor, AtualizadoEm: now() });
    },

    sujo() { return sujo; },
    flush() {
      if (sujo) SpreadsheetApp.flush();
      // horário de fim (≥ todo SyncSeq desta execução) das tabelas alteradas: o aparelho só lê essas
      const ts = Object.keys(tocadas);
      if (ts.length) {
        const agora = String(Date.now()), o = {};
        ts.forEach(t => { o['SYNC_T_' + t] = agora; delete tocadas[t]; });
        PropertiesService.getScriptProperties().setProperties(o);
      }
    }
  };
})();
