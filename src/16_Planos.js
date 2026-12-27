/**
 * 16_Planos.js — simuladores (financiamento, alugar × comprar, metas, à vista × parcelado)
 * e a avaliação de ideias. Funções puras.
 *
 * Referências de mercado (dez/2026, conferir no banco antes de decidir):
 *  - Financiamento SBPE/SFH: ~11,19% a 11,49% a.a. + TR na Caixa; SFI até ~12% a.a. + TR.
 *  - Seguros obrigatórios: MIP (morte e invalidez, % do saldo devedor por idade) e DFI
 *    (danos ao imóvel, ~0,005–0,007% do valor do imóvel por mês). Tarifa de administração ~R$ 25/mês.
 *  - Bancos limitam a primeira parcela a ~30% da renda bruta.
 *  - Custos de compra: ITBI (2–3% conforme a cidade), escritura/registro (~1–2%), avaliação (~R$ 3–4 mil).
 */
const MIP_IDADE = [[25, 0.012], [30, 0.016], [35, 0.020], [40, 0.026], [45, 0.034], [50, 0.045], [55, 0.060], [60, 0.080], [200, 0.110]];

const FIN_PADRAO = {
  valorImovel: 350000, entrada: 70000, fgts: 0, prazoMeses: 360, taxaAnual: 11.19, sistema: 'SAC',
  trMensal: 0.15, idade: 30, dfiPct: 0.006, taxaAdm: 25, itbiPct: 3, cartorioPct: 1.5, avaliacao: 3500,
  rendaBruta: 0, rendaLiquida: 0, despesasFixas: 0, amortExtra: 0, amortCadaMeses: 0, amortModo: 'prazo'
};

const Planos = {
  mipPct(idade) {
    const f = MIP_IDADE.find(x => idade <= x[0]);
    return f ? f[1] : 0.11;
  },

  /** Taxa mensal equivalente a uma taxa anual efetiva. */
  mensal(taxaAnualPct) { return Math.pow(1 + taxaAnualPct / 100, 1 / 12) - 1; },

  /** Parcela (PMT) de um empréstimo. */
  pmt(pv, i, n) { return i ? pv * i / (1 - Math.pow(1 + i, -n)) : pv / n; },

  /** Taxa interna de retorno mensal de um fluxo (bisseção). */
  tir(fluxos) {
    let lo = -0.99, hi = 1;
    const npv = r => fluxos.reduce((s, f, k) => s + f / Math.pow(1 + r, k), 0);
    if (npv(lo) * npv(hi) > 0) return null;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  },

  /**
   * Financiamento imobiliário mês a mês (SAC ou Price), com TR corrigindo o saldo,
   * seguros MIP/DFI, tarifa e amortizações extras (ex.: FGTS a cada 24 meses).
   */
  financiamento(pIn) {
    const p = Object.assign({}, FIN_PADRAO, pIn || {});
    const valor = U.num(p.valorImovel);
    const entrada = U.num(p.entrada) + U.num(p.fgts);
    const financiado = Math.max(0, valor - entrada);
    const n = Math.max(1, Math.round(U.num(p.prazoMeses)));
    const i = Planos.mensal(U.num(p.taxaAnual));
    const tr = U.num(p.trMensal) / 100;
    const mip = (U.num(p.mipPct) || Planos.mipPct(U.num(p.idade))) / 100;
    const dfi = U.num(p.dfiPct) / 100 * valor;
    const adm = U.num(p.taxaAdm);
    let saldo = financiado;
    const linhas = [];
    let totJuros = 0, totSeg = 0, totAdm = 0, totPago = 0, totExtra = 0;
    let restantes = n;
    let pricePmt = Planos.pmt(financiado, i, n);
    for (let k = 1; k <= n * 2 && saldo > 0.01; k++) {
      const idadeK = U.num(p.idade) + Math.floor((k - 1) / 12);
      saldo *= 1 + tr;
      const juros = saldo * i;
      let amort;
      if (p.sistema === 'PRICE') {
        pricePmt = Planos.pmt(saldo, i, restantes);
        amort = pricePmt - juros;
      } else amort = saldo / restantes;
      amort = Math.min(amort, saldo);
      const seguros = saldo * (U.num(p.mipPct) ? mip : Planos.mipPct(idadeK) / 100) + dfi;
      const parcela = juros + amort + seguros + adm;
      saldo -= amort;
      let extra = 0;
      if (U.num(p.amortExtra) > 0 && U.num(p.amortCadaMeses) > 0 && k % U.num(p.amortCadaMeses) === 0 && saldo > 0) {
        extra = Math.min(saldo, U.num(p.amortExtra));
        saldo -= extra;
        totExtra += extra;
      }
      restantes--;
      if (extra && p.amortModo === 'prazo' && saldo > 0) {
        // mantém a amortização/parcela e reduz o prazo
        if (p.sistema === 'PRICE') {
          const pmtAlvo = pricePmt;
          let m = 1;
          while (Planos.pmt(saldo, i, m) > pmtAlvo && m < restantes) m++;
          restantes = m;
        } else restantes = Math.max(1, Math.ceil(saldo / amort));
      }
      if (restantes <= 0 && saldo > 0.01) restantes = 1;
      totJuros += juros; totSeg += seguros; totAdm += adm; totPago += parcela;
      linhas.push({ k, parcela: U.round2(parcela), juros: U.round2(juros), amortizacao: U.round2(amort), seguros: U.round2(seguros), extra: U.round2(extra), saldo: U.round2(Math.max(0, saldo)) });
    }
    const custosCompra = valor * U.num(p.itbiPct) / 100 + valor * U.num(p.cartorioPct) / 100 + U.num(p.avaliacao);
    const primeira = linhas.length ? linhas[0].parcela : 0;
    const maior = linhas.reduce((m, l) => Math.max(m, l.parcela), 0);
    const ultima = linhas.length ? linhas[linhas.length - 1].parcela : 0;
    // CET: TIR do fluxo (recebe o financiado, paga parcelas + extras)
    const fluxo = [financiado].concat(linhas.map(l => -(l.parcela + l.extra)));
    const tirM = Planos.tir(fluxo);
    const rb = U.num(p.rendaBruta), rl = U.num(p.rendaLiquida), desp = U.num(p.despesasFixas);
    const comprBruta = rb ? primeira / rb * 100 : null;
    const comprLiq = rl ? primeira / rl * 100 : null;
    const sobra = rl ? rl - desp - primeira : null;
    let veredito = null;
    if (rl) {
      if (sobra < 0) veredito = { id: 'nao', nivel: 'alerta', titulo: 'Não cabe no bolso', texto: 'A primeira parcela mais as despesas fixas passam da sua renda líquida em ' + U.brl(-sobra) + ' por mês.' };
      else if ((comprBruta !== null && comprBruta > 30) || comprLiq > 35 || sobra < rl * 0.1) veredito = { id: 'apertado', nivel: 'aviso', titulo: 'Cabe, mas apertado', texto: 'A parcela leva ' + Math.round(comprLiq) + '% da renda líquida e sobram ' + U.brl(sobra) + ' por mês. O banco costuma exigir parcela ≤ 30% da renda bruta' + (comprBruta !== null ? ' (aqui: ' + Math.round(comprBruta) + '%)' : '') + '.' };
      else veredito = { id: 'cabe', nivel: 'ok', titulo: 'Cabe no bolso', texto: 'A parcela leva ' + Math.round(comprLiq) + '% da renda líquida e ainda sobram ' + U.brl(sobra) + ' por mês.' };
    }
    // resumo anual para o gráfico
    const anual = [];
    for (let a = 0; a * 12 < linhas.length; a++) {
      const ls = linhas.slice(a * 12, a * 12 + 12);
      anual.push({ ano: a + 1, pago: U.round2(ls.reduce((s, l) => s + l.parcela + l.extra, 0)), juros: U.round2(ls.reduce((s, l) => s + l.juros, 0)), amortizacao: U.round2(ls.reduce((s, l) => s + l.amortizacao + l.extra, 0)), saldo: ls[ls.length - 1].saldo, parcelaMedia: U.round2(ls.reduce((s, l) => s + l.parcela, 0) / ls.length) });
    }
    return {
      params: p, financiado: U.round2(financiado), entradaTotal: U.round2(entrada), custosCompra: U.round2(custosCompra),
      precisaNaMao: U.round2(U.num(p.entrada) + custosCompra), taxaMensalPct: i * 100,
      meses: linhas.length, primeira, ultima, maior,
      totalPago: U.round2(totPago + totExtra), totalJuros: U.round2(totJuros), totalSeguros: U.round2(totSeg), totalTarifas: U.round2(totAdm),
      cetAnualPct: tirM === null ? null : (Math.pow(1 + tirM, 12) - 1) * 100,
      rendaMinima: U.round2(primeira / 0.3), comprometimentoBrutaPct: comprBruta, comprometimentoLiquidaPct: comprLiq,
      sobraMensal: sobra === null ? null : U.round2(sobra), veredito, anual, linhas
    };
  },

  /** Compara SAC × Price com os mesmos parâmetros. */
  compararSistemas(p) {
    const sac = Planos.financiamento(Object.assign({}, p, { sistema: 'SAC' }));
    const price = Planos.financiamento(Object.assign({}, p, { sistema: 'PRICE' }));
    return {
      sac: { primeira: sac.primeira, ultima: sac.ultima, totalPago: sac.totalPago, totalJuros: sac.totalJuros, cet: sac.cetAnualPct },
      price: { primeira: price.primeira, ultima: price.ultima, totalPago: price.totalPago, totalJuros: price.totalJuros, cet: price.cetAnualPct },
      economiaSac: U.round2(price.totalPago - sac.totalPago)
    };
  },

  /**
   * Alugar e investir × comprar financiado, em N anos (patrimônio no fim).
   * rendimento = % a.a. líquido do investimento (ex.: CDI líquido de IR).
   */
  alugarOuComprar(fin, o) {
    const anos = Math.max(1, U.num(o.anos) || 10);
    const meses = anos * 12;
    const iInv = Planos.mensal(U.num(o.rendimentoAnual) || 10);
    const valoriz = Planos.mensal(U.num(o.valorizacaoAnual) || 5);
    const reaj = U.num(o.reajusteAluguelAnual) || 5;
    let aluguel = U.num(o.aluguel) || 0;
    let investido = fin.precisaNaMao;          // quem aluga investe o que gastaria para comprar
    let imovel = U.num(fin.params.valorImovel);
    const pts = [];
    for (let k = 1; k <= meses; k++) {
      if (k > 1 && (k - 1) % 12 === 0) aluguel *= 1 + reaj / 100;
      const parcela = (fin.linhas[k - 1] || { parcela: 0 }).parcela + (fin.linhas[k - 1] || { extra: 0 }).extra;
      investido = investido * (1 + iInv) + (parcela - aluguel);  // diferença vai (ou sai) do investimento
      imovel *= 1 + valoriz;
      const saldo = (fin.linhas[k - 1] || { saldo: 0 }).saldo;
      if (k % 12 === 0) pts.push({ ano: k / 12, comprar: U.round2(imovel - saldo), alugar: U.round2(investido) });
    }
    const fim = pts[pts.length - 1];
    return { anos, pontos: pts, comprar: fim.comprar, alugar: fim.alugar, melhor: fim.comprar >= fim.alugar ? 'comprar' : 'alugar', diferenca: U.round2(Math.abs(fim.comprar - fim.alugar)) };
  },

  /** Quanto guardar por mês para chegar no alvo (rendendo `taxaAnual` % a.a.). */
  meta(o) {
    const alvo = U.num(o.valorAlvo), n = Math.max(1, Math.round(U.num(o.prazoMeses))), ini = U.num(o.inicial);
    const i = Planos.mensal(U.num(o.taxaAnual) || 0);
    const fvIni = ini * Math.pow(1 + i, n);
    const falta = Math.max(0, alvo - fvIni);
    const aporte = i ? falta * i / (Math.pow(1 + i, n) - 1) : falta / n;
    const pts = [];
    let s = ini;
    for (let k = 1; k <= n; k++) { s = s * (1 + i) + aporte; if (k % Math.max(1, Math.round(n / 24)) === 0 || k === n) pts.push({ k, saldo: U.round2(s) }); }
    return { aporteMensal: U.round2(aporte), totalAportado: U.round2(ini + aporte * n), rendimentos: U.round2(alvo - ini - aporte * n), pontos: pts };
  },

  /** À vista com desconto × parcelado (valor presente das parcelas pelo rendimento do seu dinheiro). */
  aVistaOuParcelado(o) {
    const preco = U.num(o.preco), desc = U.num(o.descontoPct), n = Math.max(1, Math.round(U.num(o.parcelas) || 1));
    const jurosM = U.num(o.jurosMensalPct) / 100;
    const iInv = Planos.mensal(U.num(o.rendimentoAnual) || 10);
    const parcela = jurosM ? Planos.pmt(preco, jurosM, n) : preco / n;
    let vp = 0;
    for (let k = 1; k <= n; k++) vp += parcela / Math.pow(1 + iInv, k);
    const aVista = preco * (1 - desc / 100);
    // desconto mínimo que empata com o parcelado
    const descEmpate = (1 - vp / preco) * 100;
    return {
      aVista: U.round2(aVista), parcela: U.round2(parcela), totalParcelado: U.round2(parcela * n), vpParcelado: U.round2(vp),
      melhor: aVista <= vp ? 'avista' : 'parcelado', economia: U.round2(Math.abs(vp - aVista)), descontoEmpatePct: Math.round(descEmpate * 100) / 100
    };
  },

  /**
   * Avaliação de uma ideia por critérios objetivos + os seus números.
   * fin: { saldo, sobraMensal, rendaLiquida, cdiAnual, horasLivresSemana, reserva }
   */
  avaliarIdeia(ideia, fin) {
    fin = fin || {};
    const txt = U.fold((ideia.Titulo || '') + ' ' + (ideia.Descricao || ''));
    const custo = U.num(ideia.Custo), retorno = U.num(ideia.RetornoMensal), horas = U.num(ideia.HorasSemana);
    const crit = [];
    const add = (nome, nota, comentario) => crit.push({ nome, nota: Math.round(U.clamp(nota, 0, 10) * 10) / 10, comentario });
    const alertas = [];
    // 1. Clareza: tem o quê, para quem, como e números?
    const palavras = txt.split(/\s+/).filter(Boolean).length;
    const temNumero = /\d/.test(txt) || custo || retorno;
    const temPublico = /(cliente|pessoa|usuario|publico|empresa|eu |meu|minha|familia|vizinh|aluno|motorista|loja)/.test(txt);
    const temComo = /(vender|comprar|criar|fazer|montar|usar|oferecer|aprender|estudar|investir|economizar|automatizar|app|site|curso)/.test(txt);
    add('Clareza', (palavras >= 25 ? 4 : palavras / 25 * 4) + (temNumero ? 2 : 0) + (temPublico ? 2 : 0) + (temComo ? 2 : 0),
      palavras < 15 ? 'Descreva melhor: o que é, para quem, como funciona e quanto custa.' : 'Dá para entender a ideia.' + (!temNumero ? ' Faltam números (custo, preço, prazo).' : ''));
    // 2. Cabe no bolso?
    const caixa = U.num(fin.saldo) + Math.max(0, U.num(fin.sobraMensal)) * 3;
    let mesesJuntar = null;
    if (custo > 0) {
      if (U.num(fin.sobraMensal) > 0) mesesJuntar = Math.max(0, Math.ceil((custo - Math.max(0, U.num(fin.saldo) - U.num(fin.reserva))) / U.num(fin.sobraMensal)));
      const nota = custo <= U.num(fin.saldo) - U.num(fin.reserva) ? 10 : custo <= caixa ? 7 : mesesJuntar !== null && mesesJuntar <= 12 ? 5 : 2;
      add('Cabe no bolso', nota, custo <= U.num(fin.saldo) - U.num(fin.reserva) ? 'Dá para pagar hoje sem mexer na reserva.' :
        mesesJuntar !== null ? 'Juntando a sobra do mês, leva ~' + mesesJuntar + ' mês(es).' : 'Hoje não sobra dinheiro no mês para juntar: precisa cortar algo ou aumentar a renda antes.');
      if (custo > U.num(fin.saldo) && !mesesJuntar) alertas.push('O custo passa do seu saldo e não há sobra mensal para juntar.');
    } else add('Cabe no bolso', 8, 'Sem custo informado — se tiver custo, preencha para a conta ficar real.');
    // 3. Retorno × CDI (custo de oportunidade)
    let payback = null, roiAnual = null;
    const cdi = U.num(fin.cdiAnual) || 13;
    if (retorno > 0 && custo > 0) {
      payback = custo / retorno;
      roiAnual = retorno * 12 / custo * 100; // simples: o lucro não é reinvestido
      const nota = roiAnual > cdi * 3 ? 10 : roiAnual > cdi * 1.5 ? 8 : roiAnual > cdi ? 6 : 3;
      add('Retorno', nota, 'Volta o investimento em ' + payback.toFixed(1).replace('.', ',') + ' meses (' + Math.round(roiAnual) + '% a.a. contra ' + cdi.toFixed(1).replace('.', ',') + '% do CDI sem risco).');
      if (roiAnual < cdi) alertas.push('Rende menos que deixar o dinheiro no CDI — só vale pelo que não é dinheiro.');
    } else if (retorno > 0) add('Retorno', 9, 'Gera ' + U.brl(retorno) + '/mês sem investimento.');
    else add('Retorno', /(saude|estudo|curso|aprender|familia|bem-estar|viagem|lazer)/.test(txt) ? 6 : 4, 'Sem retorno financeiro informado. Se é pessoal (saúde, estudo, lazer), defina como vai medir se valeu.');
    // 4. Tempo
    const livres = U.num(fin.horasLivresSemana) || 20;
    if (horas > 0) add('Tempo', horas <= livres * 0.3 ? 10 : horas <= livres * 0.6 ? 7 : horas <= livres ? 4 : 1,
      horas + 'h por semana de ~' + livres + 'h livres (você trabalha à noite: descanso conta).');
    else add('Tempo', 6, 'Quantas horas por semana isso pede? Sem isso não dá para saber se cabe na rotina.');
    // 5. Risco (palavras de alerta)
    const riscos = [];
    if (/(emprestimo|financ|cartao de credito|cheque especial|alavanc|consignado)/.test(txt)) riscos.push('usa dinheiro emprestado');
    if (/(garantido|sem risco|renda passiva facil|dobra|piramide|marketing multinivel|day trade|aposta|bet)/.test(txt)) riscos.push('promessa de ganho fácil');
    if (/(cripto|bitcoin|opcoes|alavancado)/.test(txt)) riscos.push('ativo muito volátil');
    if (/(sair do emprego|pedir demissao|largar o emprego)/.test(txt)) riscos.push('depende de largar a renda atual');
    add('Risco', 10 - riscos.length * 3, riscos.length ? 'Atenção: ' + riscos.join(', ') + '.' : 'Nenhum sinal clássico de risco alto no texto.');
    riscos.forEach(r => alertas.push('Risco: ' + r + '.'));
    const pesos = { Clareza: 1, 'Cabe no bolso': 1.4, Retorno: 1.2, Tempo: 1, Risco: 1.4 };
    const score = Math.round(crit.reduce((s, c) => s + c.nota * pesos[c.nome], 0) / crit.reduce((s, c) => s + 10 * pesos[c.nome], 0) * 100);
    const cat = U.fold(ideia.Categoria || '');
    const passos = {
      negocio: ['Converse com 5 possíveis clientes antes de gastar qualquer coisa.', 'Faça a versão mais simples em 1 fim de semana (MVP).', 'Defina o preço e calcule a margem por venda.', 'Estabeleça um limite de perda (ex.: R$ X ou 3 meses) para parar se não der certo.'],
      compra: ['Compare 3 preços e o histórico (promoções sazonais).', 'Veja se à vista com desconto vale mais que parcelar (aba Simuladores).', 'Espere 7 dias: se ainda quiser, compre.'],
      carreira: ['Liste as 3 habilidades que a vaga/área pede e quanto paga.', 'Ache 1 pessoa que já faz isso e pergunte como chegou lá.', 'Monte um plano de estudo de 90 dias com horário fixo.'],
      investimento: ['Confira se a reserva de emergência (6 meses de gastos) está completa.', 'Pesquise o ativo na aba Mercado e veja o backtest.', 'Defina quanto da carteira pode ir para isso (ex.: até 10%).'],
      pessoal: ['Defina o resultado esperado e como medir.', 'Coloque uma data de início na agenda.', 'Comece pequeno por 2 semanas e avalie.']
    };
    const chave = Object.keys(passos).find(k => cat.indexOf(k) >= 0) || (custo > 0 && retorno > 0 ? 'negocio' : custo > 0 ? 'compra' : 'pessoal');
    return {
      score, nivel: score >= 70 ? 'ok' : score >= 50 ? 'dica' : score >= 35 ? 'aviso' : 'alerta',
      veredito: score >= 70 ? 'Promissora: vale começar pequeno.' : score >= 50 ? 'Tem potencial, mas responda os pontos fracos antes.' : score >= 35 ? 'Arriscada ou vaga: amadureça antes de investir.' : 'Não recomendo seguir como está.',
      criterios: crit, alertas,
      numeros: { mesesParaJuntar: mesesJuntar, paybackMeses: payback === null ? null : Math.round(payback * 10) / 10, roiAnualPct: roiAnual === null ? null : Math.round(roiAnual), cdiAnual: cdi },
      perguntas: [
        'O que faria isso dar errado? (pré-mortem)',
        custo ? 'Se perder os ' + U.brl(custo) + ', o que muda na sua vida?' : 'Quanto custaria de verdade, contando tempo?',
        'Qual é o menor teste possível para saber se funciona?',
        'Daqui a 1 ano, como você saberá que valeu a pena?'
      ],
      proximosPassos: passos[chave]
    };
  }
};
