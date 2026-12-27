/**
 * 29c_Bancos.js — leitura dos avisos do banco (puro): notificação do celular e e-mail.
 *
 *   ler       "Compra de R$ 25,90 APROVADA em PADARIA X…" → {valor, sinal, tipo, estabelecimento, cartao, credito, data, hora}
 *             (recusada, agendada, código de segurança, fatura e propaganda: null)
 *   parecido  o mesmo lançamento vindo de outro lugar (notificação × e-mail × extrato): mesmo valor e sinal,
 *             até 2 dias de diferença e nome compatível
 */
const Bancos = {
  /** Texto do aviso → lançamento, ou null se não for um lançamento (ou não der para confiar). */
  ler(texto, opts) {
    const o = opts || {};
    const t = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    const f = U.fold(t);
    const valorM = /R\$\s?(-?\s?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+(?:[.,]\d{1,2})?)/.exec(t);
    if (!valorM) return null;
    // não é lançamento: recusada, agendada, código, fatura, limite, propaganda
    if (/\b(recusad|negad|nao (foi )?aprovad|nao autorizad|bloquead|cancelad)/.test(f)) return null;
    if (/\b(agendad|programad|sera debitad|vai vencer|vence (em|hoje|amanha)|fatura\b.{0,40}\b(fechou|fechada|disponivel|aberta|vence|vencimento)|codigo de (seguranca|verificacao)|token|senha|oferta|promoc|cashback de ate|emprestimo pre.?aprovado|investimento rendeu)/.test(f)) return null;
    if (/^(seu |o seu )?limite\b/.test(f)) return null;
    const valor = Math.abs(U.round2(U.num(valorM[1].replace(/\s/g, ''))));
    if (!valor) return null;
    const entra = /\b(recebeu|recebid[oa]|recebimento|entrou|caiu na sua conta|deposito (recebido|realizado na sua conta)|estorno|estornad|reembolso|devolvid[oa]|credito em conta|transferencia recebida|pix recebido)\b/.test(f);
    const pix = /\bpix\b/.test(f), transf = /\b(transferencia|ted|doc)\b/.test(f);
    const compra = /\b(compra|comprou|debito|aprovad|cartao|pagamento (de|em|aprovado|realizado)|pagou)\b/.test(f);
    const saida = /\b(enviad[oa]|enviou|realizad[oa]|pagamento|pagou|saque|sacou|debitad[oa]|transferiu)\b/.test(f);
    if (!entra && !pix && !transf && !compra && !saida) return null;
    const boleto = /\b(boleto|pagamento de conta|pagamento da fatura|fatura paga|conta paga|pagamento de (agua|luz|energia|gas|internet|telefone))\b/.test(f);
    const tipo = entra ? (/estorn|reembolso|devolvid/.test(f) ? 'estorno' : pix ? 'pix' : transf ? 'transferencia' : 'entrada')
      : pix ? 'pix' : transf ? 'transferencia' : boleto ? 'pagamento' : /\b(saque|sacou)\b/.test(f) ? 'saque' : 'compra';
    const cartM = /final\s*(?:de\s*)?(\d{4})\b/i.exec(t) || /(?:\*{2,}|•{2,}|x{3,})\s?(\d{4})\b/i.exec(t);
    // data e hora do aviso (ou de quando chegou)
    const quando = String(o.quando || '');
    let data = quando.slice(0, 10), hora = quando.slice(11, 16);
    const dM = /\b(\d{2})\/(\d{2})(?:\/(\d{2,4}))?\b/.exec(t);
    if (dM && Number(dM[2]) >= 1 && Number(dM[2]) <= 12 && Number(dM[1]) >= 1 && Number(dM[1]) <= 31) {
      const base = data || o.hoje || '';
      let ano = dM[3] ? (dM[3].length === 2 ? '20' + dM[3] : dM[3]) : (base.slice(0, 4) || '2000');
      let d = ano + '-' + dM[2] + '-' + dM[1];
      // "31/12" lido em 02/01: é do ano passado
      if (!dM[3] && base && d > U.addDays(base, 3)) d = (Number(ano) - 1) + '-' + dM[2] + '-' + dM[1];
      data = d;
    }
    const hM = /\b(?:as|às|a?s)?\s?(\d{1,2})[:h](\d{2})\b/i.exec(t.replace(/R\$\s?[\d.,]+/g, ''));
    if (hM && Number(hM[1]) < 24) hora = String(hM[1]).padStart(2, '0') + ':' + hM[2];
    // compra com "final 1234" e sem dizer débito: quase sempre é o cartão de crédito na maioria dos bancos digitais
    const credito = tipo === 'compra' && !/\bdebito\b/.test(f) && (/\bcredito\b/.test(f) || !!cartM);
    return {
      valor, sinal: entra ? 1 : -1, tipo, credito, cartao: cartM ? cartM[1] : '',
      estabelecimento: Bancos.estabelecimento(t, tipo, entra), data: data || o.hoje || '', hora,
      banco: o.app || ''
    };
  },
  /** Nome do lugar ou da pessoa. */
  estabelecimento(t, tipo, entra) {
    const limpa = s => String(s || '').replace(/\s+(com|no|na|via|pelo|pela|para o|para a|em sua|na sua|no seu|do cartao|do cartão)\b.*$/i, '').replace(/[.,;:!]+$/, '').trim();
    const ok = s => s && s.length >= 2 && !/^(r\$|\d|o cart|sua conta|seu cart|cart[aã]o|conta|credito|crédito|debito|débito|final)/i.test(s) && !/^\d+$/.test(s);
    const pessoa = entra ? /\b(?:de|por)\s+([A-ZÀ-Ú0-9][\wÀ-ú.&'*\- ]{1,40}?)(?=[,.;!]|\s+(?:em|no|na|via|às|as|pelo|pela|R\$)\b|$)/ : /\b(?:para|pra|a)\s+([A-ZÀ-Ú0-9][\wÀ-ú.&'*\- ]{1,40}?)(?=[,.;!]|\s+(?:em|no|na|via|às|as|pelo|pela|R\$)\b|$)/;
    if (tipo === 'pix' || tipo === 'transferencia' || tipo === 'entrada' || tipo === 'estorno') {
      const m = pessoa.exec(t);
      if (m && ok(limpa(m[1]))) return limpa(m[1]);
    }
    // "… em PADARIA X …" (depois do valor), "… no estabelecimento X", "…, PADARIA X." (Itaú)
    const depois = t.slice(t.search(/R\$/));
    const cands = [
      /\b(?:no estabelecimento|na loja|local:?|estabelecimento:?)\s+([^,.;\n]{2,40})/i.exec(t),
      /\bem\s+([A-Z0-9*][A-Z0-9*&'./\- ]{1,40}[A-Z0-9])(?=[,.;!]|\s+(?:para|no|na|com|às|as|em|foi|R\$)\b|$)/.exec(depois),
      /\bem\s+([A-ZÀ-Ú0-9*][\wÀ-ú*&'./\- ]{1,40}?)(?=[,.;!]|\s+(?:para|no|na|com|às|as|em|foi|R\$)\b|$)/.exec(depois),
      /\d{1,2}[:h]\d{2}[,.]?\s+([A-Z0-9*][A-Z0-9*&'./\- ]{2,40}?)(?=[.;!]|$)/.exec(t)
    ];
    for (const m of cands) { if (m && ok(limpa(m[1])) && !/^\d{2}\/\d{2}/.test(m[1])) return limpa(m[1]); }
    return '';
  },
  /** Descrição para o lançamento. */
  descricao(m) {
    const nome = m.estabelecimento;
    if (m.tipo === 'pix') return (m.sinal > 0 ? 'Pix de ' : 'Pix para ') + (nome || '?');
    if (m.tipo === 'transferencia') return (m.sinal > 0 ? 'Transferência de ' : 'Transferência para ') + (nome || '?');
    if (m.tipo === 'estorno') return 'Estorno' + (nome ? ' · ' + nome : '');
    if (m.tipo === 'entrada') return 'Entrada' + (nome ? ' · ' + nome : '');
    if (m.tipo === 'saque') return 'Saque';
    if (m.tipo === 'pagamento') return 'Pagamento' + (nome ? ' · ' + nome : ' de boleto');
    return nome || ('Compra' + (m.cartao ? ' cartão final ' + m.cartao : ''));
  },
  /** Mesma transação? a/b: {valor (com sinal), data, descricao}. */
  parecido(a, b, dias) {
    if (Math.abs(U.num(a.valor) - U.num(b.valor)) >= 0.01) return false;
    if (!a.data || !b.data || Math.abs(U.diffDays(a.data, b.data)) > (dias === undefined ? 2 : dias)) return false;
    const pal = s => U.fold(s).replace(/\b(pix|para|de|compra|transferencia|estorno|entrada|cartao|final|ltda|me|sa|com|br)\b/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    const pa = pal(a.descricao), pb = pal(b.descricao);
    if (!pa.length || !pb.length) return true;   // um dos lados sem nome: valor e data bastam
    return pa.some(w => pb.some(x => x.indexOf(w) === 0 || w.indexOf(x) === 0));
  },
  /** Chave da mensagem (a mesma notificação repetida não entra duas vezes). */
  ref(origem, texto, data) { return 'bk' + Extrato.hash(origem + '|' + data + '|' + U.fold(String(texto || '').replace(/\s+/g, ' ').trim())); }
};
