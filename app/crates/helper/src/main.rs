//! nt-helper: runs NoteTrainer's note detector on an ASIO input (Windows) and
//! streams the detected notes to the NoteTrainer web page over a WebSocket on
//! 127.0.0.1. Audio never leaves the machine; only note events and a level meter do.

mod capture;
mod control;
mod fake;
mod protocol;
mod server;

#[cfg(feature = "asio")]
mod asio;

use std::sync::mpsc;
use std::sync::Arc;
use std::thread;

use control::{Backend, Cmd};

const DEFAULT_PORT: u16 = 8766;

/// Origins that may connect: local development, plus the hosted site baked in at
/// build time (NT_SITE_ORIGIN, comma-separated), plus any --allow-origin.
const DEV_ORIGINS: &[&str] = &[
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8787",
    "http://127.0.0.1:8787",
    "http://localhost:4173",
];

struct Args {
    port: u16,
    fake: bool,
    fake_noise_db: f32,
    origins: Vec<String>,
    list: bool,
}

// ai-text
const HELP: &str = "\
nt-helper: low-latency ASIO input for NoteTrainer

USAGE: nt-helper [options]

  --port <n>            WebSocket port on 127.0.0.1 (default 8766)
  --allow-origin <url>  Also accept pages from this origin (repeatable)
  --list                Print the ASIO input devices and exit
  --fake-device         Use a synthesized test guitar instead of ASIO
  --fake-noise-db <db>  Background noise of the fake device (default -70)
  -h, --help            Show this help
  -V, --version         Show the version

Leave this window open while you practice; press Ctrl+C to quit.";

fn parse_args() -> Result<Args, String> {
    let mut a = Args { port: DEFAULT_PORT, fake: false, fake_noise_db: -70.0, origins: Vec::new(), list: false };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        let mut value = |name: &str| it.next().ok_or(format!("{name} needs a value")); // ai-text
        match arg.as_str() {
            "--port" => a.port = value("--port")?.parse().map_err(|_| "--port must be a number")?, // ai-text
            "--allow-origin" => a.origins.push(value("--allow-origin")?.trim_end_matches('/').to_string()),
            "--fake-device" => a.fake = true,
            "--fake-noise-db" => {
                a.fake_noise_db = value("--fake-noise-db")?.parse().map_err(|_| "--fake-noise-db must be a number")? // ai-text
            }
            "--list" => a.list = true,
            "-h" | "--help" => {
                println!("{HELP}");
                std::process::exit(0);
            }
            "-V" | "--version" => {
                println!("nt-helper {}", env!("CARGO_PKG_VERSION")); // ai-text
                std::process::exit(0);
            }
            other => return Err(format!("Unknown option {other}. Try --help.")), // ai-text
        }
    }
    Ok(a)
}

fn make_backend(fake: bool, noise_db: f32) -> Result<Box<dyn Backend>, String> {
    if fake {
        return Ok(Box::new(fake::FakeBackend::new(noise_db)));
    }
    #[cfg(feature = "asio")]
    {
        Ok(Box::new(asio::AsioBackend::new()?))
    }
    #[cfg(not(feature = "asio"))]
    {
        Err("This build has no ASIO support. Run with --fake-device, or build with the `asio` feature.".into()) // ai-text
    }
}

fn main() {
    let args = match parse_args() {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2);
        }
    };

    // The control thread creates and owns the backend for its whole life.
    let (tx, rx) = mpsc::channel::<Cmd>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
    let ctl_tx = tx.clone();
    let (fake, noise_db) = (args.fake, args.fake_noise_db);
    let control = thread::Builder::new()
        .name("nt-control".into())
        .spawn(move || match make_backend(fake, noise_db) {
            Ok(backend) => {
                let _ = ready_tx.send(Ok(()));
                control::run(backend, rx, ctl_tx);
            }
            Err(e) => {
                let _ = ready_tx.send(Err(e));
            }
        })
        .expect("spawn control thread");
    if let Err(e) = ready_rx.recv().unwrap_or_else(|_| Err("control thread failed".into())) { // ai-text
        eprintln!("{e}");
        let _ = control.join();
        std::process::exit(1);
    }

    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().expect("tokio runtime");

    // Device list (also shown at startup).
    let devices = rt.block_on(async {
        let (reply, r) = tokio::sync::oneshot::channel();
        let _ = tx.send(Cmd::List { reply });
        r.await.map_err(|_| "control thread stopped".to_string()).and_then(|r| r.map_err(|e| e.message)) // ai-text
    });
    let print_devices = |devices: &[protocol::DeviceInfo]| {
        if devices.is_empty() {
            println!("  (no ASIO input devices found: is your interface's ASIO driver installed?)"); // ai-text
        }
        for d in devices {
            println!("  {}  ({} inputs, {} Hz)", d.name, d.inputs, d.default_sample_rate); // ai-text
        }
    };
    if args.list {
        match &devices {
            Ok((_, d)) => print_devices(d),
            Err(e) => eprintln!("{e}"),
        }
        let _ = tx.send(Cmd::Shutdown);
        let _ = control.join();
        return;
    }

    let mut allowed: Vec<String> = DEV_ORIGINS.iter().map(|s| s.to_string()).collect();
    if let Some(site) = option_env!("NT_SITE_ORIGIN") {
        allowed.extend(site.split(',').map(|s| s.trim().trim_end_matches('/').to_string()).filter(|s| !s.is_empty()));
    }
    allowed.extend(args.origins.iter().cloned());

    let result = rt.block_on(async {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", args.port))
            .await
            .map_err(|e| format!("Cannot listen on 127.0.0.1:{}: {e}. Is another helper already running?", args.port))?; // ai-text
        println!("NoteTrainer helper {}", env!("CARGO_PKG_VERSION")); // ai-text
        println!("{} input devices:", if args.fake { "Fake" } else { "ASIO" }); // ai-text
        match &devices {
            Ok((_, d)) => print_devices(d),
            Err(e) => println!("  could not list devices: {e}"), // ai-text
        }
        println!("Listening on ws://127.0.0.1:{} for: {}", args.port, allowed.join(", ")); // ai-text
        println!("In NoteTrainer, open Settings > ASIO helper. Press Ctrl+C here to quit."); // ai-text
        let server = server::Server { listener, allowed: Arc::new(allowed), ctl: tx.clone() };
        tokio::select! {
            _ = server.run() => {}
            _ = shutdown_signal() => println!("Shutting down..."), // ai-text
        }
        Ok::<(), String>(())
    });

    let _ = tx.send(Cmd::Shutdown);
    let _ = control.join(); // closes the device on its own thread
    if let Err(e) = result {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

async fn shutdown_signal() {
    #[cfg(windows)]
    {
        use tokio::signal::windows;
        let mut close = windows::ctrl_close().expect("console close handler");
        let mut brk = windows::ctrl_break().expect("ctrl-break handler");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = close.recv() => {}
            _ = brk.recv() => {}
        }
    }
    #[cfg(not(windows))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
