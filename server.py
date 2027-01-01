import asyncio
import json
import os
import socket
from pathlib import Path
from typing import Dict, Optional
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

app = FastAPI(title="LocalVault P2P")

# Vercel ba onno domain theke connect korar jonno CORS enable kora holo
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# rooms[room_code][peer_id] = {"ws": WebSocket, "name": str}
rooms: Dict[str, Dict[str, dict]] = {}
active_binary_target: Dict[str, Dict[str, Optional[str]]] = {}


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
    # Snapshot niye loop korbo jate iteration error na hoy
    snapshot = list(peer_map.items())
    peer_list = [{"id": pid, "name": info["name"]} for pid, info in snapshot]
    dead_peers = []

    for pid, info in snapshot:
        try:
            payload = {
                "type": "peers-update",
                "peers": [p for p in peer_list if p["id"] != pid],
                "count": len(peer_list),
            }
            await info["ws"].send_text(json.dumps(payload))
        except Exception:
            dead_peers.append(pid)

    for dp in dead_peers:
        peer_map.pop(dp, None)


async def send_json(room: str, sender_id: str, message: str, target_id: Optional[str] = None):
    if room not in rooms:
        return
    peer_map = rooms[room]
    if target_id and target_id != "all":
        target = peer_map.get(target_id)
        if target:
            try:
                await target["ws"].send_text(message)
            except Exception:
                peer_map.pop(target_id, None)
        return

    for pid, info in list(peer_map.items()):
        if pid != sender_id:
            try:
                await info["ws"].send_text(message)
            except Exception:
                peer_map.pop(pid, None)


async def send_bytes(room: str, sender_id: str, data: bytes, target_id: Optional[str] = None):
    if room not in rooms:
        return
    peer_map = rooms[room]
    if target_id and target_id != "all":
        target = peer_map.get(target_id)
        if target:
            try:
                await target["ws"].send_bytes(data)
            except Exception:
                peer_map.pop(target_id, None)
        return

    for pid, info in list(peer_map.items()):
        if pid != sender_id:
            try:
                await info["ws"].send_bytes(data)
            except Exception:
                peer_map.pop(pid, None)


async def heartbeat_loop(websocket: WebSocket):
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
    active_binary_target.setdefault(room, {})
    rooms[room][peer_id] = {"ws": websocket, "name": name}
    active_binary_target[room][peer_id] = None

    print(f"[+] {name} ({peer_id}) joined room {room}. Total: {len(rooms[room])}")
    await broadcast_peers_update(room)

    ping_task = asyncio.create_task(heartbeat_loop(websocket))

    try:
        while True:
            msg = await websocket.receive()
            if msg.get("type") == "websocket.disconnect":
                break
            if "text" in msg and msg["text"] is not None:
                try:
                    data = json.loads(msg["text"])
                except Exception:
                    continue

                if data.get("type") == "pong":
                    continue

                target_id = data.get("targetId")
                if data.get("type") == "file-meta":
                    active_binary_target[room][peer_id] = target_id
                elif data.get("type") in ("file-end", "file-cancel"):
                    await send_json(room, peer_id, msg["text"], active_binary_target[room].get(peer_id))
                    active_binary_target[room][peer_id] = None
                    continue

                await send_json(room, peer_id, msg["text"], target_id)
            elif "bytes" in msg and msg["bytes"] is not None:
                await send_bytes(room, peer_id, msg["bytes"], active_binary_target[room].get(peer_id))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        ping_task.cancel()
        if room in active_binary_target:
            active_binary_target[room].pop(peer_id, None)
        if room in rooms:
            rooms[room].pop(peer_id, None)
            print(f"[-] {name} ({peer_id}) left room {room}.")
            if not rooms[room]:
                rooms.pop(room, None)
                active_binary_target.pop(room, None)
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
