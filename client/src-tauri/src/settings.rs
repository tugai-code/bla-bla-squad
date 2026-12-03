use std::{fs, path::PathBuf};

use serde_json::Value;
use tauri::{AppHandle, Manager};

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Не удалось найти папку настроек: {error}"))?;
    Ok(directory.join("settings.json"))
}

fn legacy_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .config_dir()
        .map_err(|error| format!("Не удалось найти папку настроек: {error}"))?;
    Ok(directory.join("com.lanvoice.desktop").join("settings.json"))
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Result<Option<Value>, String> {
    let path = settings_path(&app)?;
    let legacy_path = legacy_settings_path(&app)?;
    let path = if path.exists() {
        path
    } else if legacy_path.exists() {
        legacy_path
    } else {
        return Ok(None);
    };
    let contents = fs::read_to_string(path)
        .map_err(|error| format!("Не удалось прочитать настройки: {error}"))?;
    let value = serde_json::from_str(&contents)
        .map_err(|error| format!("Файл настроек повреждён: {error}"))?;
    Ok(Some(value))
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Value) -> Result<(), String> {
    if settings.get("version").and_then(Value::as_u64) != Some(1) {
        return Err("Неподдерживаемая версия настроек".into());
    }
    let path = settings_path(&app)?;
    let directory = path.parent().ok_or("Некорректный путь настроек")?;
    fs::create_dir_all(directory)
        .map_err(|error| format!("Не удалось создать папку настроек: {error}"))?;
    let contents = serde_json::to_vec_pretty(&settings)
        .map_err(|error| format!("Не удалось подготовить настройки: {error}"))?;
    fs::write(path, contents).map_err(|error| format!("Не удалось сохранить настройки: {error}"))
}
