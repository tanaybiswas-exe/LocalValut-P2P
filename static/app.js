const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const securityBadge = document.getElementById("securityBadge");
const myDeviceNameEl = document.getElementById("myDeviceName");
const connectedPeerEl = document.getElementById("connectedPeer");
const lanUrlEl = document.getElementById("lanUrl");
const roomInput = document.getElementById("roomInput");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const copyLinkBtn = document.getElementById("copyLinkBtn");
const soundToggle = document.getElementById("soundToggle");
const soundIconOn = document.getElementById("soundIconOn");
const soundIconOff = document.getElementById("soundIconOff");
const dropOverlay = document.getElementById("dropOverlay");
const toastContainer = document.getElementById("toastContainer");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const syncClipboardBtn = document.getElementById("syncClipboardBtn");
const burnToggle = document.getElementById("burnToggle");
const progressWrap = document.getElementById("progressWrap");
const transferFileName = document.getElementById("transferFileName");
const transferStats = document.getElementById("transferStats");
const progressFill = document.getElementById("progressFill");
const cancelTransferBtn = document.getElementById("cancelTransferBtn");
const receivedFiles = document.getElementById("receivedFiles");
const chatMessages = document.getElementById("chatMessages");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const sendBtn = document.getElementById("sendBtn");

let baseShareOrigin = window.location.origin;
let p2p = null;
let soundEnabled = true;

if (window.location.protocol === "https:") {
  securityBadge.textContent = "TLS Encrypted";
}

function playPopSound() {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(620, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {}
}

function showToast(text) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundIconOn.classList.toggle("hidden", !soundEnabled);
  soundIconOff.classList.toggle("hidden", soundEnabled);
});

function generateRoomCode() {
  return "V" + Math.floor(1000 + Math.random() * 9000);
}

const urlParams = new URLSearchParams(window.location.search);
let currentRoom = (urlParams.get("room") || generateRoomCode()).toUpperCase();
roomInput.value = currentRoom;

function getShareUrl() {
  return `${baseShareOrigin}/?room=${encodeURIComponent(currentRoom)}`;
}

function updateQR() {
  const fullUrl = getShareUrl();
  lanUrlEl.textContent = fullUrl;
  const qrContainer = document.getElementById("qrcode");
  qrContainer.innerHTML = "";
  if (window.QRCode) {
    new QRCode(qrContainer, { text: fullUrl, width: 180, height: 180 });
  }
}

function initP2P(roomCode) {
  if (p2p) p2p.disconnect();
  currentRoom = roomCode.toUpperCase().trim() || generateRoomCode();
  roomInput.value = currentRoom;

  p2p = new VaultP2P(currentRoom, {
    onStatus(text, isOnline) {
      statusText.textContent = text;
      const dot = statusBadge.querySelector(".dot");
      dot.className = `dot ${isOnline ? "online" : "offline"}`;
      sendBtn.disabled = !isOnline;
    },
    onPeerChange(peerText) {
      connectedPeerEl.textContent = peerText || "None";
    },
    onToast(msg) {
      showToast(msg);
      playPopSound();
    },
    onTransferEnd() {
      progressWrap.classList.add("hidden");
      progressFill.style.width = "0%";
    },
    onChatMessage(text, sender, senderName, burn) {
      const empty = chatMessages.querySelector(".msg-empty");
      if (empty) empty.remove();

      const div = document.createElement("div");
      div.className = `msg ${sender} ${burn ? "burn" : ""}`;

      const body = document.createElement("div");
      body.textContent = text;

      const foot = document.createElement("div");
      foot.className = "msg-foot";
      const label = document.createElement("span");
      label.textContent = `${sender === "me" ? "You" : senderName}${burn ? " • 5s" : ""}`;

      const copyBtn = document.createElement("button");
      copyBtn.className = "copy-btn";
      copyBtn.type = "button";
      copyBtn.textContent = "Copy";
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text);
          copyBtn.textContent = "Copied";
          setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
          if (burn && sender === "peer") setTimeout(() => div.remove(), 5000);
        } catch {}
      };

      foot.appendChild(label);
      foot.appendChild(copyBtn);
      div.appendChild(body);
      div.appendChild(foot);
      chatMessages.appendChild(div);
      chatMessages.scrollTop = chatMessages.scrollHeight;

      if (sender === "peer") {
        playPopSound();
        if (burn) setTimeout(() => div.remove(), 5000);
      }
    },
    onProgress(name, current, total, startTime) {
      progressWrap.classList.remove("hidden");
      const pct = Math.min(100, Math.round((current / total) * 100));
      const elapsed = Math.max(0.01, (Date.now() - startTime) / 1000);
      const mbps = (current / (1024 * 1024) / elapsed).toFixed(2);
      transferFileName.textContent = name;
      transferStats.textContent = `${pct}% • ${mbps} MB/s`;
      progressFill.style.width = `${pct}%`;
    },
    onFileReceived(name, size, mime, blob) {
      playPopSound();
      showToast(`Received ${name}`);
      const url = URL.createObjectURL(blob);

      const item = document.createElement("div");
      item.className = "file-item";

      const top = document.createElement("div");
      top.className = "file-item-top";
      top.innerHTML = `
        <div class="file-meta">
          <strong>${name}</strong>
          <span>${formatBytes(size)}</span>
        </div>
        <a class="dl-link" href="${url}" download="${name}">Download</a>
      `;
      item.appendChild(top);

      if (mime && mime.startsWith("image/")) {
        const img = document.createElement("img");
        img.src = url;
        img.className = "media-preview";
        item.appendChild(img);
      } else if (mime && mime.startsWith("video/")) {
        const video = document.createElement("video");
        video.src = url;
        video.controls = true;
        video.className = "media-preview";
        item.appendChild(video);
      } else if (mime && mime.startsWith("audio/")) {
        const audio = document.createElement("audio");
        audio.src = url;
        audio.controls = true;
        audio.className = "media-preview";
        item.appendChild(audio);
      }

      receivedFiles.prepend(item);
    },
  });

  myDeviceNameEl.textContent = p2p.deviceName;
  p2p.connectSignaling();
  updateQR();
}

fetch("/api/info")
  .then((r) => r.json())
  .then((info) => {
    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    baseShareOrigin = isLocalhost ? info.url : window.location.origin;
    initP2P(currentRoom);
  })
  .catch(() => initP2P(currentRoom));

joinRoomBtn.addEventListener("click", () => {
  const code = roomInput.value.trim().toUpperCase();
  if (code) {
    window.history.replaceState({}, "", `/?room=${encodeURIComponent(code)}`);
    initP2P(code);
  }
});

copyLinkBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(getShareUrl());
    showToast("Room link copied");
  } catch {}
});

cancelTransferBtn.addEventListener("click", () => {
  if (p2p) p2p.cancelTransfer();
});

syncClipboardBtn.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) return showToast("Clipboard is empty");
    p2p.sendChat(text, burnToggle.checked);
  } catch {
    showToast("Clipboard access blocked");
  }
});

// Dropzone & Full-Window Drag Overlay
dropzone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  if (fileInput.files.length && p2p) p2p.sendFiles(fileInput.files);
  fileInput.value = "";
});

let dragCounter = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.remove("hidden");
});
window.addEventListener("dragleave", (e) => {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    dropOverlay.classList.add("hidden");
  }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add("hidden");
  if (e.dataTransfer.files.length && p2p) p2p.sendFiles(e.dataTransfer.files);
});

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = chatInput.value.trim();
  if (!val || !p2p) return;
  p2p.sendChat(val, burnToggle.checked);
  chatInput.value = "";
});
