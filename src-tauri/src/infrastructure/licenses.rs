use std::path::{Path, PathBuf};

pub const LICENSE_LOAD_FAILED_MESSAGE: &str = "ライセンス情報を読み込めませんでした。";

const LICENSE_FILES: [LicenseFile; 3] = [
  LicenseFile {
    id: BundledLicenseDocumentId::App,
    title: "本体ライセンス（MIT）",
    file_name: "LICENSE",
  },
  LicenseFile {
    id: BundledLicenseDocumentId::ThirdPartyNotices,
    title: "第三者通知",
    file_name: "THIRD_PARTY_NOTICES.md",
  },
  LicenseFile {
    id: BundledLicenseDocumentId::NotoSerifJpOfl,
    title: "Noto Serif JP（OFL）",
    file_name: "noto-serif-jp-OFL.txt",
  },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BundledLicenseDocumentId {
  App,
  ThirdPartyNotices,
  NotoSerifJpOfl,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct BundledLicenseDocumentDto {
  pub id: BundledLicenseDocumentId,
  pub title: String,
  pub body: String,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct BundledLicensesDto {
  pub documents: Vec<BundledLicenseDocumentDto>,
}

struct LicenseFile {
  id: BundledLicenseDocumentId,
  title: &'static str,
  file_name: &'static str,
}

pub fn fallback_license_dir() -> PathBuf {
  PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("licenses")
}

/// resource 側の有無に応じて読むディレクトリを決め、固定の 3 ファイルだけを読む。
pub fn get_bundled_licenses_impl(
  resource_dir: Option<&Path>,
  fallback_dir: &Path,
) -> Result<BundledLicensesDto, String> {
  let dir = resolve_license_dir(resource_dir, fallback_dir)?;
  read_bundled_licenses_from_dir(&dir)
}

fn resolve_license_dir(
  resource_dir: Option<&Path>,
  fallback_dir: &Path,
) -> Result<PathBuf, String> {
  match resource_dir {
    Some(dir) => match count_present_license_files(dir) {
      3 => Ok(dir.to_path_buf()),
      0 => Ok(fallback_dir.to_path_buf()),
      _ => {
        log::error!(
          "bundled license files are incomplete in resource dir {}",
          dir.display()
        );
        Err(LICENSE_LOAD_FAILED_MESSAGE.to_string())
      }
    },
    None => Ok(fallback_dir.to_path_buf()),
  }
}

fn count_present_license_files(dir: &Path) -> usize {
  LICENSE_FILES
    .iter()
    .filter(|file| dir.join(file.file_name).is_file())
    .count()
}

pub fn read_bundled_licenses_from_dir(dir: &Path) -> Result<BundledLicensesDto, String> {
  let mut documents = Vec::with_capacity(LICENSE_FILES.len());
  for file in LICENSE_FILES {
    let path = dir.join(file.file_name);
    let body = std::fs::read_to_string(&path).map_err(|error| {
      log::error!("failed to read bundled license {}: {error}", path.display());
      LICENSE_LOAD_FAILED_MESSAGE.to_string()
    })?;
    documents.push(BundledLicenseDocumentDto {
      id: file.id,
      title: file.title.to_string(),
      body,
    });
  }
  Ok(BundledLicensesDto { documents })
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::fs;
  use uuid::Uuid;

  fn temp_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("craft-post-licenses-{}", Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn write_complete_licenses(dir: &Path, prefix: &str) {
    fs::write(dir.join("LICENSE"), format!("{prefix} MIT License")).unwrap();
    fs::write(
      dir.join("THIRD_PARTY_NOTICES.md"),
      format!("{prefix} Noto Serif JP"),
    )
    .unwrap();
    fs::write(
      dir.join("noto-serif-jp-OFL.txt"),
      format!("{prefix} SIL OPEN FONT LICENSE"),
    )
    .unwrap();
  }

  #[test]
  fn read_fallback_dir_returns_bundled_license_texts() {
    let dto = get_bundled_licenses_impl(None, &fallback_license_dir()).expect("licenses");
    assert_eq!(dto.documents.len(), 3);
    assert_eq!(dto.documents[0].id, BundledLicenseDocumentId::App);
    assert_eq!(dto.documents[0].title, "本体ライセンス（MIT）");
    assert!(dto.documents[0].body.contains("MIT License"));
    assert_eq!(
      dto.documents[1].id,
      BundledLicenseDocumentId::ThirdPartyNotices
    );
    assert!(dto.documents[1].body.contains("Noto Serif JP"));
    assert_eq!(dto.documents[2].id, BundledLicenseDocumentId::NotoSerifJpOfl);
    assert!(dto.documents[2].body.contains("SIL OPEN FONT LICENSE"));
  }

  #[test]
  fn missing_license_file_returns_fixed_error() {
    let dir = temp_dir();
    fs::write(dir.join("LICENSE"), "MIT License").unwrap();
    let err = read_bundled_licenses_from_dir(&dir).expect_err("missing files");
    assert_eq!(err, LICENSE_LOAD_FAILED_MESSAGE);
    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn incomplete_resource_dir_does_not_fall_back() {
    let resource = temp_dir();
    let fallback = temp_dir();
    fs::write(resource.join("LICENSE"), "partial MIT License").unwrap();
    write_complete_licenses(&fallback, "fallback");
    let err = get_bundled_licenses_impl(Some(&resource), &fallback).expect_err("partial resource");
    assert_eq!(err, LICENSE_LOAD_FAILED_MESSAGE);
    let _ = fs::remove_dir_all(&resource);
    let _ = fs::remove_dir_all(&fallback);
  }

  #[test]
  fn missing_resource_dir_reads_fallback_only() {
    let fallback = temp_dir();
    write_complete_licenses(&fallback, "fallback");
    let missing = fallback.join("does-not-exist");
    let dto = get_bundled_licenses_impl(Some(&missing), &fallback).expect("fallback");
    assert!(dto.documents[0].body.starts_with("fallback"));
    let _ = fs::remove_dir_all(&fallback);
  }

  #[test]
  fn complete_resource_dir_is_preferred_over_fallback() {
    let resource = temp_dir();
    let fallback = temp_dir();
    write_complete_licenses(&resource, "resource");
    write_complete_licenses(&fallback, "fallback");
    let dto = get_bundled_licenses_impl(Some(&resource), &fallback).expect("resource");
    assert!(dto.documents[0].body.starts_with("resource"));
    let _ = fs::remove_dir_all(&resource);
    let _ = fs::remove_dir_all(&fallback);
  }

  #[test]
  fn invalid_utf8_returns_fixed_error() {
    let dir = temp_dir();
    write_complete_licenses(&dir, "ok");
    fs::write(dir.join("LICENSE"), [0xff, 0xfe, 0xfd]).unwrap();
    let err = read_bundled_licenses_from_dir(&dir).expect_err("utf8");
    assert_eq!(err, LICENSE_LOAD_FAILED_MESSAGE);
    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn empty_license_body_is_success() {
    let dir = temp_dir();
    write_complete_licenses(&dir, "ok");
    fs::write(dir.join("LICENSE"), "").unwrap();
    let dto = read_bundled_licenses_from_dir(&dir).expect("empty body");
    assert_eq!(dto.documents[0].body, "");
    let _ = fs::remove_dir_all(&dir);
  }
}
