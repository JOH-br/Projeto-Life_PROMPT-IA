/**
 * Http e Kv fora do Apps Script.
 *  - createFixtureHttp(mapa): responde pelo mapa { url: {code, text} } (gravado pelo build do preview);
 *    URL com outra data na query cai na mesma URL sem a query (as séries do BCB mudam a data todo dia).
 *    Também aceita uma função url → {code, text}.
 *  - createMemoryKv(): cache em memória com validade.
 */
function createFixtureHttp(mapa) {
  const semQuery = {};
  if (typeof mapa !== 'function') Object.keys(mapa).forEach(u => { semQuery[u.split('?')[0] + '|' + (u.match(/sgs\.\d+/) || [''])[0]] = mapa[u]; });
  return {
    getAll(urls) {
      return urls.map(u => {
        if (typeof mapa === 'function') return mapa(u) || { code: 0, text: '' };
        if (mapa[u]) return mapa[u];
        const alt = semQuery[u.split('?')[0] + '|' + (u.match(/sgs\.\d+/) || [''])[0]];
        if (alt && /bcb\.gov\.br/.test(u)) return alt;
        // Yahoo: um período maior já gravado contém o menor (range=1y cabe no range=5y); gravações antigas sem desdobramentos
        if (/finance\/chart\//.test(u) && /range=/.test(u)) {
          for (const ev of [u, u.replace('events=div%7Csplit', 'events=div')]) {
            for (const r of ['5y', '2y', '1y', '10y', 'max']) { const v = mapa[ev.replace(/range=[^&]+/, 'range=' + r)]; if (v) return v; }
          }
        }
        return { code: 0, text: 'sem internet no preview: ' + u };
      });
    }
  };
}

function createMemoryKv() {
  const m = {};
  return {
    get(k) { const v = m[k]; if (!v || v.ate < Date.now()) return null; return JSON.parse(v.s); },
    put(k, v, seg) { m[k] = { s: JSON.stringify(v), ate: Date.now() + (seg || 600) * 1000 }; },
    clear() { Object.keys(m).forEach(k => delete m[k]); }
  };
}
