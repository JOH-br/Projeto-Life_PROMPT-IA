/**
 * 94_Servidor.js — serviços do Google usados pelo núcleo (só roda no servidor):
 *   Http        busca na internet (UrlFetchApp.fetchAll, em paralelo)
 *   Kv          cache de até 6 h (CacheService) para cotações, notícias e indicadores
 *   Rotina      gatilho diário (19h): foto da carteira, alertas de mercado, recorrências; e-mail opcional
 *   Calendario  próximos eventos do Google Agenda (para a tela Agenda) e criação de eventos
 *   Arquivos    anexos dos documentos no Drive
 *   Matinal     resumo do dia por e-mail/Telegram (gatilho de manhã)
 *   Telegram    bot pessoal (gatilho a cada N minutos busca as mensagens)
 */
const Http = {
  getAll(urls) {
    if (!urls.length) return [];
    const reqs = urls.map(u => ({ url: u, muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (Life; Apps Script)', 'Accept': 'application/json, text/xml, */*' } }));
    let res;
    try { res = UrlFetchApp.fetchAll(reqs); } catch (e) { return urls.map(() => ({ code: 0, text: String(e && e.message || e) })); }
    return res.map(r => ({ code: r.getResponseCode(), text: r.getContentText() }));
  }
};

const Kv = {
  get(k) {
    try { const v = CacheService.getScriptCache().get(Kv.chave(k)); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  },
  put(k, v, seg) {
    try {
      const s = JSON.stringify(v);
      if (s.length < 95000) CacheService.getScriptCache().put(Kv.chave(k), s, Math.min(21600, seg || 600));
    } catch (e) { /* cache é só otimização */ }
  },
  chave(k) { return String(k).length > 200 ? Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, k)) : String(k); }
};

const Calendario = {
  eventos(hoje, dias) {
    const ini = new Date(hoje + 'T00:00:00');
    const fim = new Date(ini.getTime() + dias * 864e5);
    const tz = Session.getScriptTimeZone();
    return CalendarApp.getDefaultCalendar().getEvents(ini, fim).slice(0, 60).map(e => ({
      data: Utilities.formatDate(e.getStartTime(), tz, 'yyyy-MM-dd'),
      hora: e.isAllDayEvent() ? '' : Utilities.formatDate(e.getStartTime(), tz, 'HH:mm'),
      titulo: e.getTitle(), detalhe: e.getLocation() || ''
    }));
  },
  /** Cria o evento no Google Agenda padrão (com hora: duração e lembrete; sem hora: dia inteiro). */
  criar(p) {
    const cal = CalendarApp.getDefaultCalendar();
    let ev;
    if (p.hora) {
      const ini = new Date(p.data + 'T' + p.hora + ':00');
      ev = cal.createEvent(p.titulo, ini, new Date(ini.getTime() + (p.duracaoMin || 60) * 60000), { description: p.descricao || '' });
      if (p.lembreteMin > 0) { ev.removeAllReminders(); ev.addPopupReminder(p.lembreteMin); }
    } else {
      ev = cal.createAllDayEvent(p.titulo, new Date(p.data + 'T00:00:00'), { description: p.descricao || '' });
    }
    return { id: ev.getId(), titulo: p.titulo, data: p.data, hora: p.hora || '' };
  }
};

/** Anexos dos documentos: pasta "Life · anexos" no seu Drive. */
const Arquivos = {
  pasta() {
    const props = PropertiesService.getScriptProperties();
    const id = props.getProperty('LIFE_PASTA_ANEXOS');
    if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* recria */ } }
    const f = DriveApp.createFolder('Life · anexos');
    props.setProperty('LIFE_PASTA_ANEXOS', f.getId());
    return f;
  },
  salvar(p) {
    const blob = Utilities.newBlob(Utilities.base64Decode(p.base64), p.mime || 'application/octet-stream', p.nome || 'anexo');
    const f = Arquivos.pasta().createFile(blob);
    return { id: f.getId(), url: f.getUrl() };
  },
  lixeira(id) { DriveApp.getFileById(id).setTrashed(true); }
};

/** Resumo matinal: gatilho diário que manda o seu dia por e-mail (e/ou Telegram). */
const Matinal = {
  HANDLER: 'resumoMatinalLife',
  status() {
    const ts = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === Matinal.HANDLER);
    return { disponivel: true, instalada: ts.length > 0, hora: Db.cfg('matinalHora', 7), email: Db.cfg('matinalEmail', true) !== false, telegram: !!Db.cfg('matinalTelegram', false), ultima: Db.cfg('matinalUltima', '') };
  },
  instalar(p) {
    p = p || {};
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === Matinal.HANDLER).forEach(t => ScriptApp.deleteTrigger(t));
    if (p.desligar) return Matinal.status();
    const hora = Math.max(0, Math.min(23, Number(p.hora) || 7));
    ScriptApp.newTrigger(Matinal.HANDLER).timeBased().everyDays(1).atHour(hora).inTimezone('America/Sao_Paulo').create();
    Db.setCfg('matinalHora', hora);
    Db.setCfg('matinalEmail', p.email !== false);
    Db.setCfg('matinalTelegram', !!p.telegram);
    return Matinal.status();
  }
};

function resumoMatinalLife() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    const r = Svc.resumoMatinal();
    Db.setCfg('matinalUltima', Db.now());
    Db.flush();
    if (Db.sujo()) subirVersaoDados_();
    if (Db.cfg('matinalEmail', true) !== false) MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: r.assunto, htmlBody: r.html, body: r.texto });
    if (Db.cfg('matinalTelegram', false) && Telegram.token()) Telegram.enviar(r.texto);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Bot do Telegram (sem webhook: o app publicado é só seu, então um gatilho busca as mensagens a cada N minutos).
 * O token fica nas propriedades do script (nunca na planilha). Só o chat vinculado com /start CÓDIGO é atendido.
 */
const Telegram = {
  HANDLER: 'telegramLife',
  props() { return PropertiesService.getScriptProperties(); },
  token() { return Telegram.props().getProperty('TELEGRAM_TOKEN'); },
  gatilhos() { return ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === Telegram.HANDLER); },
  status() {
    return {
      disponivel: true, configurado: !!Telegram.token(), bot: Db.cfg('telegramBot', ''), vinculado: !!Db.cfg('telegramChat', ''),
      codigo: Db.cfg('telegramChat', '') ? '' : Db.cfg('telegramCodigo', ''), intervalo: Db.cfg('telegramIntervalo', 5), ativo: Telegram.gatilhos().length > 0
    };
  },
  chamar(metodo, payload, token) {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + (token || Telegram.token()) + '/' + metodo, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(payload || {})
    });
    const j = JSON.parse(res.getContentText() || '{}');
    if (!j.ok) throw new Error('Telegram: ' + (j.description || res.getResponseCode()));
    return j.result;
  },
  configurar(p) {
    p = p || {};
    Telegram.gatilhos().forEach(t => ScriptApp.deleteTrigger(t));
    if (p.desligar) return Telegram.status();
    if (p.token) {
      const tk = String(p.token).trim();
      const me = Telegram.chamar('getMe', {}, tk);
      Telegram.props().setProperty('TELEGRAM_TOKEN', tk);
      Telegram.props().deleteProperty('TELEGRAM_OFFSET');
      Db.setCfg('telegramBot', me.username || '');
      Db.setCfg('telegramChat', '');
    }
    if (!Telegram.token()) throw new Error('Cole o token do bot (o @BotFather entrega ao criar o bot).');
    if (p.desvincular) Db.setCfg('telegramChat', '');
    if (!Db.cfg('telegramChat', '')) Db.setCfg('telegramCodigo', Math.random().toString(36).slice(2, 8).toUpperCase());
    const iv = [1, 5, 10, 15, 30].indexOf(Number(p.intervalo)) >= 0 ? Number(p.intervalo) : Db.cfg('telegramIntervalo', 5);
    ScriptApp.newTrigger(Telegram.HANDLER).timeBased().everyMinutes(iv).create();
    Db.setCfg('telegramIntervalo', iv);
    return Telegram.status();
  },
  enviar(texto, chat) {
    chat = chat || Db.cfg('telegramChat', '');
    if (!chat || !Telegram.token()) return;
    const t = String(texto || '');
    for (let i = 0; i < t.length; i += 3900) Telegram.chamar('sendMessage', { chat_id: chat, text: t.slice(i, i + 3900), disable_web_page_preview: true });
  },
  testar() {
    if (!Db.cfg('telegramChat', '')) throw new Error('Vincule primeiro: mande /start ' + Db.cfg('telegramCodigo', '') + ' para o bot.');
    Telegram.enviar('Life conectado. Mande /ajuda para ver o que eu faço.');
    return Telegram.status();
  },
  processar() {
    const props = Telegram.props();
    let offset = Number(props.getProperty('TELEGRAM_OFFSET') || 0);
    const ups = Telegram.chamar('getUpdates', { offset, timeout: 0, allowed_updates: ['message'] }) || [];
    ups.forEach(u => {
      offset = u.update_id + 1;
      props.setProperty('TELEGRAM_OFFSET', String(offset));
      const m = u.message;
      if (!m || !m.text) return;
      try { Telegram.responder(m); } catch (e) { try { Telegram.enviar('Não deu: ' + e.message, m.chat.id); } catch (e2) { /* */ } }
    });
  },
  responder(m) {
    const chat = String(m.chat.id), dono = String(Db.cfg('telegramChat', ''));
    const c = Bot.comando(m.text);
    if (!dono) {
      const cod = String(Db.cfg('telegramCodigo', ''));
      if (c.cmd === 'start' && cod && c.args.toUpperCase() === cod) {
        Db.setCfg('telegramChat', chat);
        Db.setCfg('telegramCodigo', '');
        return Telegram.enviar('Vinculado! A partir de agora é só me mandar mensagens. /ajuda mostra os comandos.', chat);
      }
      return Telegram.enviar('Para vincular, mande /start seguido do código que aparece no Life (Assistente → Telegram).', chat);
    }
    if (chat !== dono) return;   // ninguém além de você
    const AJUDA = 'Comandos:\n/resumo — o seu dia\n/saldo — saldo e próximas contas\n/contas — contas dos próximos 7 dias\n/tarefas — tarefas de hoje\n\nOu escreva como no app: "gastei 35 no uber", "paguei a luz", "dormi 7h", "comprar leite". Perguntas vão para a IA (se ligada).';
    if (c.cmd === 'start' || c.cmd === 'ajuda' || c.cmd === 'help') return Telegram.enviar(AJUDA, chat);
    if (c.cmd === 'resumo') return Telegram.enviar(Svc.resumoMatinal().texto, chat);
    if (c.cmd === 'saldo' || c.cmd === 'contas') {
      const s = Svc.saldoAtual();
      const hoje = Db.today();
      const prox = Svc.contasEnriquecidas().filter(k => k.status !== 'paga' && k.Vencimento <= U.addDays(hoje, 7));
      return Telegram.enviar((c.cmd === 'saldo' ? 'Saldo: ' + U.brl(s.valor) + '\n\n' : '') + (prox.length ? 'Contas até ' + Insights.dataBr(U.addDays(hoje, 7)) + ':\n' + prox.map(k => '• ' + k.Descricao + ' ' + U.brl(k.restante) + ' (' + (k.status === 'vencida' ? 'vencida' : Insights.dataBr(k.Vencimento)) + ')').join('\n') : 'Nenhuma conta nos próximos 7 dias.'), chat);
    }
    if (c.cmd === 'tarefas') {
      const ts = Db.all('LIFE_Itens').filter(i => i.Modulo === 'tarefas' && !i.Feito && i.Data && i.Data <= Db.today());
      return Telegram.enviar(ts.length ? ts.map(t => '• ' + t.Titulo).join('\n') : 'Nenhuma tarefa para hoje.', chat);
    }
    if (c.cmd) return Telegram.enviar('Comando desconhecido. ' + AJUDA, chat);
    const r = Svc.executarComando({ texto: c.texto });
    if (r && r.entendeu) return Telegram.enviar((r.ok === false ? '' : '✓ ') + (r.resumo || 'Feito.'), chat);
    if (Ai.chave()) return Telegram.enviar(Ai.perguntar(c.texto).resposta, chat);
    return Telegram.enviar('Não entendi. ' + AJUDA, chat);
  }
};

function telegramLife() {
  if (!Telegram.token()) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    Telegram.processar();
    Db.flush();
    if (Db.sujo()) subirVersaoDados_();
  } finally {
    lock.releaseLock();
  }
}

const Rotina = {
  HANDLER: 'rotinaDiariaLife',
  status() {
    const ts = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === Rotina.HANDLER);
    return { disponivel: true, instalada: ts.length > 0, hora: Db.cfg('rotinaHora', 19), email: !!Db.cfg('rotinaEmail', false), ultima: Db.cfg('rotinaUltima', null) };
  },
  instalar(p) {
    p = p || {};
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === Rotina.HANDLER).forEach(t => ScriptApp.deleteTrigger(t));
    if (p.desligar) { Db.setCfg('rotinaEmail', false); return Rotina.status(); }
    const hora = Math.max(0, Math.min(23, Number(p.hora) || 19));
    ScriptApp.newTrigger(Rotina.HANDLER).timeBased().everyDays(1).atHour(hora).inTimezone('America/Sao_Paulo').create();
    Db.setCfg('rotinaHora', hora);
    Db.setCfg('rotinaEmail', !!p.email);
    return Rotina.status();
  }
};

/** Executada pelo gatilho diário. */
function rotinaDiariaLife() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    const r = Svc.rotinaDiaria();
    try { Sync.limparLapides(); } catch (e) { /* não derruba a rotina */ }
    Db.flush();
    if (Db.sujo()) subirVersaoDados_();   // telas abertas pegam a foto e os alertas novos
    if (Db.cfg('rotinaEmail', false)) enviarResumoDiario_(r);
  } finally {
    lock.releaseLock();
  }
}

function enviarResumoDiario_(r) {
  const p = Svc.painel();
  const alertas = Db.all('MKT_Alertas').filter(a => !a.Lido && String(a.DataHora).slice(0, 10) === Db.today());
  const linhas = [];
  if (r.carteira && r.carteira.total) linhas.push('<b>Carteira:</b> ' + U.brl(r.carteira.total) + ' (hoje ' + (r.carteira.dia >= 0 ? '+' : '') + U.brl(r.carteira.dia) + ' · resultado ' + U.brl(r.carteira.resultado) + ')');
  alertas.forEach(a => linhas.push((a.Nivel === 'critico' ? '🔴 ' : a.Nivel === 'boa' ? '🟢 ' : '🟡 ') + '<b>' + a.Titulo + '</b> — ' + a.Texto));
  p.insights.filter(i => i.nivel === 'alerta' || i.nivel === 'aviso').forEach(i => linhas.push('⚠️ <b>' + i.titulo + '</b> — ' + i.texto));
  if (!linhas.length) return;
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: 'Life · resumo de ' + Db.today().split('-').reverse().join('/'),
    htmlBody: '<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5">' + linhas.map(l => '<p>' + l + '</p>').join('') + '<p style="color:#888">Enviado pela rotina diária do Life.</p></div>'
  });
}
