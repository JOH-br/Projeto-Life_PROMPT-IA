/**
 * 29a_Estudos.js — faculdade, cursos e recomendações de estudo (puro).
 *
 *   media        notas com peso: média atual, o que já está garantido e "quanto preciso no resto para passar"
 *   frequencia   faltas × limite (75% de presença por padrão)
 *   ical         lê o calendário exportado do Moodle (.ics) → provas, entregas e aulas
 *   revisar      revisão espaçada dos flashcards (SM-2 simplificado, 4 respostas)
 *   turnos       horário típico de trabalho por dia da semana, tirado das batidas do ponto (vira a meia-noite)
 *   plano        semana de estudo nos horários livres: fora do turno, do trajeto, do sono depois do turno da noite e das aulas
 *   prioridades  o que estudar primeiro: prova/entrega perto, nota baixa, flashcards vencidos, curso atrasado
 */
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const CORES_DISCIPLINA = ['#2563eb', '#db2777', '#0d9488', '#ea580c', '#7c3aed', '#ca8a04', '#16a34a', '#0891b2', '#dc2626', '#4f46e5'];
const ESTUDO_PADRAO = { metaSemanaMin: 360, blocoMin: 50, maxBlocosDia: 2, acordaMin: 7 * 60, dormeMin: 23 * 60 + 30, sonoMin: 7 * 60, trajetoMin: 60, inicioJanela: 8 * 60, fimJanela: 23 * 60 };

const Estudos = {
  /** Nota vazia ('' ou null) = avaliação que ainda não aconteceu. */
  temNota(a) { return a && a.Nota !== '' && a.Nota !== null && a.Nota !== undefined && !isNaN(U.num(a.Nota)) && String(a.Nota).trim() !== ''; },
  /** Nota na escala de 0 a 10. */
  nota10(a) { const max = U.num(a.NotaMax) || 10; return Math.round(U.num(a.Nota) / max * 10 * 100) / 100; },

  /**
   * avals: [{Nome, Peso, Nota, NotaMax}] · min: média para passar (padrão 6).
   * Sem peso em nenhuma, todas valem igual.
   */
  media(avals, min) {
    const minimo = U.num(min) || 6;
    const lista = (avals || []).slice();
    const semPeso = lista.every(a => !U.num(a.Peso));
    const peso = a => (semPeso ? 1 : U.num(a.Peso));
    const feitas = lista.filter(Estudos.temNota), pend = lista.filter(a => !Estudos.temNota(a) && peso(a) > 0);
    const pTotal = lista.reduce((s, a) => s + peso(a), 0), pFeito = feitas.reduce((s, a) => s + peso(a), 0), pPend = pend.reduce((s, a) => s + peso(a), 0);
    const pontos = feitas.reduce((s, a) => s + Estudos.nota10(a) * peso(a), 0);
    const r2 = n => Math.round(n * 100) / 100;
    const out = { minimo, avaliacoes: lista.length, feitas: feitas.length, pendentes: pend.length, media: pFeito ? r2(pontos / pFeito) : null, garantido: pTotal ? r2(pontos / pTotal) : 0, precisa: null, situacao: 'sem notas' };
    if (!lista.length || !pTotal) return out;
    if (!pPend) {
      out.situacao = out.media !== null && out.media >= minimo - 1e-9 ? 'aprovado' : 'abaixo';
      return out;
    }
    out.precisa = r2((minimo * pTotal - pontos) / pPend);
    if (out.precisa <= 0) out.situacao = 'garantido';
    else if (out.precisa > 10) out.situacao = 'impossivel';
    else if (!feitas.length) out.situacao = 'sem notas';
    // precisa subir bem acima do que vem tirando (mais de 2 pontos) ou de 8 para cima
    else if (out.precisa >= 8 || out.precisa > (out.media || 0) + 2) out.situacao = 'atencao';
    else out.situacao = 'ok';
    return out;
  },

  /** disc: {AulasTotal, FreqMin (%), FaltasMax} · faltas: [{Qtd}]. */
  frequencia(disc, faltas) {
    const total = (faltas || []).reduce((s, f) => s + (U.num(f.Qtd) || 1), 0);
    const aulas = U.num(disc && disc.AulasTotal), fmin = U.num(disc && disc.FreqMin) || 75;
    const limite = U.num(disc && disc.FaltasMax) > 0 ? U.num(disc.FaltasMax) : aulas > 0 ? Math.floor(aulas * (100 - fmin) / 100) : null;
    const out = { faltas: total, limite, restam: null, presenca: aulas > 0 ? Math.round((aulas - total) / aulas * 1000) / 10 : null, status: 'sem limite' };
    if (limite === null) return out;
    out.restam = limite - total;
    out.status = out.restam < 0 ? 'estourou' : out.restam <= Math.max(1, Math.floor(limite * 0.25)) ? 'atencao' : 'ok';
    return out;
  },

  // ── calendário do Moodle (iCal) ──────────────────────────────
  /** Texto .ics → [{uid, titulo, data, hora, fim, descricao, curso, link, tipo}] (horário de Brasília). */
  ical(texto) {
    const linhas = String(texto || '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
    const des = s => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
    const evs = [];
    let ev = null;
    linhas.forEach(l => {
      if (l === 'BEGIN:VEVENT') { ev = {}; return; }
      if (l === 'END:VEVENT') { if (ev) evs.push(ev); ev = null; return; }
      if (!ev) return;
      const i = l.indexOf(':');
      if (i < 0) return;
      const chave = l.slice(0, i), valor = l.slice(i + 1);
      const nome = chave.split(';')[0].toUpperCase();
      if (nome === 'UID') ev.uid = valor.trim();
      else if (nome === 'SUMMARY') ev.titulo = des(valor);
      else if (nome === 'DESCRIPTION') ev.descricao = des(valor);
      else if (nome === 'CATEGORIES') ev.curso = des(valor);
      else if (nome === 'URL') ev.link = valor.trim();
      else if (nome === 'DTSTART' || nome === 'DTEND') ev[nome === 'DTSTART' ? 'ini' : 'fimRaw'] = Estudos.dataIcal(valor.trim());
    });
    return evs.filter(e => e.ini && e.titulo).map(e => ({
      uid: e.uid || e.titulo + '|' + e.ini.data + e.ini.hora,
      titulo: e.titulo, data: e.ini.data, hora: e.ini.hora, fim: e.fimRaw ? e.fimRaw.hora : '',
      descricao: (e.descricao || '').slice(0, 500), curso: e.curso || '', link: e.link || '',
      tipo: Estudos.tipoEvento(e.titulo + ' ' + (e.descricao || ''))
    }));
  },
  /** 20250310T235900Z (UTC → Brasília, −3h) · 20250310T190000 (já local) · 20250310 (dia inteiro). */
  dataIcal(v) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
    if (!m) return null;
    let data = m[1] + '-' + m[2] + '-' + m[3];
    if (m[4] === undefined) return { data, hora: '' };
    let min = Number(m[4]) * 60 + Number(m[5]);
    if (m[7]) { min -= 180; if (min < 0) { min += 1440; data = U.addDays(data, -1); } }
    return { data, hora: U.fmtMin(min).padStart(5, '0') };
  },
  tipoEvento(t) {
    const s = U.fold(t);
    if (/\b(prova|exame|avaliacao|av ?[1-4]|ap ?[1-4]|np ?[1-4]|teste|quiz|questionario|simulado|recuperacao)\b/.test(s)) return 'prova';
    if (/\b(entrega|enviar|envio|tarefa|atividade|trabalho|portfolio|forum|due|vence|prazo|fecha|closes|deve ser)\b/.test(s)) return 'entrega';
    if (/\b(aula|webconferencia|webaula|live|encontro|tutoria)\b/.test(s)) return 'aula';
    return 'evento';
  },
  /** Curso do Moodle (CATEGORIES ou o texto do evento) → disciplina, pelo campo Moodle ou pelo nome. */
  casarDisciplina(curso, texto, disciplinas) {
    const c = U.fold(curso), t = U.fold(texto || '');
    const ds = (disciplinas || []).filter(d => d.Status !== 'concluida');
    const por = d => [d.Moodle, d.Nome].filter(Boolean).map(U.fold).filter(x => x.length >= 3);
    return ds.find(d => por(d).some(x => c && (c === x || c.indexOf(x) >= 0 || x.indexOf(c) >= 0)))
      || ds.find(d => por(d).some(x => t.indexOf(x) >= 0)) || null;
  },

  // ── flashcards ──────────────────────────────────────────────
  /** resp: 0 errei · 1 difícil · 2 bom · 3 fácil. Devolve os campos novos do cartão. */
  revisar(c, resp, hoje) {
    let ef = U.num(c.Facilidade) || 2.5, rep = U.num(c.Repeticoes), iv = U.num(c.Intervalo);
    const r = U.clamp(Math.round(U.num(resp)), 0, 3);
    if (r === 0) { rep = 0; iv = 1; ef = Math.max(1.3, ef - 0.2); }
    else {
      if (r === 1) { iv = Math.max(1, Math.round((iv || 1) * 1.2)); ef = Math.max(1.3, ef - 0.15); }
      else {
        iv = rep === 0 ? (r === 3 ? 3 : 1) : rep === 1 ? (r === 3 ? 6 : 3) : Math.round(iv * ef * (r === 3 ? 1.3 : 1));
        if (r === 3) ef += 0.15;
      }
      rep += 1;
    }
    iv = U.clamp(iv, 1, 365);
    return { Facilidade: Math.round(ef * 100) / 100, Repeticoes: rep, Intervalo: iv, Ultima: hoje, Proxima: U.addDays(hoje, iv) };
  },
  vencidos(cartoes, hoje) { return (cartoes || []).filter(c => !c.Proxima || c.Proxima <= hoje); },

  // ── semana de estudo ────────────────────────────────────────
  /**
   * Horário típico de trabalho por dia da semana a partir das últimas semanas do ponto.
   * regs: [{Data, Tipo, Marcacoes}] · semanaMin: jornada contratual [dom..sáb] (dia sem jornada = folga).
   * → [dom..sáb] de {ini, fim} em minutos desde 00:00 do dia em que o turno começa (fim > 1440 = vira a noite) ou null.
   */
  turnos(regs, semanaMin, hoje) {
    // as 6 semanas até a última batida (ponto atrasado uns dias ainda vale; mais de 4 meses, não)
    const validos = (regs || []).filter(r => r.Data && r.Data <= hoje && (!r.Tipo || r.Tipo === 'normal') && Payroll.parseMarcacoes(r.Marcacoes).length >= 2);
    const ultima = validos.reduce((m, r) => (r.Data > m ? r.Data : m), '');
    if (!ultima || ultima < U.addDays(hoje, -120)) return [null, null, null, null, null, null, null];
    const desde = U.addDays(ultima, -42), porDia = [[], [], [], [], [], [], []];
    validos.forEach(r => {
      if (r.Data < desde) return;
      const m = Payroll.parseMarcacoes(r.Marcacoes);
      if (m.length < 2) return;
      // cada batida depois da anterior (o turno da noite passa da meia-noite)
      const abs = []; let base = 0;
      m.forEach((v, i) => { if (i && v + base < abs[i - 1]) base += 1440; abs.push(v + base); });
      porDia[U.weekday(r.Data)].push({ ini: abs[0], fim: abs[abs.length - 1] });
    });
    const mediana = xs => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
    return porDia.map((xs, d) => {
      if (semanaMin && !U.num(semanaMin[d]) && xs.length < 2) return null;
      if (!xs.length) return null;
      return { ini: mediana(xs.map(x => x.ini)), fim: mediana(xs.map(x => x.fim)), vezes: xs.length };
    });
  },
  /** "seg,qua" ou "1,3" → [1, 3]. */
  diasDe(txt) {
    return String(txt || '').split(/[\s,;/]+/).map(s => {
      const f = U.fold(s).slice(0, 3);
      const i = DIAS_SEMANA.indexOf(f);
      return i >= 0 ? i : /^[0-6]$/.test(f) ? Number(f) : null;
    }).filter(v => v !== null);
  },

  /**
   * ctx: { hoje, dias (7), turnos (de turnos()), aulas: [{Dias, HoraIni, HoraFim, Nome}], itens: prioridades(),
   *        cfg (ESTUDO_PADRAO), feitoMin: {data: minutos já estudados} }
   * → { dias: [{data, dia, livreMin, ocupado: [{ini, fim, oque}], blocos: [{ini, fim, titulo, motivo, ref}]}], metaMin, planejadoMin }
   */
  plano(ctx) {
    const cfg = Object.assign({}, ESTUDO_PADRAO, ctx.cfg || {});
    const hoje = ctx.hoje, nd = ctx.dias || 7;
    const turnos = ctx.turnos || [];
    // linha do tempo em minutos desde 00:00 de hoje (um dia antes para o turno da noite de ontem)
    const ocupado = [];
    for (let k = -1; k <= nd; k++) {
      const data = U.addDays(hoje, k), off = k * 1440, t = turnos[U.weekday(data)];
      if (t) {
        ocupado.push({ ini: off + t.ini - cfg.trajetoMin, fim: off + t.fim + cfg.trajetoMin / 2, oque: 'trabalho' });
        // saiu de manhã cedo (turno da noite): dorme depois de chegar
        if (t.fim > 1440 || t.fim % 1440 <= 10 * 60) ocupado.push({ ini: off + t.fim + cfg.trajetoMin / 2, fim: off + t.fim + cfg.trajetoMin / 2 + cfg.sonoMin, oque: 'sono' });
      }
      (ctx.aulas || []).forEach(a => {
        const hi = U.hm(a.HoraIni), hf = U.hm(a.HoraFim);
        if (hi === null || hf === null || Estudos.diasDe(a.Dias).indexOf(U.weekday(data)) < 0) return;
        ocupado.push({ ini: off + hi - 15, fim: off + (hf > hi ? hf : hf + 1440) + 15, oque: 'aula: ' + a.Nome });
      });
    }
    // sono da noite nos dias sem turno da noite antes
    for (let k = 0; k <= nd; k++) {
      const off = k * 1440;
      const dormiuDepoisDoTurno = ocupado.some(o => o.oque === 'sono' && o.ini >= off - 360 && o.ini < off + 12 * 60);
      if (!dormiuDepoisDoTurno) ocupado.push({ ini: off - (1440 - cfg.dormeMin), fim: off + cfg.acordaMin, oque: 'sono' });
    }
    const livres = (dIni, dFim) => {
      let janelas = [{ ini: dIni, fim: dFim }];
      ocupado.forEach(o => {
        janelas = [].concat(...janelas.map(j => (o.fim <= j.ini || o.ini >= j.fim ? [j] : [{ ini: j.ini, fim: o.ini }, { ini: o.fim, fim: j.fim }].filter(x => x.fim - x.ini >= 15))));
      });
      return janelas;
    };
    const itens = (ctx.itens || []).map(i => Object.assign({ usado: 0 }, i));
    const feito = ctx.feitoMin || {};
    const meta = cfg.metaSemanaMin;
    const dias = [];
    let planejado = 0;
    for (let k = 0; k < nd; k++) {
      const data = U.addDays(hoje, k), off = k * 1440;
      const jan = livres(off + cfg.inicioJanela, off + cfg.fimJanela).map(j => ({ ini: Math.max(j.ini, k === 0 && ctx.agoraMin !== undefined ? ctx.agoraMin : j.ini), fim: j.fim })).filter(j => j.fim - j.ini >= 15);
      const livreMin = jan.reduce((s, j) => s + (j.fim - j.ini), 0);
      dias.push({ data, dia: DIAS_SEMANA[U.weekday(data)], livreMin, janelas: jan.map(j => ({ ini: j.ini - off, fim: j.fim - off })), blocos: [], feitoMin: U.num(feito[data]) });
    }
    // distribui os blocos pelos dias com tempo livre, o mais espalhado possível
    const falta = () => meta - planejado - dias.reduce((s, d) => s + d.feitoMin, 0);
    let rodada = 0;
    while (falta() > 0 && rodada < cfg.maxBlocosDia) {
      const candidatos = dias.filter(d => d.blocos.length === rodada);
      let pos = false;
      for (const d of candidatos) {
        if (falta() <= 0) break;
        const off = (dias.indexOf(d)) * 1440;
        // primeira janela (da mais longa para a mais curta) que cabe um bloco e não encosta noutro
        const jan = d.janelas.slice().sort((a, b) => (b.fim - b.ini) - (a.fim - a.ini));
        let achou = null;
        for (const j of jan) {
          let ini = Math.ceil(j.ini / 30) * 30;
          d.blocos.forEach(b => { if (ini < b.fim + 30 && ini + cfg.blocoMin > b.ini - 30) ini = Math.ceil((b.fim + 30) / 30) * 30; });
          if (ini + cfg.blocoMin <= j.fim) { achou = ini; break; }
        }
        if (achou === null) continue;
        const item = Estudos.escolher(itens, d.data, hoje);
        d.blocos.push({ ini: achou, fim: achou + cfg.blocoMin, titulo: item ? item.titulo : 'Estudo livre', motivo: item ? item.motivo : '', ref: item ? item.ref : '' });
        void off;
        planejado += cfg.blocoMin;
        pos = true;
      }
      if (!pos && rodada > 0) break;
      rodada++;
    }
    dias.forEach(d => d.blocos.sort((a, b) => a.ini - b.ini));
    return { dias, metaMin: meta, planejadoMin: planejado, feitoMin: dias.reduce((s, d) => s + d.feitoMin, 0), turnos: turnos.map(t => t && { ini: U.fmtMin(t.ini % 1440).padStart(5, '0'), fim: U.fmtMin(t.fim % 1440).padStart(5, '0'), vira: t.fim > 1440 }) };
  },
  /** Maior peso que ainda vale nesse dia; cada uso reduz o peso para revezar os assuntos. */
  escolher(itens, data, hoje) {
    let melhor = null, mp = 0;
    itens.forEach(i => {
      if (i.ate && data > i.ate) return;
      const perto = i.ate ? 1 + 3 / Math.max(1, U.diffDays(data, i.ate) + 1) : 1;
      const p = i.peso * perto / Math.pow(2, i.usado);
      if (p > mp) { mp = p; melhor = i; }
    });
    if (melhor) melhor.usado++;
    void hoje;
    return melhor;
  },

  /**
   * O que estudar primeiro. ctx: { hoje, disciplinas (com .media e .freq), eventos, cartoes, cursos }
   * → [{titulo, motivo, peso, ate?, ref, nivel}] do mais urgente para o menos.
   */
  prioridades(ctx) {
    const hoje = ctx.hoje, out = [];
    const nomeD = id => { const d = (ctx.disciplinas || []).find(x => x.ID === id); return d ? d.Nome : ''; };
    (ctx.eventos || []).filter(e => !e.Feito && e.Data >= hoje && e.Data <= U.addDays(hoje, 14) && (e.Tipo === 'prova' || e.Tipo === 'entrega')).forEach(e => {
      const dias = U.diffDays(hoje, e.Data);
      const prova = e.Tipo === 'prova';
      out.push({ titulo: (prova ? 'Estudar para: ' : 'Fazer: ') + e.Titulo, motivo: (prova ? 'prova' : 'entrega') + (dias === 0 ? ' hoje' : dias === 1 ? ' amanhã' : ' em ' + dias + ' dias') + (nomeD(e.DisciplinaID) ? ' · ' + nomeD(e.DisciplinaID) : ''), peso: (prova ? 9 : 7) / Math.max(1, dias / 2), ate: e.Data, ref: 'ev:' + e.ID, nivel: dias <= 2 ? 'alerta' : 'aviso' });
    });
    (ctx.disciplinas || []).filter(d => d.Status !== 'concluida').forEach(d => {
      const m = d.media || {};
      if (m.situacao === 'atencao' || m.situacao === 'impossivel' || m.situacao === 'abaixo') {
        out.push({ titulo: 'Reforçar ' + d.Nome, motivo: m.situacao === 'impossivel' ? 'não dá mais para passar só com as notas que faltam: veja a recuperação' : m.situacao === 'abaixo' ? 'média ' + U.round2(m.media) + ' abaixo de ' + m.minimo : 'precisa de ' + m.precisa + ' no que falta (média hoje ' + m.media + ')', peso: m.situacao === 'atencao' ? 5 : 4, ref: 'disc:' + d.ID, nivel: 'aviso' });
      }
      const f = d.freq || {};
      if (f.status === 'atencao' || f.status === 'estourou') out.push({ titulo: 'Não faltar em ' + d.Nome, motivo: f.status === 'estourou' ? 'passou do limite de faltas (' + f.faltas + '/' + f.limite + ')' : 'restam ' + f.restam + ' falta(s) de ' + f.limite, peso: 0, ref: 'freq:' + d.ID, nivel: f.status === 'estourou' ? 'alerta' : 'aviso' });
    });
    const venc = Estudos.vencidos(ctx.cartoes, hoje).length;
    if (venc) out.push({ titulo: 'Revisar flashcards (' + venc + ')', motivo: 'revisão no dia certo fixa o que você estudou', peso: 3 + Math.min(3, venc / 15), ref: 'cartoes', nivel: 'dica' });
    (ctx.cursos || []).filter(c => c.Status !== 'concluido' && c.Prazo && U.num(c.HorasTotal) > 0).forEach(c => {
      const dias = Math.max(1, U.diffDays(hoje, c.Prazo)), resta = Math.max(0, U.num(c.HorasTotal) - U.num(c.HorasFeitas));
      if (!resta) return;
      const porSemana = resta / dias * 7;
      out.push({ titulo: 'Curso: ' + c.Nome, motivo: U.round2(resta) + ' h até ' + c.Prazo.split('-').reverse().join('/') + ' (' + (Math.round(porSemana * 10) / 10) + ' h/semana)', peso: Math.min(6, 1 + porSemana / 2), ate: c.Prazo, ref: 'curso:' + c.ID, nivel: porSemana > 6 ? 'aviso' : 'dica' });
    });
    // sem nada urgente: as disciplinas em curso entram com peso baixo, para o plano ter assunto
    (ctx.disciplinas || []).filter(d => d.Status !== 'concluida').forEach(d => {
      if (!out.some(o => o.ref === 'disc:' + d.ID)) out.push({ titulo: 'Rever a matéria de ' + d.Nome, motivo: 'manter em dia', peso: 1, ref: 'disc:' + d.ID, nivel: 'dica', fundo: true });
    });
    return out.filter(o => o.peso > 0 || o.nivel !== 'dica').sort((a, b) => b.peso - a.peso);
  },

  /** Texto colado (boletim, e-mail do Moodle) → [{disciplina, avaliacao, nota, max}] sem IA. */
  lerNotasTexto(texto, disciplinas) {
    const out = [];
    let atual = null;
    String(texto || '').split(/\r?\n/).forEach(l => {
      const linha = l.trim();
      if (!linha) return;
      const d = Estudos.casarDisciplina('', linha, disciplinas);
      if (d) atual = d;
      const m = /^(.*?)[\s:;=\-–|]+(\d{1,3}(?:[.,]\d{1,2})?)(?:\s*(?:\/|de)\s*(\d{1,3}(?:[.,]\d{1,2})?))?\s*$/.exec(linha);
      if (!m || !atual) return;
      let nome = m[1].trim();
      if (d && U.fold(nome).indexOf(U.fold(d.Nome)) >= 0) nome = nome.replace(new RegExp(d.Nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '').replace(/^[\s:;\-–|]+|[\s:;\-–|]+$/g, '');
      const nota = U.num(String(m[2]).replace(',', '.')), max = m[3] ? U.num(String(m[3]).replace(',', '.')) : (U.num(String(m[2]).replace(',', '.')) > 10 ? 100 : 10);
      if (nota > max) return;
      out.push({ disciplinaId: atual.ID, disciplina: atual.Nome, avaliacao: nome || 'Nota', nota, max });
    });
    return out;
  }
};
