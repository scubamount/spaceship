mod alignment;

use std::{env, error::Error, fs, net::Ipv4Addr, num::NonZeroU16, path::Path, sync::Arc};

use laravel::{
    Application,
    axum::{Json, extract::{OriginalUri, rejection::JsonRejection}, http::Uri},
    config::Env,
    foundation::ApplicationBuilder,
    http::{File, IntoResponse, Redirect, Response, StatusCode, middleware::LimitBody},
};
use percent_encoding::percent_decode_str;
use serde::Serialize;

const MOUNT: &str = "/spaceship/";

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let port = env::var_os("PORT")
        .map(|value| value.to_string_lossy().parse::<NonZeroU16>())
        .transpose()
        .map_err(|_| "PORT must be an integer from 1 to 65535")?
        .map_or(4179, NonZeroU16::get);
    let dist = Path::new(".").canonicalize()?.join("dist");
    if !has_cockpit_entry(&dist) {
        return Err("Build the frontend with `npm run build` and start the host from the repository root (dist/index.html must be a regular file, not a symlink).".into());
    }
    application(dist.into()).try_create()?.serve((Ipv4Addr::LOCALHOST, port)).await?;
    Ok(())
}

fn has_cockpit_entry(dist: &Path) -> bool {
    fs::symlink_metadata(dist).is_ok_and(|m| m.is_dir())
        && fs::symlink_metadata(dist.join("index.html")).is_ok_and(|m| m.is_file())
}

fn application(dist: Arc<Path>) -> ApplicationBuilder {
    Application::configure()
        // Do not read a developer's .env, credentials, or unrelated database configuration.
        .replace_env(Env::from_iter([("APP_BASE_PATH", "web")]))
        .with_config(|config, _| config.cors.paths.clear()) // The page and API share an origin.
        .with_middleware(|middleware, _| {
            middleware.trust_hosts(["127.0.0.1", "localhost"]);
        })
        .with_routing(move |routing, _| {
            routing.health("/up").api(|route| {
                route.post("/transfer/fit", fit).middleware(LimitBody::megabytes(8));
            });
            routing.routes(move |route| {
                route.get("/", |OriginalUri(uri): OriginalUri| async move { landing(&uri) });
                // Claim unregistered GETs so Laravel's normal public/ fallback cannot serve other files.
                route.get("/{*path}", move |OriginalUri(uri): OriginalUri| asset(dist, uri));
            });
        })
        .with_errors(|errors, _| {
            // Laravel rejects a declared over-limit body before dispatch, even without Accept: application/json.
            errors.respond(|response, _, request| {
                if response.status() == StatusCode::PAYLOAD_TOO_LARGE && request.resembles("api/transfer/fit") {
                    api_error(response.status(), "Calibration JSON exceeds the 8 MiB limit.")
                } else {
                    response
                }
            });
        })
}

fn landing(uri: &Uri) -> Redirect {
    Redirect::to(match uri.query() {
        Some(query) => format!("{MOUNT}?{query}"),
        None => MOUNT.to_owned(),
    })
}

async fn asset(dist: Arc<Path>, uri: Uri) -> Response {
    let path = uri.path();
    if path == MOUNT.trim_end_matches('/') {
        return landing(&uri).into_response();
    }
    let Some(relative) = path.strip_prefix(MOUNT) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let relative = if relative.is_empty() { "index.html" } else { relative };
    let Ok(decoded) = percent_decode_str(relative).decode_utf8() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if decoded.split('/').any(|s| s.is_empty() || s.starts_with('.') || s.contains(['\\', ':', '\0'])) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let candidate = dist.join(decoded.as_ref());
    match tokio::fs::canonicalize(&candidate).await {
        // dist itself is canonical. A different resolved path would serve through a symlink.
        Ok(resolved) if resolved == candidate => File::new(resolved).into_response(),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn fit(body: Result<Json<alignment::FitRequest>, JsonRejection>) -> Response {
    let request = match body {
        Ok(Json(request)) => request,
        Err(error) => return api_error(error.status(), &error.body_text()),
    };
    match tokio::task::spawn_blocking(move || alignment::fit(request)).await {
        Ok(Ok(result)) => Json(result).into_response(),
        Ok(Err(message)) => api_error(StatusCode::UNPROCESSABLE_ENTITY, &message),
        Err(_) => api_error(StatusCode::INTERNAL_SERVER_ERROR, "The fit worker did not finish."),
    }
}

fn api_error(status: StatusCode, message: &str) -> Response {
    #[derive(Serialize)]
    struct Failure<'a> {
        error: &'a str,
    }
    (status, Json(Failure { error: message })).into_response()
}

#[cfg(test)]
mod host_tests {
    use super::*;
    use laravel::testing::MakesHttpRequests;

    #[cfg(unix)]
    #[test]
    fn startup_rejects_a_symlinked_cockpit_entry() {
        let dist = tempfile::tempdir().unwrap();
        fs::write(dist.path().join("other.html"), "another page").unwrap();
        std::os::unix::fs::symlink("other.html", dist.path().join("index.html")).unwrap();
        assert!(!has_cockpit_entry(dist.path()));
    }

    #[tokio::test]
    async fn serves_only_the_build_at_its_vite_base() {
        let tmp = tempfile::tempdir().unwrap();
        let dist = tmp.path().canonicalize().unwrap().join("dist");
        fs::create_dir_all(dist.join("extra")).unwrap();
        fs::write(dist.join("index.html"), "cockpit entry").unwrap();
        assert!(has_cockpit_entry(&dist));
        fs::write(dist.join("extra/view.html"), "nested entry").unwrap();
        fs::write(tmp.path().join("private.txt"), "not in build").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(tmp.path().join("private.txt"), dist.join("outside.txt")).unwrap();
        let app = application(dist.into()).create();

        app.get("/up").await.assert_ok().assert_see("Application up");
        for from in ["/?engine=local", "/spaceship?engine=local"] {
            app.get(from).await.assert_redirect_to("/spaceship/?engine=local");
        }
        app.get(MOUNT).await.assert_ok().assert_see("cockpit entry");
        app.get("/spaceship/extra/view.html").await.assert_ok()
            .assert_header_contains("content-type", "text/html").assert_see("nested entry");
        for path in ["/private.txt", "/spaceship/%2e%2e%2fprivate.txt", "/spaceship/missing.js"] {
            app.get(path).await.assert_not_found();
        }
        #[cfg(unix)]
        app.get("/spaceship/outside.txt").await.assert_not_found();
    }

    #[tokio::test]
    async fn fit_reports_bad_bodies_as_json_without_an_accept_header() {
        let tmp = tempfile::tempdir().unwrap();
        let app = application(tmp.path().into()).create();
        let url = "/api/transfer/fit";
        app.post(url).header("content-type", "application/json").body("{").await
            .assert_bad_request().assert_header_contains("content-type", "application/json");
        app.post(url).header("content-type", "application/json").body(r#"{"donor":[],"recipient":[],"direction":[]}"#).await
            .assert_unprocessable().assert_header_contains("content-type", "application/json");
        app.post(url).header("content-type", "application/json").header("content-length", "8388609").await
            .assert_status(413).assert_json_path("error", "Calibration JSON exceeds the 8 MiB limit.");
    }

    #[tokio::test]
    async fn fit_accepts_numeric_calibration_above_two_mib_but_not_story_fields() {
        let tmp = tempfile::tempdir().unwrap();
        let app = application(tmp.path().into()).create();
        let fields = r#""donor":[[-1],[0],[1]],"recipient":[[-2],[0],[2]],"direction":[1]"#;
        let post = || app.post("/api/transfer/fit").header("content-type", "application/json");
        let mut body = format!("{{{fields}}}");
        body.extend(std::iter::repeat_n(' ', 2 * 1024 * 1024));
        post().body(body).await.assert_ok().assert_json_path("rank", 1)
            .assert_json_path_where("mapped.0", |v: f64| (v - 2.0).abs() < 1e-10);
        post().body(format!(r#"{{{fields},"story":"unexpected"}}"#)).await
            .assert_unprocessable().assert_json_path_where("error", |s: String| s.contains("story"));
    }
}
