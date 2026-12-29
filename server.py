import socket
import json
from pathlib import Path
from typing import Dict
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
import uvicorn

app = FastAPI(title="LocalVault P2P")

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# Store active signaling peers by peer_id
active_peers: Dict[str, WebSocket] = {}


def get_local_ip() -> str:
    """Detect local LAN IP address without sending external traffic."""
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


@app.websocket("/ws/{peer_id}")
async def websocket_endpoint(websocket: WebSocket, peer_id: str):
    await websocket.accept()
    active_peers[peer_id] = websocket

    # Notify others about new peer
    for pid, ws in list(active_peers.items()):
        if pid != peer_id:
            try:
                await ws.send_text(json.dumps({"type": "peer-joined", "peerId": peer_id}))
            except Exception:
                pass

    # Send existing peers list to newcomer
    existing = [pid for pid in active_peers.keys() if pid != peer_id]
    await websocket.send_text(json.dumps({"type": "peers-list", "peers": existing}))

    try:
        while True:
            data = await websocket.receive_text()
            message = json.loads(data)
            target = message.get("target")
            message["from"] = peer_id

            if target and target in active_peers:
                await active_peers[target].send_text(json.dumps(message))
    except WebSocketDisconnect:
        pass
    finally:
        active_peers.pop(peer_id, None)
        for pid, ws in list(active_peers.items()):
            try:
                await ws.send_text(json.dumps({"type": "peer-left", "peerId": peer_id}))
            except Exception:
                pass


if __name__ == "__main__":
    local_ip = get_local_ip()
    print("\n" + "=" * 52)
    print("  🚀 LocalVault P2P Server Running!")
    print(f"  💻 PC URL   : http://localhost:8000")
    print(f"  📱 LAN URL  : http://{local_ip}:8000")
    print("=" * 52 + "\n")
    uvicorn.run(app, host="0.0.0.0", port=8000)