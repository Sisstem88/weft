use weft_lib::{server, WeftEngine};

#[tokio::main]
async fn main() {
    let engine = WeftEngine::from_env().unwrap_or_else(|err| {
        eprintln!("Failed to initialise Weft engine: {err}");
        std::process::exit(1);
    });

    let info = engine.get_server_info();
    println!(
        "Weft server starting\n  HTTP: {}\n  MCP:  {}\n  DB:   {}\n  Parquet staging: {}",
        info.http_url, info.mcp_url, info.db_path, info.parallax_staging_dir
    );

    if let Err(err) = server::serve(engine).await {
        eprintln!("Weft server error: {err}");
        std::process::exit(1);
    }
}
