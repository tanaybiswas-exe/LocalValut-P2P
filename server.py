import asyncio
import json
import os
import socket
from pathlib import Path
from typing import Dict
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

app = FastAPI(title="LocalVault P2P")

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# rooms[room_code][peer_id] = {"ws": WebSocket, "name": str}
rooms: Dict[str, Dict[str, dict]] = {}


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
    port = int(os.environ.get("PORT", 8000))
    return JSONResponse({"ip": ip, "port": port, "url": f"http://{ip}:{port}"})


async def broadcast_peers_update(room: str):
    if room not in rooms:
        return
    peer_map = rooms[room]
    peer_list = [{"id": pid, "name": info["name"]} for pid, info in peer_map.items()]
    for pid, info in list(peer_map.items()):
        try:
            await info["ws"].send_text(
                json.dumps({
                    "type": "peers-update",
                    "peers": [p for p in peer_list if p["id"] != pid],
                    "count": len(peer_list),
                })
            )
        except Exception:
            peer_map.pop(pid, None)


async def broadcast_json(room: str, sender_id: str, message: str):
    if room not in rooms:
        return
    for pid, info in list(rooms[room].items()):
        if pid != sender_id:
            try:
                await info["ws"].send_text(message)
            except Exception:
                rooms[room].pop(pid, None)


async def broadcast_bytes(room: str, sender_id: str, data: bytes):
    if room not in rooms:
        return
    for pid, info in list(rooms[room].items()):
        if pid != sender_id:
            try:
                await info["ws"].send_bytes(data)
            except Exception:
                rooms[room].pop(pid, None)


async def heartbeat_loop(websocket: WebSocket):
    """Keep connection alive and clean up ghost peers."""
    try:
        while True:
            await asyncio.sleep(15)
            await websocket.send_text(json.dumps({"type": "ping"}))
    except Exception:
        pass


@app.websocket("/ws/{room}/{peer_id}")
async def websocket_endpoint(websocket: WebSocket, room: str, peer_id: str, name: str = "Device"):
    await websocket.accept()
    room = room.upper().strip() or "DEFAULT"
    rooms.setdefault(room, {})
    rooms[room][peer_id] = {"ws": websocket, "name": name}
    await broadcast_peers_update(room)

    ping_task = asyncio.create_task(heartbeat_loop(websocket))

    try:
        while True:
            msg = await websocket.receive()
            if msg.get("type") == "websocket.disconnect":
                break
            if "text" in msg and msg["text"] is not None:
                data = json.loads(msg["text"])
                if data.get("type") == "pong":
                    continue
                await broadcast_json(room, peer_id, msg["text"])
            elif "bytes" in msg and msg["bytes"] is not None:
                await broadcast_bytes(room, peer_id, msg["bytes"])
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        ping_task.cancel()
        if room in rooms:
            rooms[room].pop(peer_id, None)
            if not rooms[room]:
                rooms.pop(room, None)
            else:
                await broadcast_peers_update(room)


if __name__ == "__main__":
    local_ip = get_local_ip()
    port = int(os.environ.get("PORT", 8000))
    print("\n" + "=" * 54)
    print("  LocalVault P2P Running")
    print(f"  Local : http://localhost:{port}")
    print(f"  LAN   : http://{local_ip}:{port}")
    print("=" * 54 + "\n")
    uvicorn.run(app, host="0.0.0.0", port=port)
