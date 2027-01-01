/**
 * Leitor mínimo de .xlsx (só Node, sem dependências): devolve os valores salvos de cada aba.
 *   const wb = readXlsx('arquivo.xlsx');  wb.sheets['Parametros'].get('B3')  → '220'
 * Fórmulas não são recalculadas — vale o último valor salvo no arquivo.
 */
const fs = require('fs');
const zlib = require('zlib');

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Arquivo não é um .xlsx (zip) válido.');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Diretório do zip corrompido.');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26), lelen = buf.readUInt16LE(off + 28);
    const data = buf.slice(off + 30 + lnlen + lelen, off + 30 + lnlen + lelen + csize);
    files[name] = () => (method === 0 ? data : zlib.inflateRawSync(data)).toString('utf8');
    p += 46 + nlen + elen + clen;
  }
  return files;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function unescape(s) {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e] !== undefined ? ENT[e] : m;
  });
}
const textOf = xml => unescape((xml.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join(''));

function readXlsx(path) {
  const z = unzip(fs.readFileSync(path));
  const shared = z['xl/sharedStrings.xml'] ? (z['xl/sharedStrings.xml']().match(/<si>[\s\S]*?<\/si>/g) || []).map(textOf) : [];
  const rels = {};
  (z['xl/_rels/workbook.xml.rels']().match(/<Relationship [^>]+>/g) || []).forEach(r => {
    const id = (r.match(/Id="([^"]+)"/) || [])[1];
    let tgt = (r.match(/Target="([^"]+)"/) || [])[1] || '';
    tgt = tgt.replace(/^\//, '');
    rels[id] = tgt.startsWith('xl/') ? tgt : 'xl/' + tgt;
  });
  const sheets = {};
  (z['xl/workbook.xml']().match(/<sheet [^>]+>/g) || []).forEach(s => {
    const name = unescape((s.match(/name="([^"]+)"/) || [])[1]);
    const rid = (s.match(/r:id="([^"]+)"/) || [])[1];
    const xml = z[rels[rid]] ? z[rels[rid]]() : '';
    const cells = new Map();
    const re = /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = re.exec(xml))) {
      const [, ref, attrs, inner] = m;
      if (!inner) continue;
      const t = (attrs.match(/t="([^"]+)"/) || [])[1];
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val;
      if (t === 's') val = v !== undefined ? shared[Number(v)] : undefined;
      else if (t === 'inlineStr') val = textOf(inner);
      else if (v !== undefined) val = unescape(v);
      if (val !== undefined) cells.set(ref, val);
    }
    sheets[name] = { get: ref => cells.get(ref), cells };
  });
  return { sheets };
}

/** Número serial do Excel → 'yyyy-mm-dd'. */
function serialToIso(n) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 86400000);
  return d.toISOString().slice(0, 10);
}
/** Fração de dia → minutos (0,3333333 → 480). */
const fracToMin = f => Math.round(Number(f) * 1440);

module.exports = { readXlsx, serialToIso, fracToMin };
