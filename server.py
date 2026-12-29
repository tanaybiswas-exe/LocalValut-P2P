import socket
from typing import Dict
from pathlib import Path
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
import uvicorn

app = FastAPI(title="LocalVault P2P Hub")

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# All connected devices (PC, Mobile, Tablet - unlimited)
active_peers: Dict[str, WebSocket] = {}


def get_local_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
    except Exception:
        ip = "127.0.0.1"
    finally:
        s.close()
    return ip


@app.get("/")
async def serve_index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/api/info")
async def get_info():
    ip = get_local_ip()
    return JSONResponse({"ip": ip, "port": 8000, "url": f"http://{ip}:8000"})


async def broadcast_json(sender_id: str, message: str):
    """Send text/JSON message to all other connected devices."""
    for pid, ws in list(active_peers.items()):
        if pid != sender_id:
            try:
                await ws.send_text(message)
            except Exception:
                active_peers.pop(pid, None)


async def broadcast_bytes(sender_id: str, data: bytes):
    """Relay binary file chunks to all other connected devices."""
    for pid, ws in list(active_peers.items()):
        if pid != sender_id:
            try:
                await ws.send_bytes(data)
            except Exception:
                active_peers.pop(pid, None)


@app.websocket("/ws/{peer_id}")
async def websocket_endpoint(websocket: WebSocket, peer_id: str):
    await websocket.accept()
    active_peers[peer_id] = websocket

    # Send updated peer count & list to everyone
    peer_list = list(active_peers.keys())
    import json
    for pid, ws in list(active_peers.items()):
        try:
            await ws.send_text(json.dumps({
                "type": "peers-update",
                "peers": [p for p in peer_list if p != pid],
                "count": len(peer_list)
            }))
        except Exception:
            pass

    try:
        while True:
            msg = await websocket.receive()
            if "text" in msg and msg["text"] is not None:
                await broadcast_json(peer_id, msg["text"])
            elif "bytes" in msg and msg["bytes"] is not None:
                await broadcast_bytes(peer_id, msg["bytes"])
    except WebSocketDisconnect:
        pass
    finally:
        active_peers.pop(peer_id, None)
        peer_list = list(active_peers.keys())
        import json
        for pid, ws in list(active_peers.items()):
            try:
                await ws.send_text(json.dumps({
                    "type": "peers-update",
                    "peers": [p for p in peer_list if p != pid],
                    "count": len(peer_list)
                }))
            except Exception:
                pass


if __name__ == "__main__":
    local_ip = get_local_ip()
    print("\n" + "=" * 54)
    print("  LocalVault P2P Multi-Device Hub Running!")
    print(f"  PC URL   : http://localhost:8000")
    print(f"  LAN URL  : http://{local_ip}:8000")
    print("=" * 54 + "\n")
    uvicorn.run(app, host="0.0.0.0", port=8000)
