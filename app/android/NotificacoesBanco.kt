package com.life.pessoal

import android.app.Activity
import android.app.Notification
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

// Lê as notificações dos apps de banco — só depois que você liga "Acesso a notificações" para o Life
// nas configurações do Android. Guarda o texto no próprio aparelho até o Life abrir; o app lê, mostra
// para conferir e você lança. Nada sai do celular por aqui e nenhum app de banco é tocado.
class NotificacoesBanco : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification) {
    val pacote = sbn.packageName ?: return
    if (pacote == packageName || IGNORAR.any { pacote.startsWith(it) }) return
    val extras = sbn.notification?.extras ?: return
    val titulo = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val texto = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
    val tudo = "$titulo $texto"
    if (!tudo.contains("R$")) return
    // app de banco conhecido, ou o nome do pacote diz que é banco/carteira
    val banco = BANCOS.any { pacote.startsWith(it) } || Regex("(?i)(bank|banco|banc|pay|wallet|carteira|credito|finan)").containsMatchIn(pacote)
    if (!banco) return
    guardar(this, JSONObject()
      .put("app", nomeApp(pacote))
      .put("pacote", pacote)
      .put("titulo", titulo)
      .put("texto", texto)
      .put("quando", sbn.postTime))
  }

  private fun nomeApp(pacote: String): String = try {
    packageManager.getApplicationLabel(packageManager.getApplicationInfo(pacote, 0)).toString()
  } catch (e: Exception) { pacote }

  companion object {
    private const val PREF = "life_banco"
    private const val FILA = "fila"
    val BANCOS = listOf(
      "com.nu.production", "com.itau", "br.com.itau", "br.com.intermedium", "com.bradesco", "br.com.bradesco",
      "com.santander", "br.com.santander", "br.com.gabba.Caixa", "br.gov.caixa", "com.c6bank", "br.com.bb",
      "com.picpay", "com.mercadopago", "br.com.uol.ps", "com.neon", "br.com.original", "com.btg", "br.com.sicredi",
      "br.com.sicoob", "com.next", "br.com.inter", "com.pagseguro", "br.com.will", "com.ame", "br.com.digio", "br.com.bancopan"
    )
    // conversas e redes sociais nunca entram (um "me manda um Pix de R$ 50" não é lançamento)
    val IGNORAR = listOf("com.whatsapp", "org.telegram", "com.instagram", "com.facebook", "com.google.android.gm", "com.android.mms", "com.google.android.apps.messaging", "com.samsung.android.messaging")

    @Synchronized fun guardar(ctx: Context, o: JSONObject) {
      val p = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE)
      val fila = JSONArray(p.getString(FILA, "[]"))
      fila.put(o)
      val nova = JSONArray()
      for (i in maxOf(0, fila.length() - 300) until fila.length()) nova.put(fila.get(i))
      p.edit().putString(FILA, nova.toString()).apply()
    }

    /** Entrega o que chegou e esvazia a fila. */
    @Synchronized fun pegar(ctx: Context): String {
      val p = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE)
      val s = p.getString(FILA, "[]") ?: "[]"
      p.edit().putString(FILA, "[]").apply()
      return s
    }
  }
}

/** window.LifeAndroid na página do app: pegar() as notificações guardadas, permitido(), abrirPermissao(). */
class PonteLife(private val act: Activity) {
  @JavascriptInterface fun pegar(): String = NotificacoesBanco.pegar(act)
  @JavascriptInterface fun permitido(): Boolean = NotificationManagerCompat.getEnabledListenerPackages(act).contains(act.packageName)
  @JavascriptInterface fun abrirPermissao() {
    act.runOnUiThread { act.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
  }
}
