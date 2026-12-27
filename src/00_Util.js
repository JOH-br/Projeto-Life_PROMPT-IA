/**
 * 00_Util.js — funções puras (sem APIs do Apps Script).
 * Roda igual no servidor (GAS), no preview local e nos testes em Node.
 *
 * Convenções do projeto:
 *  - Datas trafegam como texto ISO 'yyyy-mm-dd' (sem fuso), horas como 'HH:MM'.
 *  - Competência = 'yyyy-mm'.
 *  - Dinheiro em número (reais), sempre arredondado com U.round2 ao gravar.
 */
const U = {
  round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  },

  num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (v === null || v === undefined || v === '') return 0;
    let s = String(v).trim().replace(/[R$\s]/g, '');
    // "1.234,56" → 1234.56 ; "1234.56" → 1234.56
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  },

  brl(n) {
    const v = U.round2(n);
    const neg = v < 0;
    const [int, dec] = Math.abs(v).toFixed(2).split('.');
    return (neg ? '-' : '') + 'R$ ' + int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + dec;
  },

  pad(n) {
    return String(n).padStart(2, '0');
  },

  /** Carimbo de edição para a sincronização: ISO em UTC + contador + origem. Compara como texto. */
  carimbo(origem) {
    U._ck = ((U._ck || 0) + 1) % 1000;
    return new Date().toISOString() + '#' + String(U._ck).padStart(3, '0') + '#' + (origem || 'x');
  },

  /** Date (local) → 'yyyy-mm-dd' */
  iso(d) {
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate());
  },

  /** 'yyyy-mm-dd' → Date local ao meio-dia (evita problemas de horário de verão) */
  parse(iso) {
    if (iso instanceof Date) return new Date(iso.getFullYear(), iso.getMonth(), iso.getDate(), 12);
    const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  },

  /** Normaliza qualquer valor vindo da planilha para 'yyyy-mm-dd' ('' se vazio). */
  toIso(v) {
    if (!v) return '';
    if (v instanceof Date) return U.iso(v);
    const s = String(v).trim();
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return br[3] + '-' + br[2] + '-' + br[1];
    return s.slice(0, 10);
  },

  addDays(iso, n) {
    const d = U.parse(iso);
    d.setDate(d.getDate() + n);
    return U.iso(d);
  },

  diffDays(a, b) {
    return Math.round((U.parse(b) - U.parse(a)) / 86400000);
  },

  weekday(iso) {
    return U.parse(iso).getDay(); // 0 = domingo
  },

  comp(iso) {
    return String(iso).slice(0, 7);
  },

  addMonths(comp, n) {
    const [y, m] = comp.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1, 12);
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1);
  },

  daysInMonth(comp) {
    const [y, m] = comp.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  },

  /** Dia N da competência, limitado ao último dia do mês (dia 31 em fevereiro → 28/29). */
  dateInComp(comp, day) {
    const d = Math.min(Math.max(1, Number(day) || 1), U.daysInMonth(comp));
    return comp + '-' + U.pad(d);
  },

  /** 'HH:MM' → minutos */
  hm(s) {
    if (s === null || s === undefined || s === '') return null;
    if (s instanceof Date) return s.getHours() * 60 + s.getMinutes();
    const m = String(s).trim().match(/^(\d{1,2})[:h](\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  },

  /** minutos → 'H:MM' (aceita negativo) */
  fmtMin(min) {
    const neg = min < 0;
    const a = Math.round(Math.abs(min));
    return (neg ? '-' : '') + Math.floor(a / 60) + ':' + U.pad(a % 60);
  },

  /** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher) */
  easter(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return year + '-' + U.pad(month) + '-' + U.pad(day);
  },

  /** Feriados nacionais (Lei 662/49, 6.802/80, 14.759/23) + Sexta-feira Santa. */
  feriadosNacionais(year) {
    const p = U.easter(year);
    return [
      year + '-01-01', U.addDays(p, -2), year + '-04-21', year + '-05-01',
      year + '-09-07', year + '-10-12', year + '-11-02', year + '-11-15',
      year + '-11-20', year + '-12-25'
    ].sort();
  },

  clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  },

  /** Dia útil bancário: segunda a sexta, fora dos feriados informados. */
  ehDiaUtil(iso, fer) {
    const wd = U.weekday(iso);
    return wd !== 0 && wd !== 6 && !(fer && fer[iso]);
  },

  /** Dias úteis em (a, b] — a exclusivo, b inclusivo (convenção de renda fixa). */
  diasUteis(a, b, fer) {
    let n = 0;
    for (let d = U.addDays(a, 1); d <= b; d = U.addDays(d, 1)) if (U.ehDiaUtil(d, fer)) n++;
    return n;
  },

  /** Conjunto de feriados nacionais dos anos entre a e b ('yyyy-mm-dd'). */
  feriadosEntre(a, b) {
    const set = {};
    for (let y = Number(String(a).slice(0, 4)); y <= Number(String(b).slice(0, 4)); y++) U.feriadosNacionais(y).forEach(d => { set[d] = true; });
    return set;
  },

  /** Meses inteiros entre duas datas (a ≤ b). */
  mesesEntre(a, b) {
    const [ya, ma, da] = a.split('-').map(Number);
    const [yb, mb, db] = b.split('-').map(Number);
    return (yb - ya) * 12 + (mb - ma) - (db < da ? 1 : 0);
  },

  /** Mesma data n meses depois (dia limitado ao fim do mês). */
  addMonthsIso(iso, n) {
    const c = U.addMonths(iso.slice(0, 7), n);
    return U.dateInComp(c, Number(iso.slice(8, 10)));
  },

  addYears(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const dim = new Date(y + n, m, 0).getDate();
    return (y + n) + '-' + U.pad(m) + '-' + U.pad(Math.min(d, dim));
  },

  /** Normaliza texto para busca: minúsculas, sem acento. */
  fold(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  },

  uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
};
