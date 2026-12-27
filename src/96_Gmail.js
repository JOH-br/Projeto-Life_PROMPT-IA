/**
 * 96_Gmail.js — só no servidor (Apps Script). Sem custo e só leitura:
 *
 *   GmailLife      lê os e-mails de compra/Pix/transferência dos bancos → entrada do banco (para conferir)
 *                  e os e-mails de nota do Moodle → "Conferir notas" em Estudos. Nunca apaga nem marca e-mail.
 *   PastaExtratos  pasta "Life · extratos" no seu Drive: OFX/CSV colocado lá é importado sozinho
 *                  (o repetido fica de fora) e o arquivo vai para "importados".
 *
 * Os dois rodam na rotina diária e quando você toca em "Ler agora". Ligue cada um em Financeiro → Do banco.
 * Permissão: gmail.readonly (o Google pede para autorizar na primeira implantação depois desta versão).
 */
const GmailLife = {
  BUSCA_BANCOS: 'newer_than:4d -in:spam -in:trash ("compra aprovada" OR "compra realizada" OR "compra no cartão" OR pix OR "transferência" OR "você recebeu" OR "pagamento realizado" OR "pagamento efetuado" OR "débito em conta")',
  BUSCA_MOODLE: 'newer_than:10d -in:spam (from:moodle OR subject:moodle) (nota OR notas OR avaliação OR feedback OR grade OR corrigid)',

  /** Mensagens novas da busca (cada e-mail é lido uma vez só). */
  mensagens(tipo, busca, max) {
    const chave = 'gmailVistos:' + tipo;
    const vistos = Db.cfg(chave, []) || [];
    const ja = {};
    vistos.forEach(v => { ja[v] = true; });
    const tz = Session.getScriptTimeZone();
    const out = [];
    GmailApp.search(busca, 0, max || 25).forEach(th => th.getMessages().forEach(m => {
      const id = m.getId();
      if (ja[id]) return;
      ja[id] = true; vistos.push(id);
      out.push({
        texto: (m.getSubject() || '') + '\n' + String(m.getPlainBody() || '').replace(/\n{3,}/g, '\n\n').slice(0, 3000),
        app: String(m.getFrom() || '').replace(/^.*<|>.*$/g, '').split('@').pop(),
        quando: Utilities.formatDate(m.getDate(), tz, 'yyyy-MM-dd HH:mm')
      });
    }));
    Db.setCfg(chave, vistos.slice(-1500));
    return out;
  },

  ler() {
    const r = { em: Db.now() };
    if (Db.cfg('gmailBancos', false)) {
      const ms = GmailLife.mensagens('bancos', Db.cfg('gmailBuscaBancos', '') || GmailLife.BUSCA_BANCOS, 30);
      // e-mail costuma trazer o aviso no começo; o resto (rodapé, propaganda) não entra na leitura
      r.bancos = Svc.receberAvisos({ mensagens: ms.map(m => ({ origem: 'email', app: m.app, quando: m.quando, texto: m.texto.slice(0, 900) })) });
      r.bancos.lidos = ms.length;
    }
    if (Db.cfg('gmailMoodle', false)) {
      const ms = GmailLife.mensagens('moodle', Db.cfg('gmailBuscaMoodle', '') || GmailLife.BUSCA_MOODLE, 15);
      r.moodle = Svc.notasDeEmail({ textos: ms.map(m => m.texto) });
      r.moodle.lidos = ms.length;
    }
    Db.setCfg('gmailUltima', r);
    return r;
  }
};

const PastaExtratos = {
  pasta() {
    const props = PropertiesService.getScriptProperties();
    const id = props.getProperty('LIFE_PASTA_EXTRATOS');
    if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* recria */ } }
    const f = DriveApp.createFolder('Life · extratos');
    f.setDescription('Coloque aqui o OFX ou CSV do banco: o Life importa sozinho (o que já estiver lançado fica de fora).');
    props.setProperty('LIFE_PASTA_EXTRATOS', f.getId());
    return f;
  },
  sub(pasta, nome) { const it = pasta.getFoldersByName(nome); return it.hasNext() ? it.next() : pasta.createFolder(nome); },
  processar() {
    const pasta = PastaExtratos.pasta();
    const arquivos = [];
    const it = pasta.getFiles();
    while (it.hasNext() && arquivos.length < 10) {
      const f = it.next();
      const nome = f.getName();
      if (!/\.(ofx|csv|txt)$/i.test(nome) || /^⚠/.test(nome)) continue;
      let texto = f.getBlob().getDataAsString('UTF-8');
      if (texto.indexOf('\uFFFD') >= 0) texto = f.getBlob().getDataAsString('ISO-8859-1');
      try {
        const r = Svc.importarArquivoExtrato({ texto, nome });
        f.moveTo(PastaExtratos.sub(pasta, 'importados'));
        arquivos.push(Object.assign({ arquivo: nome }, r));
      } catch (e) {
        f.setName('⚠ ' + nome);   // não tenta de novo todo dia; tire o ⚠ do nome para tentar outra vez
        arquivos.push({ arquivo: nome, erro: e.message });
      }
    }
    const out = { em: Db.now(), arquivos, url: pasta.getUrl() };
    Db.setCfg('pastaUltima', out);
    const ok = arquivos.filter(a => !a.erro);
    if (ok.length) Svc.alertar('EXT', 'boa', 'Extrato importado da pasta', ok.map(a => a.arquivo + ': ' + (a.gastos + a.receitas + a.pagamentos + a.recebimentos) + ' lançamento(s), ' + a.repetidas + ' repetido(s)').join(' · '));
    arquivos.filter(a => a.erro).forEach(a => Svc.alertar('EXT', 'atencao', 'Não consegui ler ' + a.arquivo, a.erro));
    return out;
  },
  link() { return { url: PastaExtratos.pasta().getUrl() }; }
};

/** Rode uma vez no editor se o Google pedir para autorizar a leitura do Gmail. */
function autorizarGmailLife() {
  return 'Gmail autorizado: ' + GmailApp.getInboxUnreadCount() + ' não lidos na caixa de entrada.';
}
