pub mod commands;
pub mod db;
pub mod importer;
pub mod mcp;
pub mod models;
pub mod seed;
pub mod server;
pub mod sql_guard;
pub mod validation;

pub use db::WeftEngine;

pub fn run() {
    let engine = WeftEngine::from_env().unwrap_or_else(|err| {
        panic!("Weft failed to initialise DuckDB engine: {err}");
    });

    let server_engine = engine.clone();

    let result = tauri::Builder::default()
        .manage(engine)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(move |_app| {
            let bg_engine = server_engine.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = server::serve(bg_engine).await {
                    log::error!("Embedded Weft HTTP/MCP server exited: {err}");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::weft_get_server_info,
            commands::weft_get_workspace,
            commands::weft_load_demo_workspace,
            commands::weft_reset_workspace,
            commands::weft_export_workspace_bundle,
            commands::weft_import_workspace_bundle,
            commands::weft_create_tracker,
            commands::weft_update_tracker,
            commands::weft_delete_tracker,
            commands::weft_delete_field,
            commands::weft_list_records,
            commands::weft_create_record,
            commands::weft_update_record,
            commands::weft_delete_record,
            commands::weft_restore_record,
            commands::weft_list_entities,
            commands::weft_create_entity,
            commands::weft_update_entity,
            commands::weft_delete_entity,
            commands::weft_get_entity_timeline,
            commands::weft_list_audit,
            commands::weft_get_mcp_logs,
            commands::weft_query_readonly,
            commands::weft_stage_parallax,
            commands::weft_import_preview,
            commands::weft_import_commit,
            commands::weft_export_csv,
        ])
        .run(tauri::generate_context!());

    if let Err(err) = result {
        panic!("Weft Tauri application failed to start: {err}");
    }
}
