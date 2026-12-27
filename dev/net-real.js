/**
 * Http real para o Node (build do preview): busca com curl de forma síncrona e grava cada resposta
 * em `gravadas` — o preview usa esse arquivo para funcionar sem servidor.
 */
const { execFileSync } = require('child_process');

function createCurlHttp(gravadas) {
  return {
    getAll(urls) {
      return urls.map(u => {
        if (gravadas[u]) return gravadas[u];
        let out = '';
        try {
          out = execFileSync('curl', ['-s', '-L', '-m', '25', '-A', 'Mozilla/5.0', '-w', '\n__CODE__%{http_code}', u], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        } catch (e) { return { code: 0, text: String(e.message || e) }; }
        const i = out.lastIndexOf('\n__CODE__');
        const r = { code: Number(out.slice(i + 9)) || 0, text: out.slice(0, i) };
        if (r.code === 200) gravadas[u] = r;
        return r;
      });
    }
  };
}

module.exports = { createCurlHttp };
