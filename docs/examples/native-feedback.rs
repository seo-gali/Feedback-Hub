use std::{env, io::Write, process::{Command, Stdio}};

fn json_string(value: &str) -> String {
    let mut quoted = String::from("\"");
    for ch in value.chars() {
        match ch {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            ch if ch <= '\u{1f}' => quoted.push_str(&format!("\\u{:04x}", ch as u32)),
            ch => quoted.push(ch),
        }
    }
    quoted.push('"');
    quoted
}

fn curl_value(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

fn submit() -> Result<(), &'static str> {
    let api = env::var("HUB_NATIVE_API_ORIGIN").map_err(|_| "API 출처 설정 필요")?;
    let curl = env::var("HUB_NATIVE_CURL").map_err(|_| "검증한 curl 실행 파일의 전체 경로 설정 필요")?;
    let token = env::var("HUB_NATIVE_BEARER_TOKEN").map_err(|_| "단기 JWT 필요")?;
    let project = env::var("HUB_NATIVE_PROJECT_KEY").map_err(|_| "프로젝트 키 필요")?;
    let submission_id = env::var("HUB_NATIVE_SUBMISSION_ID").map_err(|_| "제출 UUID 필요")?;
    let title = env::var("HUB_NATIVE_TITLE").map_err(|_| "제목 필요")?;
    let version = env::var("HUB_NATIVE_APP_VERSION").map_err(|_| "앱 버전 필요")?;
    let content = env::var("HUB_NATIVE_ERROR").map_err(|_| "검토한 오류 설명 필요")?;
    let loopback = api.strip_prefix("http://127.0.0.1:").is_some_and(|port| port.parse::<u16>().is_ok_and(|n| n > 0));
    let https = api.strip_prefix("https://").is_some_and(|host| !host.is_empty() && host.bytes().all(|ch|
        ch.is_ascii_alphanumeric() || b".:-[]".contains(&ch)));
    if (!loopback && !https) || token.is_empty() || !token.bytes().all(|ch| ch.is_ascii_alphanumeric() || b"._-".contains(&ch)) {
        return Err("API 출처 또는 토큰 형식 오류");
    }
    if !std::path::Path::new(&curl).is_absolute() { return Err("curl 전체 경로가 필요합니다."); }

    let body = format!(concat!("{{\"project_key\":{},\"kind\":\"bug\",\"title\":{},\"content\":{},",
        "\"client_submission_id\":{},\"context\":{{\"source\":\"native\",\"app_version\":{},",
        "\"environment\":{{\"os\":{},\"architecture\":{}}}}}}}"),
        json_string(&project), json_string(&title), json_string(&content), json_string(&submission_id), json_string(&version),
        json_string(env::consts::OS), json_string(env::consts::ARCH));
    let config = format!("header = {}\ndata-binary = {}\n", curl_value(&format!("Authorization: Bearer {token}")), curl_value(&body));
    let mut process = Command::new(curl)
        .args(["--disable", "--silent", "--max-time", "15", "--proto", if loopback { "=http" } else { "=https" },
            "--config", "-", "--request", "POST", "--header", "Content-Type: application/json", "--output", if cfg!(windows) { "NUL" } else { "/dev/null" },
            "--write-out", "%{http_code}", "--url", &format!("{api}/api/v1/feedback")])
        .env_remove("HUB_NATIVE_BEARER_TOKEN").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .spawn().map_err(|_| "curl 실행 실패")?;
    process.stdin.take().ok_or("curl 입력 열기 실패")?.write_all(config.as_bytes()).map_err(|_| "curl 입력 전송 실패")?;
    let result = process.wait_with_output().map_err(|_| "API 요청 확인 실패")?;
    if !result.status.success() { return Err("API 연결 실패"); }
    let status = std::str::from_utf8(&result.stdout).map_err(|_| "HTTP 상태 확인 실패")?;
    if status != "200" && status != "201" { return Err("서버가 피드백 접수를 거부했습니다."); }
    println!("피드백 접수 확인 (HTTP {status})");
    Ok(())
}

fn main() {
    if let Err(message) = submit() {
        eprintln!("{message}");
        std::process::exit(1);
    }
}
