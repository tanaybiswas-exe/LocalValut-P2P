class VaultP2P {
  constructor(callbacks) {
    this.cb = callbacks;
    this.peerId = Math.random().toString(36).substring(2, 7).toUpperCase();
    this.ws = null;
    this.incomingFile = null;
    this.CHUNK_SIZE = 64 * 1024; // 64KB chunks
    this.isConnected = false;
  }

  connectSignaling() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/ws/${this.peerId}`);
    this.ws.binaryType = "arraybuffer";

    this.ws.onopen = () => {
      this.cb.onStatus("Connected to Hub (Waiting for devices...)", false);
    };

    this.ws.onclose = () => {
      this.isConnected = false;
      this.cb.onStatus("Disconnected — Retrying...", false);
      setTimeout(() => this.connectSignaling(), 2000);
    };

    this.ws.onmessage = async (event) => {
      if (typeof event.data === "string") {
        const msg = JSON.parse(event.data);

        if (msg.type === "peers-update") {
          const others = msg.peers || [];
          this.isConnected = others.length > 0;
          if (this.isConnected) {
            this.cb.onStatus(`Connected (${msg.count} devices online)`, true);
            this.cb.onPeerChange(others.join(", "));
          } else {
            this.cb.onStatus("Waiting for another device...", false);
            this.cb.onPeerChange("Waiting...");
          }
        } else if (msg.type === "chat") {
          this.cb.onChatMessage(msg.text, "peer", msg.sender);
        } else if (msg.type === "file-meta") {
          this.incomingFile = {
            name: msg.name,
            size: msg.size,
            mime: msg.mime || "application/octet-stream",
            received: 0,
            chunks: [],
            startTime: Date.now(),
          };
        } else if (msg.type === "file-end" && this.incomingFile) {
          const blob = new Blob(this.incomingFile.chunks, {
            type: this.incomingFile.mime,
          });
          this.cb.onFileReceived(this.incomingFile.name, blob);
          this.incomingFile = null;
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

  async sendChat(text) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: "chat",
        sender: this.peerId,
        text: text,
      })
    );
    this.cb.onChatMessage(text, "me", this.peerId);
  }

  async sendFile(file) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    this.ws.send(
      JSON.stringify({
        type: "file-meta",
        sender: this.peerId,
        name: file.name,
        size: file.size,
        mime: file.type || "application/octet-stream",
      })
    );

    let offset = 0;
    const startTime = Date.now();

    while (offset < file.size) {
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
  }
}
