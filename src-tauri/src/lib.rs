use base64::Engine as _;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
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

// ---------- Pandoc 文档转换 ----------

/// 参考格式：GFM 风格管道表格 + 任务列表 + 删除线 + 数学公式
const PANDOC_MD_FROM: &str =
    "markdown+pipe_tables+task_lists+strikeout+tex_math_dollars+autolink_bare_uris";
/// 导入目标格式：只输出管道表格（禁用 simple/multiline/grid 表格），保留公式与任务列表
const PANDOC_MD_TO: &str = "markdown+pipe_tables-simple_tables-multiline_tables-grid_tables+task_lists+strikeout+tex_math_dollars+autolink_bare_uris";

fn find_pandoc() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("MD_EDIT_PANDOC") {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return Some(pb);
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in ["pandoc.exe", "pandoc"] {
                let cand = dir.join(name);
                if cand.is_file() {
                    return Some(cand);
                }
            }
        }
    }
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files\Pandoc\pandoc.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Pandoc\pandoc.exe"),
    ];
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(&local).join("Pandoc").join("pandoc.exe"));
        candidates.push(PathBuf::from(&local).join("md-edit").join("pandoc.exe"));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        candidates.push(PathBuf::from(&profile).join("scoop").join("shims").join("pandoc.exe"));
        candidates.push(PathBuf::from(&profile).join("scoop").join("apps").join("pandoc").join("current").join("pandoc.exe"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("pandoc.exe"));
            candidates.push(dir.join("tools").join("pandoc.exe"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn hidden_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

fn run_pandoc(args: &[String], stdin_data: Option<&[u8]>) -> Result<Output, String> {
    let pandoc = find_pandoc().ok_or_else(|| {
        "未检测到 Pandoc，请先安装 Pandoc（https://pandoc.org/installing.html）后重试".to_string()
    })?;
    let mut cmd = hidden_command(&pandoc);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
    if stdin_data.is_some() {
        cmd.stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    let mut child = cmd.spawn().map_err(|e| format!("启动 Pandoc 失败: {e}"))?;
    if let Some(data) = stdin_data {
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(data)
                .map_err(|e| format!("写入 Pandoc 输入失败: {e}"))?;
        }
    }
    child.wait_with_output().map_err(|e| format!("等待 Pandoc 失败: {e}"))
}

#[derive(serde::Serialize)]
struct PandocInfo {
    available: bool,
    version: Option<String>,
    path: Option<String>,
}

#[tauri::command]
fn pandoc_info() -> PandocInfo {
    match find_pandoc() {
        Some(path) => {
            let version = hidden_command(&path)
                .arg("--version")
                .output()
                .ok()
                .and_then(|o| String::from_utf8_lossy(&o.stdout).lines().next().map(|s| s.trim().to_string()));
            PandocInfo {
                available: true,
                version,
                path: Some(path.to_string_lossy().into_owned()),
            }
        }
        None => PandocInfo {
            available: false,
            version: None,
            path: None,
        },
    }
}

/// 把 Markdown 导出为任意 Pandoc 支持的格式（docx / odt / rtf / epub / pptx / latex / rst / org / plain）。
#[tauri::command]
fn pandoc_export(
    markdown: String,
    output_path: String,
    to_format: String,
    title: Option<String>,
) -> Result<String, String> {
    ensure_parent(&output_path)?;
    let mut args: Vec<String> = vec![
        "-f".into(),
        PANDOC_MD_FROM.into(),
        "-t".into(),
        to_format.clone(),
        "-o".into(),
        output_path.clone(),
    ];
    if let Some(t) = title.filter(|t| !t.trim().is_empty()) {
        args.push("--metadata".into());
        args.push(format!("title={t}"));
    }
    if to_format == "latex" {
        args.push("--standalone".into());
    }
    let out = run_pandoc(&args, Some(markdown.as_bytes()))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() { "Pandoc 导出失败".into() } else { err });
    }
    Ok(output_path)
}

/// 把 docx / odt / rtf / epub / html / tex / rst / org 等文档转换为 Markdown 文本。
#[tauri::command]
fn pandoc_import(input_path: String, from_format: Option<String>) -> Result<String, String> {
    let ext = Path::new(&input_path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let from = from_format
        .filter(|f| !f.trim().is_empty())
        .unwrap_or_else(|| {
            match ext.as_str() {
                "docx" => "docx",
                "odt" => "odt",
                "rtf" => "rtf",
                "epub" => "epub",
                "html" | "htm" => "html",
                "tex" | "ltx" | "latex" => "latex",
                "rst" => "rst",
                "org" => "org",
                _ => "markdown",
            }
            .to_string()
        });
    let args: Vec<String> = vec![
        "-f".into(),
        from,
        "-t".into(),
        PANDOC_MD_TO.into(),
        input_path.clone(),
    ];
    let out = run_pandoc(&args, None)?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() { "Pandoc 导入失败".into() } else { err });
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

// ---------- PDF 直出（Edge/Chrome 无头打印） ----------

fn find_pdf_browser() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("MD_EDIT_BROWSER") {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return Some(pb);
        }
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    let mut push_under = |base: &str, rest: &str| candidates.push(PathBuf::from(base).join(rest));
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        push_under(&local, r"Microsoft\Edge\Application\msedge.exe");
        push_under(&local, r"Google\Chrome\Application\chrome.exe");
        push_under(&local, r"BraveSoftware\Brave-Browser\Application\brave.exe");
        push_under(&local, r"Chromium\Application\chrome.exe");
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        push_under(&pf, r"Microsoft\Edge\Application\msedge.exe");
        push_under(&pf, r"Google\Chrome\Application\chrome.exe");
    }
    if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
        push_under(&pf86, r"Microsoft\Edge\Application\msedge.exe");
        push_under(&pf86, r"Google\Chrome\Application\chrome.exe");
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// 用无头 Edge/Chrome 直接把导出 HTML 打印成 PDF，写入 `output_path`。
#[tauri::command]
fn export_pdf(html: String, output_path: String) -> Result<String, String> {
    let browser = find_pdf_browser()
        .ok_or_else(|| "未找到 Microsoft Edge 或 Google Chrome，无法直接生成 PDF".to_string())?;
    ensure_parent(&output_path)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let tmp_dir = std::env::temp_dir();
    let html_path = tmp_dir.join(format!("md-edit-print-{pid}-{stamp}.html"));
    let profile_dir = tmp_dir.join(format!("md-edit-pdf-profile-{pid}-{stamp}"));
    std::fs::write(&html_path, html.as_bytes()).map_err(|e| format!("写入打印页失败: {e}"))?;
    let file_url = url::Url::from_file_path(&html_path)
        .map_err(|_| "无法构造打印页 URL".to_string())?
        .to_string();

    let mut cmd = hidden_command(&browser);
    cmd.arg("--headless=new")
        .arg("--disable-gpu")
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--disable-extensions")
        .arg("--disable-background-networking")
        .arg("--disable-sync")
        .arg(format!("--user-data-dir={}", profile_dir.to_string_lossy()))
        .arg("--no-pdf-header-footer")
        .arg(format!("--print-to-pdf={output_path}"))
        .arg(file_url)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let output = cmd.output().map_err(|e| format!("启动浏览器生成 PDF 失败: {e}"))?;
    let _ = std::fs::remove_file(&html_path);
    let _ = std::fs::remove_dir_all(&profile_dir);
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "浏览器生成 PDF 失败".to_string()
        } else {
            err
        });
    }
    let ok = std::fs::metadata(&output_path).map(|m| m.len() > 0).unwrap_or(false);
    if !ok {
        return Err("浏览器未生成 PDF 文件".to_string());
    }
    Ok(output_path)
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
            open_in_default_app,
            pandoc_info,
            pandoc_export,
            pandoc_import,
            export_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running md-edit desktop");
}
