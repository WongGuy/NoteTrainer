//! WebSocket server on 127.0.0.1. Pages from allowed origins may connect; any
//! number may list devices, one at a time owns the audio stream (the newest wins).

use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::mpsc::Sender;
use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::Message;

use crate::control::{Cmd, OpenReq};
use crate::protocol::{ClientMsg, HelperError, Out, ServerMsg, PROTOCOL};

pub struct Server {
    pub listener: TcpListener,
    pub allowed: Arc<Vec<String>>,
    pub ctl: Sender<Cmd>,
}

static NEXT_CLIENT: AtomicU64 = AtomicU64::new(1);

impl Server {
    pub async fn run(self) {
        loop {
            let (tcp, peer) = match self.listener.accept().await {
                Ok(x) => x,
                Err(e) => {
                    eprintln!("accept failed: {e}"); // ai-text
                    continue;
                }
            };
            if !peer.ip().is_loopback() {
                continue;
            }
            let _ = tcp.set_nodelay(true); // events are tiny; send them now
            let allowed = self.allowed.clone();
            let ctl = self.ctl.clone();
            tokio::spawn(async move {
                if let Err(e) = serve(tcp, allowed, ctl).await {
                    eprintln!("connection closed: {e}"); // ai-text
                }
            });
        }
    }
}

async fn serve(tcp: TcpStream, allowed: Arc<Vec<String>>, ctl: Sender<Cmd>) -> Result<(), String> {
    let mut origin = None::<String>;
    let check = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
        // Browsers always send Origin; refuse pages that are not Turtlepick.
        // (Local programs without an Origin could reach the device directly anyway.)
        if let Some(o) = req.headers().get("origin").and_then(|v| v.to_str().ok()) {
            origin = Some(o.to_string());
            if !allowed.iter().any(|a| a == o) {
                let mut r = ErrorResponse::new(Some(format!("Origin {o} is not allowed"))); // ai-text
                *r.status_mut() = StatusCode::FORBIDDEN;
                return Err(r);
            }
        }
        Ok(resp)
    };
    let ws = tokio_tungstenite::accept_hdr_async(tcp, check).await.map_err(|e| e.to_string())?;
    let who = origin.unwrap_or_else(|| "a local program".into()); // ai-text
    let client = NEXT_CLIENT.fetch_add(1, Relaxed);
    let (mut sink, mut stream) = ws.split();
    let (out, mut out_rx) = mpsc::unbounded_channel::<Out>();

    let writer = tokio::spawn(async move {
        while let Some(m) = out_rx.recv().await {
            let msg = match m {
                Out::Text(s) => Message::text(s),
                Out::Binary(b) => Message::binary(b),
            };
            if sink.send(msg).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let mut announced = false;
    while let Some(msg) = stream.next().await {
        let text = match msg {
            Ok(Message::Text(t)) => t,
            Ok(Message::Close(_)) | Err(_) => break,
            Ok(_) => continue,
        };
        let msg: ClientMsg = match serde_json::from_str(&text) {
            Ok(m) => m,
            Err(e) => {
                let _ = out.send(HelperError::new("bad_request", e.to_string()).to_out());
                continue;
            }
        };
        match msg {
            ClientMsg::Hello { .. } => {
                if !announced {
                    println!("Page connected from {who}"); // ai-text
                    announced = true;
                }
                let (reply, rx) = oneshot::channel();
                let _ = ctl.send(Cmd::List { reply });
                let _ = out.send(match rx.await {
                    Ok(Ok((fake, devices))) => Out::Text(ServerMsg::Hello { version: PROTOCOL, fake, devices: &devices }.json()),
                    Ok(Err(e)) => e.to_out(),
                    Err(_) => HelperError::new("failed", "helper is shutting down").to_out(), // ai-text
                });
            }
            ClientMsg::Open { device, channel, buffer_size, params, chords } => {
                let (reply, rx) = oneshot::channel();
                let req = OpenReq { device, channel, buffer_size, params, chords: chords.chords() };
                let _ = ctl.send(Cmd::Open { client, req, out: out.clone(), reply });
                let _ = out.send(match rx.await {
                    Ok(Ok(opened)) => Out::Text(ServerMsg::Opened(&opened).json()),
                    Ok(Err(e)) => {
                        eprintln!("Open failed: {}", e.message); // ai-text
                        e.to_out()
                    }
                    Err(_) => HelperError::new("failed", "helper is shutting down").to_out(), // ai-text
                });
            }
            ClientMsg::Params { params, chords } => {
                let _ = ctl.send(Cmd::Params { client, params, chords: chords.chords() });
            }
            ClientMsg::Close => {
                let _ = ctl.send(Cmd::Close { client });
                let _ = out.send(Out::Text(ServerMsg::Closed { reason: "closed by the page" }.json())); // ai-text
            }
            ClientMsg::FakePluck { midi, amp, voice } => {
                let _ = ctl.send(Cmd::FakePluck { midi, amp, voice });
            }
        }
    }
    let _ = ctl.send(Cmd::Close { client });
    writer.abort();
    if announced {
        println!("Page disconnected ({who})"); // ai-text
    }
    Ok(())
}
