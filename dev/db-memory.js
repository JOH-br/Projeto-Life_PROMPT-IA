/**
 * Db em memória com a mesma interface do 91_DbSheets.js.
 * Usado pelos testes (Node), pelo preview no navegador (localStorage) e pelo app no PC/celular (SQLite por fora).
 *
 * opts.today    → 'yyyy-mm-dd' fixo (testes) ; padrão = data do computador
 * opts.storage  → objeto tipo localStorage para persistir (preview)
 * opts.dados    → { tabela: [linhas] } para começar (app: o que veio do SQLite)
 * opts.papel    → 'servidor' (carimba SyncSeq e guarda lápides, como a planilha) | 'cliente' (padrão)
 * opts.origem   → quem edita (vai no carimbo SyncEm): o id do aparelho
 * opts.aoMudar  → (op, tabela, linhas|ids, sync) a cada gravação: o app persiste no SQLite e marca o que enviar
 * opts.prefixo  → começo dos IDs novos (aparelhos diferentes não geram o mesmo ID)
 */
function createMemoryDb(opts) {
  opts = opts || {};
  const KEY = opts.key || 'life-preview-db';
  const servidor = opts.papel === 'servidor';
  const origem = opts.origem || (servidor ? 'srv' : 'mem');
  let data = opts.dados ? JSON.parse(JSON.stringify(opts.dados)) : {};
  if (!opts.dados && opts.storage) {
    try { data = JSON.parse(opts.storage.getItem(KEY) || '{}'); } catch (e) { data = {}; }
  }
  Object.keys(SCHEMA_COLS).forEach(t => { data[t] = data[t] || []; });
  let seq = 0;
  let clock = 0;
  let modoSync = false;
  let epoca = opts.epoca || 'e0';
  const alteradas = {};                    // servidor: tabela → último SyncSeq
  let ultimoSeq = 0;

  function save() { if (opts.storage) opts.storage.setItem(KEY, JSON.stringify(data)); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function today() { return opts.today || U.iso(new Date()); }
  function now() {
    // relógio estritamente crescente (os testes fazem várias operações no mesmo segundo)
    const d = new Date();
    const base = today() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    clock++;
    return base + '.' + String(clock).padStart(4, '0');
  }
  function proximoSeq() { ultimoSeq = Math.max(ultimoSeq + 1, opts.relogio ? opts.relogio() : Date.now()); return ultimoSeq; }
  function typed(t, obj) {
    const o = {};
    SCHEMA_COLS[t].forEach(c => { o[c.name] = coerce_(c.type, obj[c.name]); });
    return o;
  }
  function carimbar(t, o) {
    if (!modoSync || !o.SyncEm) o.SyncEm = U.carimbo(origem);
    if (servidor) { o.SyncSeq = proximoSeq(); alteradas[t] = o.SyncSeq; }
  }
  let sujo = false;
  function avisar(op, t, x, em) { sujo = true; if (opts.aoMudar) opts.aoMudar(op, t, x, modoSync, em); }
  function lapides(t, linhas, em) {
    if (!servidor || t === 'SYNC_Excluidos' || !linhas.length) return;
    linhas.forEach(r => {
      const id = t + '|' + r.ID;
      data.SYNC_Excluidos = data.SYNC_Excluidos.filter(x => x.ID !== id);
      const o = typed('SYNC_Excluidos', { ID: id, Tabela: t, Linha: r.ID, SyncEm: em || U.carimbo(origem) });
      o.SyncSeq = proximoSeq();
      alteradas.SYNC_Excluidos = o.SyncSeq;
      data.SYNC_Excluidos.push(o);
    });
  }

  const db = {
    today, now,
    all(t) { return data[t].map(r => Object.assign({}, r)); },
    insert(t, obj) {
      const o = typed(t, obj);
      if (!o.ID) o.ID = (opts.prefixo || 'm') + (++seq).toString(36) + Math.random().toString(36).slice(2, 7);
      if ('CriadoEm' in o && !o.CriadoEm) o.CriadoEm = now();
      carimbar(t, o);
      data[t].push(o);
      save();
      avisar('put', t, [Object.assign({}, o)]);
      return Object.assign({}, o);
    },
    insertMany(t, objs) { objs.forEach(o => this.insert(t, o)); return objs.length; },
    clear(t) {
      const ids = data[t].map(r => r.ID);
      data[t] = [];
      if (servidor) { epoca = 'e' + proximoSeq(); alteradas[t] = ultimoSeq; }
      save();
      avisar('del', t, ids, U.carimbo(origem));
    },
    update(t, id, patch) {
      const o = data[t].find(r => r.ID === id);
      if (!o) throw new Error('Registro não encontrado em ' + t + ': ' + id);
      const tipos = {};
      SCHEMA_COLS[t].forEach(c => { tipos[c.name] = c.type; });
      Object.keys(patch).forEach(k => { if (k !== 'ID' && tipos[k]) o[k] = coerce_(tipos[k], patch[k]); });
      carimbar(t, o);
      save();
      avisar('put', t, [Object.assign({}, o)]);
      return Object.assign({}, o);
    },
    remove(t, id) { return this.removeWhere(t, r => r.ID === id) > 0; },
    removeWhere(t, fn, em) {
      const fora = data[t].filter(r => fn(Object.assign({}, r)));
      if (!fora.length) return 0;
      const ids = {};
      fora.forEach(r => { ids[r.ID] = 1; });
      data[t] = data[t].filter(r => !ids[r.ID]);
      const emDel = em || U.carimbo(origem);
      lapides(t, fora, emDel);
      save();
      avisar('del', t, Object.keys(ids), emDel);
      return fora.length;
    },
    cfg(chave, padrao) {
      const r = data.CFG.find(x => x.Chave === chave);
      return r && r.Valor !== null && r.Valor !== '' ? r.Valor : padrao;
    },
    setCfg(chave, valor) {
      const r = data.CFG.find(x => x.Chave === chave);
      if (r) return this.update('CFG', r.ID, { Valor: valor, AtualizadoEm: now() });
      return this.insert('CFG', { ID: chave, Chave: chave, Valor: valor, AtualizadoEm: now() });
    },

    // ── sincronização (27_Sync.js) ──
    /** Grava a linha como veio (mantém o SyncEm de quem editou). */
    gravarSync(t, row) {
      modoSync = true;
      try {
        const ex = data[t].find(r => r.ID === row.ID);
        if (!ex) return this.insert(t, row);
        const o = typed(t, row);
        Object.keys(o).forEach(k => { ex[k] = o[k]; });
        carimbar(t, ex);
        save();
        avisar('put', t, [Object.assign({}, ex)]);
        return Object.assign({}, ex);
      } finally { modoSync = false; }
    },
    excluirSync(t, id, em) {
      modoSync = true;
      try { return this.removeWhere(t, r => r.ID === id, em); } finally { modoSync = false; }
    },
    tabelasDesde(s) { return Object.keys(alteradas).filter(t => alteradas[t] >= s); },
    epoca() { return epoca; },

    sujo() { return sujo; },
    flush() { sujo = false; },
    reset() { Object.keys(data).forEach(t => { data[t] = []; }); save(); },
    dump() { return JSON.parse(JSON.stringify(data)); }
  };
  return db;
}
