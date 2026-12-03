use std::{fs::File, io::Write};

use serde::Deserialize;

#[derive(Deserialize)]
pub struct DiagnosticFile {
    name: String,
    contents: String,
}

#[tauri::command]
pub fn export_diagnostics(path: String, files: Vec<DiagnosticFile>) -> Result<(), String> {
    let file = File::create(path).map_err(|error| format!("Не удалось создать архив: {error}"))?;
    let mut archive = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for entry in files {
        let name = entry.name.replace(['/', '\\'], "_");
        archive
            .start_file(name, options)
            .map_err(|error| error.to_string())?;
        archive
            .write_all(entry.contents.as_bytes())
            .map_err(|error| error.to_string())?;
    }
    archive.finish().map_err(|error| error.to_string())?;
    Ok(())
}
