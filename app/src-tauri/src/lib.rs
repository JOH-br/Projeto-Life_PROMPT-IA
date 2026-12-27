// O Life inteiro roda na tela (app/dist/index.html); o Rust só abre a janela e dá o SQLite.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("erro ao abrir o Life");
}
