use base64::Engine as _;
use std::path::Path;
use tauri::{Emitter, Manager};

/// 从命令行参数（跳过程序自身与以 `-` 开头的开关）里找出第一个存在的文件路径。
/// 文件关联（双击 .md）与「打开方式」都会把文件路径作为参数传给程序。
fn find_file_arg(args: &[String]) -> Option<String> {
    args.iter().skip(1).find_map(|arg| {
        if arg.starts_with('-') {
            return None;
        }
        if Path::new(arg).is_file() {
            Some(arg.clone())
        } else {
            None
        }
    })
}

/// 启动时由前端调用：若程序是伴随文件参数启动的，返回该路径。
#[tauri::command]
fn initial_file() -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    find_file_arg(&args)
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("读取文件失败: {e}"))
}

fn ensure_parent(path: &str) -> Result<(), String> {
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    ensure_parent(&path)?;
    std::fs::write(&path, contents.as_bytes()).map_err(|e| format!("写入文件失败: {e}"))
}

#[tauri::command]
fn write_binary_file(path: String, data_base64: String) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|e| format!("数据解码失败: {e}"))?;
    ensure_parent(&path)?;
    std::fs::write(&path, bytes).map_err(|e| format!("写入文件失败: {e}"))
}

/// 把导出用的 HTML 写到系统临时目录，返回绝对路径（供默认浏览器打开 / 打印）。
#[tauri::command]
fn write_temp_html(html: String) -> Result<String, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = std::env::temp_dir().join(format!("md-edit-{}-{}.html", std::process::id(), stamp));
    std::fs::write(&path, html.as_bytes()).map_err(|e| format!("写入临时文件失败: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// 用系统默认程序打开文件（PDF 导出的打印页交给默认浏览器）。
#[tauri::command]
fn open_in_default_app(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| format!("打开文件失败: {e}"))
}

#[cfg_attr(mobile, tauri_mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 单实例插件必须最先注册：再次启动（或双击另一个 .md）时把文件路径交给已运行窗口。
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = find_file_arg(&argv) {
                let _ = app.emit("open-file", path);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            initial_file,
            read_text_file,
            write_text_file,
            write_binary_file,
            write_temp_html,
            open_in_default_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running md-edit desktop");
}
