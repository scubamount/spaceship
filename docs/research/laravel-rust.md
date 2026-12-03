# Why use Laravel Rust for this experiment?

**Use the 0.1.4 framework as the local web host and fit API. Do not adopt its application starter or move Lime’s inference into the server.** The browser already knows how to run both models and apply their steering vectors. A same-origin service gives it one new operation: fit a map from paired activation rows. No database, session, queue worker, or second frontend is needed.

## Evidence behind the choice

| Primary source | What it establishes |
| --- | --- |
| [Laravel’s release announcement, Dec 1, 2026](https://laravel.com/blog/introducing-laravel-for-rust) and [product page](https://laravel.com/rust) | Laravel Rust is a first-party, beta Rust framework built on Axum and Tokio, not a requirement to run PHP alongside Rust. Routing, middleware and testing are available independently of the frontend choice. |
| [Laravel Rust and Laravel Cloud for other frameworks, Dec 1, 2026](https://laravel.com/blog/laravel-rust-and-laravel-cloud-for-every-framework) | Framework adoption and deployment are separate decisions. Cloud can host Rust applications, but its published HTTP benchmarks do not measure browser token generation or the usefulness of a transferred direction. This experiment does not need Cloud. |
| [0.x installation guide](https://laravel.com/rust/docs/installation) | Rust 1.99+ is required. The official `laravel new … --rust` workflow creates an application, frontend, `.env` and encryption key; its default database is PostgreSQL. `laravel dev` also runs a queue worker. Pre-1.0 APIs may change. |
| [Framework repository](https://github.com/laravel/rust-framework), [published 0.1.4 source](https://docs.rs/crate/laravel-rust/0.1.4/source/) and [0.1.4 features](https://docs.rs/crate/laravel-rust/0.1.4/features) | Depend on `laravel-rust` (Rust library name `laravel`). `inertia` and `minijinja` are defaults; database drivers, Redis and cloud integrations are optional. The host disables the defaults, pins the crate, and locks its dependency graph. |
| [Application starter v0.1.2 manifest](https://github.com/laravel/rust/blob/v0.1.2/Cargo.toml) and [bootstrap](https://github.com/laravel/rust/blob/v0.1.2/src/app.rs) | `laravel/rust` is a scaffold **using** the framework. This release enables PostgreSQL, Redis and SQS, registers migrations and session auth, and wires Inertia into web routes. That solves a different problem from serving an existing Vite build. |

The [0.1.4 Application API](https://docs.rs/laravel-rust/0.1.4/laravel/struct.Application.html) lets the host boot and serve a specific socket. The [routing guide](https://laravel.com/rust/docs/routing#the-default-route-files) distinguishes stateless `/api` routes from the session/CSRF `web` group. This spike uses Laravel’s application lifecycle, native health check, router, [file responses](https://docs.rs/crate/laravel-rust-http/0.1.4/source/src/http/file.rs), and [per-route body limit](https://docs.rs/crate/laravel-rust-http/0.1.4/source/src/http/middleware/limits.rs), not a standalone Axum router. A static server alone would suffice for the cockpit but could not answer the fit POST. Conversely, the beta framework’s dependency and upgrade costs do not justify requiring it for the original cockpit or claiming a performance improvement.

## Run from the repository root

```sh
npm ci                                      # first checkout, if dependencies are absent
npm run build                               # writes dist/ using Vite’s /spaceship/ base
PORT=4179 cargo run --locked --manifest-path web/Cargo.toml
```

`PORT` is optional (default `4179`); the bind address is always IPv4 loopback. Open [the cockpit](http://127.0.0.1:4179/spaceship/) or [the transfer experiment](http://127.0.0.1:4179/spaceship/transfer.html). Stop the foreground process with Ctrl-C. No Laravel CLI, `.env`, application key, migration, proxy, or cloud account is involved. Cargo and npm may fetch build dependencies; selecting a local model in the browser still uses Lime’s existing model download/cache flow.

`GET /up` is Laravel’s boot health check (200 HTML, not a GPU or model readiness test). `/` and `/spaceship` redirect to `/spaceship/`. The file handler serves the built tree only, including nested `extra/` pages, workers and assets. Missing files return 404 rather than the cockpit HTML. Decoded dot segments, dotfiles and symlinked asset paths are not served. Run `npm run build` again after frontend changes.

## Fit request and smoke check

`POST /api/transfer/fit` expects `Content-Type: application/json` and exactly three numeric fields: two row-major matrices `donor` and `recipient` (matching rows are states of the same public anchor), and `direction` (the donor’s full-strength positive tension push at zero-based layer 8). It returns `mapped`, `shuffled`, `rank`, and `scale`. The browser supplies the fixed public states; the host neither receives story text nor stores requests. It cannot authenticate the provenance of arbitrary numeric rows submitted by a separate local caller.

The JSON limit is **8 MiB**. The [16 anchors](../../src/lab/fixtures.ts) and the [two 2,048-wide models](../../src/engine/models.ts) need `16 × (2,048 + 2,048) + 2,048 = 67,584` numbers. Even budgeting 32 bytes per serialized number uses only about 2.1 MiB before the small object/array framing. A non-JSON content type returns 415, malformed JSON 400, unknown fields or invalid calibration 422, and an over-limit JSON body 413.

With the host running, this **arithmetic fixture** tests the endpoint without downloading a model. The recipient is twice the donor, so `rank` should be 1 and `mapped[0]` should be approximately 2. It is not evidence that tension transfers between models.

```sh
curl -fsS http://127.0.0.1:4179/up >/dev/null
curl -fsS -H 'Content-Type: application/json' \
  --data '{"donor":[[-1],[0],[1]],"recipient":[[-2],[0],[2]],"direction":[1]}' \
  http://127.0.0.1:4179/api/transfer/fit
```

The host-only HTTP tests use Laravel’s in-process request helpers and temporary files; they need neither a built UI nor WebGPU:

```sh
cargo test --locked --manifest-path web/Cargo.toml host_tests::
```
