package com.life.pessoal

import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

// Substitui a MainActivity que o `tauri android init` gera (o CI copia este arquivo por cima).
// A gerada desenha de ponta a ponta: o app ficava embaixo da barra de status e o teclado
// virtual cobria os campos. Aqui o conteúdo ganha margem das barras do sistema, do recorte
// da câmera e do teclado — a página encolhe quando o teclado abre.
// Também liga window.LifeAndroid (NotificacoesBanco.kt): os avisos do banco que chegaram por notificação.
class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    super.onCreate(savedInstanceState)
    val raiz = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(raiz) { v, insets ->
      val m = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      v.setPadding(m.left, m.top, m.right, m.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(PonteLife(this), "LifeAndroid")
  }
}
