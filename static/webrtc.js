class VaultP2P {
  constructor(roomCode, callbacks) {
    this.cb = callbacks;
    this.roomCode = roomCode.toUpperCase().trim();
    this.peerId = Math.random().toString(36).substring(2, 6).toUpperCase();
    this.deviceName = this.detectDeviceName();
    this.ws = null;
    this.incomingFile = null;
    this.CHUNK_SIZE = 64 * 1024;
    this.isConnected = false;
    this.shouldReconnect = true;
    this.cancelRequested = false;
    this.lastPeerCount = 0;
  }

  detectDeviceName() {
    const ua = navigator.userAgent;
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/iPad/i.test(ua)) return "iPad";
    if (/Android/i.test(ua)) return "Android";
    if (/Windows/i.test(ua)) return "Windows PC";
    if (/Macintosh/i.test(ua)) return "Mac";
    if (/Linux/i.test(ua)) return "Linux PC";
    return `Device-${this.peerId}`;
  }

  disconnect() {
    this.shouldReconnect = false;
    this.cancelRequested = true;
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  cancelTransfer() {
    this.cancelRequested = true;
  }

  connectSignaling() {
    this.shouldReconnect = true;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const nameParam = encodeURIComponent(this.deviceName);
    const wsUrl = `${proto}://${location.host}/ws/${encodeURIComponent(this.roomCode)}/${this.peerId}?name=${nameParam}`;

    this.ws = new WebSocket(wsUrl);
    this.ws.binaryType = "arraybuffer";

    this.ws.onopen = () => {
      this.cb.onStatus(`Room ${this.roomCode} • Waiting`, false);
    };

    this.ws.onerror = () => {
      this.cb.onStatus("Connection error", false);
    };

    this.ws.onclose = () => {
      this.isConnected = false;
      if (!this.shouldReconnect) return;
      this.cb.onStatus("Reconnecting...", false);
      setTimeout(() => {
        if (this.shouldReconnect) this.connectSignaling();
      }, 2000);
    };

    this.ws.onmessage = async (event) => {
      if (typeof event.data === "string") {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === "ping") {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: "pong" }));
          }
          return;
        }

        if (msg.type === "peers-update") {
          const others = Array.isArray(msg.peers) ? msg.peers : [];
          const count = Number(msg.count || others.length + 1);
          this.isConnected = others.length > 0;

          if (others.length > this.lastPeerCount && others.length > 0) {
            this.cb.onToast(`${others[others.length - 1].name} joined`);
          }
          this.lastPeerCount = others.length;

          this.cb.onPeersList(others);
          if (this.isConnected) {
            this.cb.onStatus(`Connected (${count} online)`, true);
            this.cb.onPeerChange(others.map((p) => p.name).join(", "));
          } else {
            this.cb.onStatus(`Room ${this.roomCode} • Waiting`, false);
            this.cb.onPeerChange("None");
          }
        } else if (msg.type === "chat") {
          this.cb.onChatMessage(msg.text, "peer", msg.senderName, !!msg.burn);
        } else if (msg.type === "file-meta") {
          this.incomingFile = {
            name: msg.name,
            size: msg.size,
            mime: msg.mime || "application/octet-stream",
            received: 0,
            chunks: [],
            startTime: Date.now(),
          };
        } else if (msg.type === "file-cancel") {
          this.incomingFile = null;
          this.cb.onTransferEnd();
          this.cb.onToast("Transfer cancelled");
        } else if (msg.type === "file-end" && this.incomingFile) {
          const blob = new Blob(this.incomingFile.chunks, { type: this.incomingFile.mime });
          this.cb.onFileReceived(this.incomingFile.name, this.incomingFile.size, this.incomingFile.mime, blob);
          this.incomingFile = null;
          this.cb.onTransferEnd();
        }
      } else if (event.data instanceof ArrayBuffer && this.incomingFile) {
        this.incomingFile.chunks.push(event.data);
        this.incomingFile.received += event.data.byteLength;
        this.cb.onProgress(
          this.incomingFile.name,
          this.incomingFile.received,
          this.incomingFile.size,
          this.incomingFile.startTime
        );
      }
    };
  }

  sendChat(text, burn = false, targetId = "all") {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.cb.onToast("Not connected to server");
      return;
    }
    this.ws.send(
      JSON.stringify({
        type: "chat",
        senderName: this.deviceName,
        text: text,
        burn: burn,
        targetId: targetId,
      })
    );
    this.cb.onChatMessage(text, "me", this.deviceName, burn);
  }

  async sendFiles(fileList, targetId = "all") {
    for (const file of fileList) {
      if (this.cancelRequested) {
        this.cancelRequested = false;
        break;
      }
      await this.sendFile(file, targetId);
    }
  }

  async sendFile(file, targetId = "all") {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.cb.onToast("Not connected to server");
      return;
    }
    this.cancelRequested = false;

    this.ws.send(
      JSON.stringify({
        type: "file-meta",
        senderName: this.deviceName,
        name: file.name,
        size: file.size,
        mime: file.type || "application/octet-stream",
        targetId: targetId,
      })
    );

    let offset = 0;
    const startTime = Date.now();

    while (offset < file.size) {
      if (this.cancelRequested) {
        this.ws.send(JSON.stringify({ type: "file-cancel" }));
        this.cb.onTransferEnd();
        this.cb.onToast("Transfer cancelled");
        return;
      }

      const slice = file.slice(offset, offset + this.CHUNK_SIZE);
      const buf = await slice.arrayBuffer();

      while (this.ws.bufferedAmount > 1024 * 1024 * 2) {
        await new Promise((r) => setTimeout(r, 15));
      }

      this.ws.send(buf);
      offset += buf.byteLength;
      this.cb.onProgress(file.name, offset, file.size, startTime);
    }

    this.ws.send(JSON.stringify({ type: "file-end" }));
    this.cb.onTransferEnd();
    this.cb.onToast(`Sent ${file.name}`);
  }
}
