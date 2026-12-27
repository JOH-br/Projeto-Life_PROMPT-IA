/**
 * Db em memória com a mesma interface do 91_DbSheets.js.
 * Usado pelos testes (Node) e pelo preview no navegador (persiste em localStorage).
 *
 * opts.today  → 'yyyy-mm-dd' fixo (testes) ; padrão = data do computador
 * opts.storage → objeto tipo localStorage para persistir (preview)
 */
function createMemoryDb(opts) {
  opts = opts || {};
  const KEY = opts.key || 'life-preview-db';
  let data = {};
  if (opts.storage) {
    try { data = JSON.parse(opts.storage.getItem(KEY) || '{}'); } catch (e) { data = {}; }
  }
  Object.keys(SCHEMA_COLS).forEach(t => { data[t] = data[t] || []; });
  let seq = 0;
  let clock = 0;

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
  function typed(t, obj) {
    const o = {};
    SCHEMA_COLS[t].forEach(c => { o[c.name] = coerce_(c.type, obj[c.name]); });
    return o;
  }

  return {
    today, now,
    all(t) { return data[t].map(r => Object.assign({}, r)); },
    insert(t, obj) {
      const o = typed(t, obj);
      if (!o.ID) o.ID = 'm' + (++seq) + Math.random().toString(36).slice(2, 7);
      if ('CriadoEm' in o && !o.CriadoEm) o.CriadoEm = now();
      data[t].push(o);
      save();
      return Object.assign({}, o);
    },
    insertMany(t, objs) { objs.forEach(o => this.insert(t, o)); return objs.length; },
    clear(t) { data[t] = []; save(); },
    update(t, id, patch) {
      const o = data[t].find(r => r.ID === id);
      if (!o) throw new Error('Registro não encontrado em ' + t + ': ' + id);
      const tipos = {};
      SCHEMA_COLS[t].forEach(c => { tipos[c.name] = c.type; });
      Object.keys(patch).forEach(k => { if (k !== 'ID' && tipos[k]) o[k] = coerce_(tipos[k], patch[k]); });
      save();
      return Object.assign({}, o);
    },
    remove(t, id) { return this.removeWhere(t, r => r.ID === id) > 0; },
    removeWhere(t, fn) {
      const antes = data[t].length;
      data[t] = data[t].filter(r => !fn(Object.assign({}, r)));
      save();
      return antes - data[t].length;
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
    flush() {},
    reset() { Object.keys(data).forEach(t => { data[t] = []; }); save(); },
    dump() { return JSON.parse(JSON.stringify(data)); }
  };
}
