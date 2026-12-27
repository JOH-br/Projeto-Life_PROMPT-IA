/**
 * Life no aparelho — thread principal: guarda o banco (SQLite no app; localStorage num navegador comum,
 * só para testes) e liga a tela ao núcleo que roda no Web Worker (nucleo.js).
 *
 * A tela não muda nada: ela chama LifeLocal.call(acao, payload), como no preview, e recebe uma promessa.
 */
(function () {
  var tauri = window.__TAURI__ && window.__TAURI__.core;

  // ── banco no aparelho ──
  function armazemSqlite() {
    var DB = 'sqlite:life.db';
    var inv = function (cmd, args) { return tauri.invoke(cmd, args); };
    var exec = function (q, v) { return inv('plugin:sql|execute', { db: DB, query: q, values: v || [] }); };
    var sel = function (q, v) { return inv('plugin:sql|select', { db: DB, query: q, values: v || [] }); };
    var fila = Promise.resolve();
    var marcas = function (n, k) { var a = []; for (var i = 0; i < n; i++) { var g = []; for (var j = 0; j < k; j++) g.push('$' + (i * k + j + 1)); a.push('(' + g.join(', ') + ')'); } return a.join(', '); };
    async function gravarLote(l) {
      var ult = new Map();
      l.ops.forEach(function (o) { ult.set(o.t + '|' + o.id, o); });
      var puts = [], dels = [];
      ult.forEach(function (o) { (o.op === 'put' ? puts : dels).push(o); });
      for (var i = 0; i < puts.length; i += 300) {
        var p = puts.slice(i, i + 300), v = [];
        p.forEach(function (o) { v.push(o.t, o.id, JSON.stringify(o.row)); });
        await exec('INSERT INTO linhas (t, id, j) VALUES ' + marcas(p.length, 3) + ' ON CONFLICT(t, id) DO UPDATE SET j = excluded.j', v);
      }
      for (var d = 0; d < dels.length; d += 500) {
        var q = dels.slice(d, d + 500);
        await exec('DELETE FROM linhas WHERE (t || char(31) || id) IN (' + q.map(function (_, k) { return '$' + (k + 1); }).join(', ') + ')', q.map(function (o) { return o.t + '\u001f' + o.id; }));
      }
      var pend = new Map();
      l.pend.forEach(function (x) { if (x.k === '*') { pend.clear(); pend.set('*', null); } else pend.set(x.k, x.p); });
      if (pend.has('*')) { await exec('DELETE FROM pendentes'); pend.delete('*'); }
      var poe = [], tira = [];
      pend.forEach(function (p, k) { (p ? poe : tira).push([k, p]); });
      for (var a = 0; a < poe.length; a += 400) {
        var pp = poe.slice(a, a + 400), vv = [];
        pp.forEach(function (x) { vv.push(x[0], JSON.stringify(x[1])); });
        await exec('INSERT INTO pendentes (k, j) VALUES ' + marcas(pp.length, 2) + ' ON CONFLICT(k) DO UPDATE SET j = excluded.j', vv);
      }
      for (var b = 0; b < tira.length; b += 500) {
        var tt = tira.slice(b, b + 500);
        await exec('DELETE FROM pendentes WHERE k IN (' + tt.map(function (_, k) { return '$' + (k + 1); }).join(', ') + ')', tt.map(function (x) { return x[0]; }));
      }
    }
    return {
      tipo: 'SQLite',
      abrir: async function () {
        await inv('plugin:sql|load', { db: DB });
        await exec('CREATE TABLE IF NOT EXISTS linhas (t TEXT NOT NULL, id TEXT NOT NULL, j TEXT NOT NULL, PRIMARY KEY (t, id))');
        await exec('CREATE TABLE IF NOT EXISTS pendentes (k TEXT PRIMARY KEY, j TEXT NOT NULL)');
        await exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
        var dados = {};
        (await sel('SELECT t, j FROM linhas')).forEach(function (r) { (dados[r.t] = dados[r.t] || []).push(JSON.parse(r.j)); });
        var pendentes = (await sel('SELECT j FROM pendentes')).map(function (r) { return JSON.parse(r.j); });
        var m = {};
        (await sel('SELECT k, v FROM meta')).forEach(function (r) { m[r.k] = JSON.parse(r.v); });
        return { dados: dados, pendentes: pendentes, meta: m.sync || {}, conf: m.conf || {}, boasVindas: m.boasVindas };
      },
      aplicar: function (l) { fila = fila.then(function () { return gravarLote(l); }).catch(function (e) { console.error('SQLite', e); }); return fila; },
      guardar: function (k, v) {
        fila = fila.then(function () { return exec('INSERT INTO meta (k, v) VALUES ($1, $2) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [k, JSON.stringify(v)]); })
          .catch(function (e) { console.error('SQLite', e); });
        return fila;
      }
    };
  }
  function armazemNavegador() {
    var K = 'life-app-teste';
    var st = { linhas: {}, pend: {}, meta: {} };
    try { st = JSON.parse(localStorage.getItem(K)) || st; } catch (e) { /* novo */ }
    var salvar = function () { try { localStorage.setItem(K, JSON.stringify(st)); } catch (e) { console.error(e); } };
    return {
      tipo: 'navegador (teste)',
      abrir: async function () {
        var dados = {};
        Object.keys(st.linhas).forEach(function (k) { var r = st.linhas[k]; var t = k.split('\u001f')[0]; (dados[t] = dados[t] || []).push(r); });
        return { dados: dados, pendentes: Object.keys(st.pend).map(function (k) { return st.pend[k]; }), meta: st.meta.sync || {}, conf: st.meta.conf || {}, boasVindas: st.meta.boasVindas };
      },
      aplicar: async function (l) {
        l.ops.forEach(function (o) { var k = o.t + '\u001f' + o.id; if (o.op === 'put') st.linhas[k] = o.row; else delete st.linhas[k]; });
        l.pend.forEach(function (x) { if (x.k === '*') st.pend = {}; else if (x.p) st.pend[x.k] = x.p; else delete st.pend[x.k]; });
        salvar();
      },
      guardar: async function (k, v) { st.meta[k] = v; salvar(); }
    };
  }

  var armazem = tauri ? armazemSqlite() : armazemNavegador();
  var worker = null, seq = 0, espera = {}, prontoOk;
  var pronto = new Promise(function (r) { prontoOk = r; });
  var aleatorio = function (n) { var s = ''; while (s.length < n) s += Math.random().toString(36).slice(2); return s.slice(0, n); };
  var plataforma = /android/i.test(navigator.userAgent) ? 'android' : /windows/i.test(navigator.userAgent) ? 'windows' : 'outro';

  window.LifeApp = {
    estado: null, armazem: armazem.tipo, plataforma: plataforma, boasVindas: null,
    avisar: function () { document.dispatchEvent(new CustomEvent('life-estado', { detail: window.LifeApp.estado })); },
    guardar: function (k, v) { return armazem.guardar(k, v); },
    acordar: function () { if (worker) worker.postMessage({ tipo: 'acordar' }); }
  };
  window.LifeLocal = {
    app: true,
    call: function (acao, payload) {
      return pronto.then(function () {
        return new Promise(function (res) { var id = ++seq; espera[id] = res; worker.postMessage({ tipo: 'call', id: id, acao: acao, payload: payload || {} }); });
      });
    }
  };

  async function iniciar() {
    var base;
    try { base = await armazem.abrir(); } catch (e) { console.error(e); base = { dados: {}, pendentes: [], meta: {}, conf: {} }; }
    var conf = base.conf || {};
    if (!conf.aparelho) {
      conf.aparelho = aleatorio(12);
      conf.prefixo = conf.aparelho.slice(0, 5) + '-';
      conf.nome = plataforma === 'android' ? 'Celular' : plataforma === 'windows' ? 'PC' : 'Aparelho';
      conf.tipo = plataforma;
      await armazem.guardar('conf', conf);
    }
    window.LifeApp.boasVindas = base.boasVindas || null;
    var src = document.getElementById('life-nucleo').textContent;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = function (e) {
      var m = e.data || {};
      if (m.tipo === 'resp') { var f = espera[m.id]; delete espera[m.id]; if (f) f(m.res); }
      else if (m.tipo === 'persistir') armazem.aplicar(m.lote);
      else if (m.tipo === 'meta') armazem.guardar(m.k, m.v);
      else if (m.tipo === 'pronto') { window.LifeApp.estado = m.estado; prontoOk(); window.LifeApp.avisar(); }
      else if (m.tipo === 'estado') { window.LifeApp.estado = m.estado; window.LifeApp.avisar(); }
      else if (m.tipo === 'mudou') {
        // chegou coisa do servidor: limpa o cache das telas e redesenha (se o usuário não estiver editando)
        if (typeof limparCache === 'function') limparCache();
        if (typeof render === 'function' && !(typeof ocupado === 'function' && ocupado())) render();
      }
    };
    worker.onerror = function (e) { console.error('núcleo', e.message || e); };
    worker.postMessage({ tipo: 'init', dados: base.dados, pendentes: base.pendentes, meta: base.meta, conf: conf });
  }
  window.addEventListener('online', function () { window.LifeApp.acordar(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') window.LifeApp.acordar(); });
  iniciar();
})();
