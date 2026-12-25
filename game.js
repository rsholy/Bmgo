// ISLAND: LOST — Beta 0.5 (game.js)
const INDEX_KEY = "island_lost_0_5_worlds";
let currentWorldId = null;

function getWorlds() {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY) || "[]"); } catch { return []; }
}
function setWorlds(list) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); } catch {}
}
function worldSaveKey(id) {
  return `island_lost_0_5_save_${id}`;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function renderWorldList() {
  const wrap = document.getElementById("world-list");
  if (!wrap) return;
  const worlds = getWorlds();
  if (!worlds.length) {
    wrap.innerHTML = `<div class="world-item"><span>No worlds yet — create one above.</span></div>`;
    return;
  }
  wrap.innerHTML = worlds.map((w) => `
    <div class="world-item">
      <div><b>${escapeHtml(w.name)}</b> <small style="opacity:.7">· Seed ${w.seed}</small></div>
      <div class="world-actions">
        <button type="button" onclick="openWorld('${w.id}')">Play</button>
        <button type="button" class="danger" onclick="deleteWorld('${w.id}')">Delete</button>
      </div>
    </div>
  `).join("");
}

function createWorld() {
  const input = document.getElementById("new-world-name");
  const worlds = getWorlds();
  const name = (input?.value || "").trim() || `Island ${worlds.length + 1}`;
  const id = `w_${Date.now()}`;
  const seed = Math.floor(10000 + Math.random() * 90000);
  worlds.unshift({ id, name, seed });
  setWorlds(worlds);
  if (input) input.value = "";
  renderWorldList();
  openWorld(id);
}

function deleteWorld(id) {
  setWorlds(getWorlds().filter((w) => w.id !== id));
  try { localStorage.removeItem(worldSaveKey(id)); } catch {}
  if (currentWorldId === id) currentWorldId = null;
  renderWorldList();
}

function openWorld(id) {
  currentWorldId = id;
  document.getElementById("title-screen")?.classList.add("hidden");
  document.body.classList.add("in-game");
  resetStateForLoad();
  loadGame();
  if (activeScene) activeScene.scene.restart();
}

function returnToHome() {
  saveGame();
  stopAllMovement();
  closePanels();
  firstPerson = false;
  document.body.classList.remove("fp-mode", "in-game");
  const viewBtn = document.getElementById("toggle-view");
  if (viewBtn) viewBtn.textContent = "👁️ 1st Person";
  document.getElementById("title-screen")?.classList.remove("hidden");
  renderWorldList();
}

// --- Phaser Config ---
const config = {
  type: Phaser.AUTO,
  width: window.innerWidth,
  height: window.innerHeight,
  parent: "game-root",
  backgroundColor: "#165b84",
  pixelArt: true,
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
  physics: { default: "arcade", arcade: { debug: false } },
  scene: { preload, create, update }
};
const game = new Phaser.Game(config);

// --- Core Game State ---
let activeScene = null;
let player, cursors, keys, trees, campfires, caveEntrances, caveNodes;
let islandLayer, caveBg, caveDarkness, nightOverlay;
let spriteReady = false, lastFacing = "down", isCrouching = false;
let inCave = false, isLoadingCave = false, firstPerson = false;
let lastCaveEntrance = { x: 640, y: 480 };

let wood = 0, sticks = 0, stone = 0, coal = 0, coconuts = 0;
let campfireItems = 0, torchCount = 0;
let hasWoodAxe = false, hasStoneAxe = false, hasWoodPick = false, hasStonePick = false;
let hp = 100, day = 1, activeSlot = 0;
let hotbarSlots = [null, null, null, null, null];

const CYCLE_DURATION_MS = 5 * 60 * 1000;
const NIGHT_START_RATIO = 0.7;
let cycleElapsedMs = 0, hpDrainAccumulatorMs = 0, lastHudText = "";

const TILE = 32, MAP_W = 40, MAP_H = 30;
const WORLD_W = MAP_W * TILE, WORLD_H = MAP_H * TILE;
const touchDirs = { up: false, down: false, left: false, right: false };

function resetStateForLoad() {
  wood = sticks = stone = coal = coconuts = campfireItems = torchCount = 0;
  hasWoodAxe = hasStoneAxe = hasWoodPick = hasStonePick = false;
  hp = 100; day = 1; activeSlot = 0; cycleElapsedMs = 0; hpDrainAccumulatorMs = 0;
  inCave = false; isLoadingCave = false; isCrouching = false; lastHudText = "";
  hotbarSlots = [null, null, null, null, null];
  const stopBtn = document.getElementById("btn-stop");
  if (stopBtn) { stopBtn.classList.remove("crouching"); stopBtn.textContent = "STOP"; }
}

// --- Web Audio Synth ---
let audioCtx = null, audioMuted = false, musicTimer = null, musicStep = 0, sfxTimers = [];
function clearPendingSfx() { while (sfxTimers.length) clearTimeout(sfxTimers.pop()); }
function scheduleTone(delayMs, freq, duration, type, gainVal) {
  sfxTimers.push(setTimeout(() => { if (!audioMuted) playTone(freq, duration, type, gainVal); }, delayMs));
}
function unlockAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  if (!musicTimer && audioCtx) startMusicLoop();
}
function playTone(freq, duration = 0.12, type = "square", gainVal = 0.04) {
  if (audioMuted || !audioCtx || audioCtx.state !== "running") return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  g.gain.setValueAtTime(gainVal, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(now); osc.stop(now + duration);
}
function playSfx(kind) {
  unlockAudio();
  if (audioMuted) return;
  if (kind === "wood") { playTone(190, 0.07, "triangle", 0.09); scheduleTone(40, 130, 0.08, "square", 0.05); }
  else if (kind === "stone") { playTone(620, 0.06, "square", 0.06); scheduleTone(35, 840, 0.07, "triangle", 0.05); }
  else if (kind === "place") { playTone(150, 0.1, "sine", 0.1); }
  else if (kind === "eat") { playTone(440, 0.07, "triangle", 0.06); scheduleTone(65, 660, 0.09, "triangle", 0.06); }
}
function startMusicLoop() {
  if (musicTimer) clearInterval(musicTimer);
  const islandMelody = [262, 330, 392, 523, 392, 330, 294, 392];
  const caveMelody = [147, 175, 220, 175, 131, 165, 196, 165];
  musicTimer = setInterval(() => {
    if (audioMuted || !audioCtx || audioCtx.state !== "running") return;
    const notes = inCave ? caveMelody : islandMelody;
    playTone(notes[musicStep % notes.length], inCave ? 0.35 : 0.18, inCave ? "triangle" : "square", inCave ? 0.025 : 0.018);
    musicStep += 1;
  }, inCave ? 520 : 340);
}

// --- Save / Load ---
function saveGame() {
  if (!currentWorldId) return;
  try {
    localStorage.setItem(worldSaveKey(currentWorldId), JSON.stringify({
      wood, sticks, stone, coal, coconuts, campfireItems, torchCount,
      hasWoodAxe, hasStoneAxe, hasWoodPick, hasStonePick,
      hp, day, cycleElapsedMs, activeSlot,
      hotbarIds: hotbarSlots.map((s) => (s ? s.id : null))
    }));
  } catch {}
}
function loadGame() {
  if (!currentWorldId) return;
  try {
    const raw = localStorage.getItem(worldSaveKey(currentWorldId));
    if (!raw) return;
    const d = JSON.parse(raw);
    wood = Number(d.wood) || 0; sticks = Number(d.sticks) || 0; stone = Number(d.stone) || 0;
    coal = Number(d.coal) || 0; coconuts = Number(d.coconuts) || 0;
    campfireItems = Number(d.campfireItems) || 0; torchCount = Number(d.torchCount) || 0;
    hasWoodAxe = Boolean(d.hasWoodAxe); hasStoneAxe = Boolean(d.hasStoneAxe);
    hasWoodPick = Boolean(d.hasWoodPick); hasStonePick = Boolean(d.hasStonePick);
    hp = Math.max(0, Math.min(100, Number(d.hp) || 100));
    day = Math.max(1, Number(d.day) || 1);
    cycleElapsedMs = Number(d.cycleElapsedMs) || 0;
    activeSlot = Math.max(0, Math.min(4, Number(d.activeSlot) || 0));
    if (Array.isArray(d.hotbarIds)) {
      hotbarSlots = d.hotbarIds.slice(0, 5).map((id) => (id ? { id } : null));
      while (hotbarSlots.length < 5) hotbarSlots.push(null);
    }
  } catch {}
}

// --- UI & Held Item ---
function setStatusMessage(text) {
  const el = document.getElementById("message");
  if (el) el.textContent = text;
}
function closePanels() {
  document.getElementById("craft-panel")?.classList.remove("open");
  document.getElementById("bag-panel")?.classList.remove("open");
}
function stopAllMovement() {
  touchDirs.up = touchDirs.down = touchDirs.left = touchDirs.right = false;
  if (player && player.body) player.body.setVelocity(0, 0);
}
function toggleCrouchStop() {
  stopAllMovement();
  isCrouching = !isCrouching;
  const btn = document.getElementById("btn-stop");
  if (btn) { btn.classList.toggle("crouching", isCrouching); btn.textContent = isCrouching ? "CROUCH" : "STOP"; }
  if (player) {
    player.setAlpha(isCrouching ? 0.78 : 1);
    if (spriteReady && player.setDisplaySize) player.setDisplaySize(28, isCrouching ? 31 : 36);
  }
  setStatusMessage(isCrouching ? "Stopped (Crouching)." : "Standing.");
}

function getItemMeta(id) {
  switch (id) {
    case "stone_axe": return hasStoneAxe ? { icon: "🪓", qty: "II" } : null;
    case "wood_axe": return hasWoodAxe ? { icon: "🪓", qty: "I" } : null;
    case "stone_pick": return hasStonePick ? { icon: "⛏️", qty: "II" } : null;
    case "wood_pick": return hasWoodPick ? { icon: "⛏️", qty: "I" } : null;
    case "torch": return torchCount > 0 ? { icon: "🔦", qty: String(torchCount) } : null;
    case "campfire": return campfireItems > 0 ? { icon: "🔥", qty: String(campfireItems) } : null;
    case "coconut": return coconuts > 0 ? { icon: "🥥", qty: String(coconuts) } : null;
    case "wood": return wood > 0 ? { icon: "🪵", qty: String(wood) } : null;
    case "stone": return stone > 0 ? { icon: "🪨", qty: String(stone) } : null;
    case "coal": return coal > 0 ? { icon: "⚫", qty: String(coal) } : null;
    default: return null;
  }
}

function syncHeldItem() {
  const slot = hotbarSlots[activeSlot];
  const meta = slot ? getItemMeta(slot.id) : null;
  const handItem = document.getElementById("hand-item");
  const handView = document.getElementById("hand-view");
  if (handItem) handItem.textContent = meta ? meta.icon : "✋";
  if (handView) {
    const glowing = Boolean(slot && slot.id === "torch" && torchCount > 0);
    handView.style.filter = glowing ? "drop-shadow(0 0 24px rgba(255, 200, 92, 0.95))" : "none";
  }
}

function swingHand() {
  const handView = document.getElementById("hand-view");
  if (!handView) return;
  handView.classList.remove("swing");
  void handView.offsetWidth;
  handView.classList.add("swing");
}

function autoFillEmptyHotbar(id) {
  if (hotbarSlots.some((s) => s && s.id === id)) return;
  const idx = hotbarSlots.findIndex((s) => s === null);
  if (idx !== -1) hotbarSlots[idx] = { id };
}
function assignHotbarSlot(slotIndex, id) {
  for (let i = 0; i < 5; i++) if (i !== slotIndex && hotbarSlots[i]?.id === id) hotbarSlots[i] = null;
  hotbarSlots[slotIndex] = id ? { id } : null;
  activeSlot = slotIndex;
  syncHotbar(); saveGame();
}
function syncHotbar() {
  for (let i = 0; i < 5; i++) {
    const slotEl = document.querySelector(`.hot-slot[data-slot="${i}"]`);
    if (!slotEl) continue;
    slotEl.classList.toggle("active", i === activeSlot);
    const entry = hotbarSlots[i];
    const meta = entry ? getItemMeta(entry.id) : null;
    if (meta) slotEl.innerHTML = `${meta.icon}<span class="qty">${meta.qty}</span>`;
    else { if (entry) hotbarSlots[i] = null; slotEl.innerHTML = ""; }
  }
  syncHeldItem();
}

function syncHud(forceMenus = false) {
  const rem = Math.max(0, Math.ceil((CYCLE_DURATION_MS - (cycleElapsedMs % CYCLE_DURATION_MS)) / 1000));
  const mins = Math.floor(rem / 60), secs = String(rem % 60).padStart(2, "0");
  const isNight = (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS >= NIGHT_START_RATIO;
  const place = inCave ? "⛏️ Cave" : isNight ? "🌙 Night" : "☀️ Day";
  const timeText = `${place} ${day} · ${mins}:${secs}`;
  const hudWood = document.getElementById("hud-wood"), hudHp = document.getElementById("hud-hp"), hudTime = document.getElementById("hud-time");
  if (hudWood) hudWood.textContent = String(wood);
  if (hudHp) hudHp.textContent = String(hp);
  if (hudTime && hudTime.textContent !== timeText) hudTime.textContent = timeText;

  const stateKey = `${wood}|${sticks}|${stone}|${coal}|${coconuts}|${campfireItems}|${torchCount}|${hasWoodAxe}|${hasStoneAxe}|${hasWoodPick}|${hasStonePick}|${hp}|${activeSlot}`;
  if (forceMenus || stateKey !== lastHudText) {
    lastHudText = stateKey;
    syncHotbar();
    if (document.getElementById("bag-panel")?.classList.contains("open")) renderBackpack();
    if (document.getElementById("craft-panel")?.classList.contains("open")) renderCrafting();
  }
}

function renderBackpack() {
  const bagList = document.getElementById("bag-list");
  if (!bagList) return;
  const items = [];
  if (wood > 0) items.push({ id: "wood", label: "🪵 Wood", val: wood });
  if (sticks > 0) items.push({ id: "sticks", label: "🥢 Stick", val: sticks });
  if (stone > 0) items.push({ id: "stone", label: "🪨 Stone", val: stone });
  if (coal > 0) items.push({ id: "coal", label: "⚫ Coal", val: coal });
  if (coconuts > 0) items.push({ id: "coconut", label: "🥥 Coconut", val: coconuts });
  if (torchCount > 0) items.push({ id: "torch", label: "🔦 Torch", val: torchCount });
  if (campfireItems > 0) items.push({ id: "campfire", label: "🔥 Campfire", val: campfireItems });
  if (hasStoneAxe) items.push({ id: "stone_axe", label: "🪓 Stone Axe", val: "II" });
  else if (hasWoodAxe) items.push({ id: "wood_axe", label: "🪓 Wood Axe", val: "I" });
  if (hasStonePick) items.push({ id: "stone_pick", label: "⛏️ Stone Pick", val: "II" });
  else if (hasWoodPick) items.push({ id: "wood_pick", label: "⛏️ Wood Pick", val: "I" });
  bagList.innerHTML = items.length ? items.map((it) => {
    const btn = it.id !== "sticks" ? `<button type="button" class="craft-btn" onclick="pinToActiveSlot('${it.id}')">Slot ${activeSlot + 1}</button>` : "";
    return `<div class="panel-item"><span>${it.label} <b>${it.val}</b></span>${btn}</div>`;
  }).join("") : `<div class="panel-item"><span>Backpack is empty</span></div>`;
}

function pinToActiveSlot(id) {
  assignHotbarSlot(activeSlot, id);
  setStatusMessage(`Holding ${id.replace("_", " ")} in slot ${activeSlot + 1}.`);
  renderBackpack();
}

function renderCrafting() {
  const craftList = document.getElementById("craft-list");
  if (!craftList) return;
  const r = [];
  if (wood >= 1) r.push(`<div class="panel-item"><span>🥢 2 Sticks (1W)</span><button type="button" class="craft-btn" onclick="craftItem('sticks')">Make</button></div>`);
  if (coal >= 1 && sticks >= 1) r.push(`<div class="panel-item"><span>🔦 Torch (1C 1S)</span><button type="button" class="craft-btn" onclick="craftItem('torch')">Make</button></div>`);
  if (wood >= 3) r.push(`<div class="panel-item"><span>🔥 Campfire (3W)</span><button type="button" class="craft-btn" onclick="craftItem('campfire')">Make</button></div>`);
  if (!hasWoodPick && wood >= 3 && sticks >= 2) r.push(`<div class="panel-item"><span>⛏️ Wood Pick (3W 2St)</span><button type="button" class="craft-btn" onclick="craftItem('wood_pick')">Make</button></div>`);
  if (!hasStonePick && stone >= 3 && sticks >= 2) r.push(`<div class="panel-item"><span>⛏️ Stone Pick (3R 2St)</span><button type="button" class="craft-btn" onclick="craftItem('stone_pick')">Make</button></div>`);
  if (!hasWoodAxe && wood >= 5) r.push(`<div class="panel-item"><span>🪓 Wood Axe (5W)</span><button type="button" class="craft-btn" onclick="craftItem('wood_axe')">Make</button></div>`);
  if (!hasStoneAxe && wood >= 3 && stone >= 4) r.push(`<div class="panel-item"><span>🪓 Stone Axe (3W 4R)</span><button type="button" class="craft-btn" onclick="craftItem('stone_axe')">Make</button></div>`);
  if (wood >= 4 && hp < 100) r.push(`<div class="panel-item"><span>🩹 Bandage (4W)</span><button type="button" class="craft-btn" onclick="craftItem('bandage')">Use</button></div>`);
  craftList.innerHTML = r.length ? r.join("") : `<div class="panel-item"><span>Gather items to unlock recipes</span></div>`;
}

// --- Dynamic Sky + Horizon Blend ---
function drawSky(cyclePos, timeMs) {
  const canvas = document.getElementById("sky-layer");
  if (!canvas || !firstPerson || inCave) return;
  const w = canvas.width = window.innerWidth;
  const h = canvas.height = window.innerHeight;
  const ctx = canvas.getContext("2d");

  const isSunset = cyclePos >= 0.58 && cyclePos < NIGHT_START_RATIO;
  const isNight = cyclePos >= NIGHT_START_RATIO;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  if (isNight) {
    skyGrad.addColorStop(0, "#040814");
    skyGrad.addColorStop(0.6, "#10213d");
    skyGrad.addColorStop(1, "#1e3a5f");
  } else if (isSunset) {
    skyGrad.addColorStop(0, "#1c3354");
    skyGrad.addColorStop(0.45, "#cf644e");
    skyGrad.addColorStop(1, "#f7c266");
  } else {
    skyGrad.addColorStop(0, "#16679e");
    skyGrad.addColorStop(0.55, "#4fb0d4");
    skyGrad.addColorStop(1, "#cdebf7");
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  if (isNight) {
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    for (let i = 0; i < 56; i++) {
      const sx = (i * 197 + 31) % w;
      const sy = (i * 89 + 17) % (h * 0.48);
      const s = i % 3 === 0 ? 2.2 : 1.3;
      ctx.fillRect(sx, sy, s, s);
    }
  }

  const arcX = w * (0.1 + 0.8 * cyclePos);
  const arcY = h * (0.35 - Math.sin(cyclePos * Math.PI) * 0.24);
  ctx.save();
  ctx.beginPath();
  ctx.arc(arcX, arcY, isNight ? 24 : 36, 0, Math.PI * 2);
  ctx.fillStyle = isNight ? "#f4f6ff" : (isSunset ? "#ff9d42" : "#fff1a8");
  ctx.shadowColor = isNight ? "#9bbcff" : "#ffd166";
  ctx.shadowBlur = 40;
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = isNight ? "rgba(180,205,240,0.16)" : (isSunset ? "rgba(255,196,162,0.48)" : "rgba(255,255,255,0.58)");
  const drift = (timeMs * 0.016) % (w + 280);
  for (let c = 0; c < 6; c++) {
    const cx = ((c * 280 + drift) % (w + 280)) - 140;
    const cy = h * (0.12 + (c % 3) * 0.075);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 66, 17, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 30, cy - 8, 40, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Horizon blend into the island ground
  const blend = ctx.createLinearGradient(0, h * 0.42, 0, h);
  blend.addColorStop(0, "rgba(0,0,0,0)");
  blend.addColorStop(0.55, isNight ? "rgba(8, 16, 28, 0.55)" : "rgba(255, 245, 220, 0.16)");
  blend.addColorStop(1, isNight ? "rgba(5, 10, 18, 0.88)" : "rgba(12, 34, 48, 0.45)");
  ctx.fillStyle = blend;
  ctx.fillRect(0, h * 0.42, w, h * 0.58);
}

function toggleFirstPerson() {
  firstPerson = !firstPerson;
  document.body.classList.toggle("fp-mode", firstPerson && !inCave);
  const btn = document.getElementById("toggle-view");
  if (btn) btn.textContent = firstPerson ? "🗺️ Top-Down" : "👁️ 1st Person";
  if (activeScene) activeScene.cameras.main.setZoom(firstPerson && !inCave ? 1.45 : 1.0);
  setStatusMessage(firstPerson ? "First-Person horizon sky active!" : "Top-Down island view.");
}

// --- Textures & Player ---
function preload() {
  this.load.on("loaderror", () => {});
  this.load.image("playerRaw", "Polish_20261225_134029906.jpg");
}

function makeTextures(scene) {
  if (!scene.textures.exists("treeTex")) {
    const c = document.createElement("canvas"); c.width = 32; c.height = 40;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#6e4324"; ctx.fillRect(12, 24, 8, 14);
    ctx.fillStyle = "#4d2d16"; ctx.fillRect(17, 24, 3, 14);
    ctx.fillStyle = "#145326"; ctx.fillRect(4, 12, 24, 14); ctx.fillRect(8, 6, 16, 8);
    ctx.fillStyle = "#227a38"; ctx.fillRect(6, 10, 18, 11); ctx.fillRect(10, 4, 12, 7);
    ctx.fillStyle = "#49b85b"; ctx.fillRect(9, 7, 7, 5);
    scene.textures.addCanvas("treeTex", c);
  }
  if (!scene.textures.exists("palmTex")) {
    const c = document.createElement("canvas"); c.width = 32; c.height = 44;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#8f6239"; ctx.fillRect(13, 18, 6, 22);
    ctx.fillStyle = "#6e4324"; ctx.fillRect(13, 24, 6, 2); ctx.fillRect(13, 32, 6, 2);
    ctx.fillStyle = "#2c8a3e"; ctx.fillRect(4, 10, 24, 6); ctx.fillRect(8, 5, 16, 6);
    ctx.fillStyle = "#52c962"; ctx.fillRect(2, 13, 9, 4); ctx.fillRect(21, 13, 9, 4);
    ctx.fillStyle = "#4a2e16"; ctx.fillRect(11, 15, 4, 4); ctx.fillRect(17, 15, 4, 4);
    scene.textures.addCanvas("palmTex", c);
  }
  if (!scene.textures.exists("stumpTex")) {
    const c = document.createElement("canvas"); c.width = 32; c.height = 40;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#6e4324"; ctx.fillRect(11, 28, 10, 9);
    ctx.fillStyle = "#b88a5c"; ctx.fillRect(12, 26, 8, 4);
    scene.textures.addCanvas("stumpTex", c);
  }
}

function buildPlayerSprite(scene, spawnX, spawnY) {
  spriteReady = false;
  try {
    if (scene.textures.exists("playerRaw")) {
      const rawImg = scene.textures.get("playerRaw").getSourceImage();
      const w = rawImg?.naturalWidth || rawImg?.width || 0, h = rawImg?.naturalHeight || rawImg?.height || 0;
      if (rawImg && rawImg.complete && w >= 3 && h >= 4) {
        const frameW = Math.max(1, Math.floor(w / 3)), frameH = Math.max(1, Math.floor(h / 4));
        const sheetCanvas = document.createElement("canvas");
        sheetCanvas.width = frameW * 3; sheetCanvas.height = frameH * 4;
        const sctx = sheetCanvas.getContext("2d");
        sctx.imageSmoothingEnabled = false;
        sctx.drawImage(rawImg, 0, 0, sheetCanvas.width, sheetCanvas.height);
        if (scene.textures.exists("playerSheet")) scene.textures.remove("playerSheet");
        scene.textures.addSpriteSheet("playerSheet", sheetCanvas, { frameWidth: frameW, frameHeight: frameH });
        const spr = scene.physics.add.sprite(spawnX, spawnY, "playerSheet", 1);
        spr.setDisplaySize(28, 36);
        spr.body.setSize(Math.max(8, Math.floor(frameW * 0.55)), Math.max(8, Math.floor(frameH * 0.45)));
        spr.body.setOffset(Math.floor(frameW * 0.22), Math.floor(frameH * 0.5));
        [
          { key: "walk-down", frames: [0, 1, 2, 1] },
          { key: "walk-left", frames: [3, 4, 5, 4] },
          { key: "walk-right", frames: [6, 7, 8, 7] },
          { key: "walk-up", frames: [9, 10, 11, 10] }
        ].forEach((a) => {
          if (!scene.anims.exists(a.key)) {
            scene.anims.create({ key: a.key, frames: scene.anims.generateFrameNumbers("playerSheet", { frames: a.frames }), frameRate: 8, repeat: -1 });
          }
        });
        spriteReady = true;
        return spr;
      }
    }
  } catch {}
  const fallback = scene.add.rectangle(spawnX, spawnY, 20, 28, 0xe6b58c);
  scene.physics.add.existing(fallback);
  return fallback;
}

// --- Scene Create ---
function create() {
  const scene = this;
  activeScene = scene;
  makeTextures(scene);

  islandLayer = scene.add.group();
  caveEntrances = scene.physics.add.staticGroup();
  trees = scene.physics.add.staticGroup();
  campfires = scene.add.group();

  const worldMeta = getWorlds().find((w) => w.id === currentWorldId);
  const seed = worldMeta ? worldMeta.seed : 1337;
  const p1 = (seed % 628) / 100, p2 = ((seed * 7) % 628) / 100;
  const cx = MAP_W / 2, cy = MAP_H / 2;
  const grassTiles = [], sandTiles = [];

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const dx = (x - cx) / 15.5, dy = (y - cy) / 11.2;
      const angle = Math.atan2(dy, dx);
      const dist = Math.hypot(dx, dy) + 0.14 * Math.sin(angle * 3 + p1) + 0.09 * Math.cos(angle * 5 + p2);
      let color = (x + y) % 2 === 0 ? 0x2277a6 : 0x2a87b8;
      if (dist < 0.78) { color = (x + y) % 2 === 0 ? 0x368c47 : 0x3ea052; grassTiles.push({ x: x * TILE + 16, y: y * TILE + 16 }); }
      else if (dist < 0.92) { color = (x + y) % 2 === 0 ? 0xe5cf8a : 0xdcc278; sandTiles.push({ x: x * TILE + 16, y: y * TILE + 16 }); }
      islandLayer.add(scene.add.rectangle(x * TILE + 16, y * TILE + 16, TILE, TILE, color));
    }
  }

  const spawnX = WORLD_W / 2, spawnY = WORLD_H / 2;
  const caveCount = seed % 2 === 0 ? 2 : 1;
  for (let i = 0; i < caveCount; i++) {
    const pick = grassTiles[(i * 73 + seed) % Math.max(1, grassTiles.length)];
    if (!pick || Phaser.Math.Distance.Between(pick.x, pick.y, spawnX, spawnY) < 120) continue;
    const hole = scene.add.rectangle(pick.x, pick.y, 44, 34, 0x202229).setDepth(3);
    const label = scene.add.text(pick.x, pick.y - 26, "CAVE", { fontSize: "10px", color: "#f5d879", backgroundColor: "#14181e", padding: { x: 3, y: 1 } }).setOrigin(0.5).setDepth(6);
    hole.setData("label", label);
    scene.physics.add.existing(hole, true);
    caveEntrances.add(hole);
  }

  for (let i = 0; i < 42; i++) {
    const pick = grassTiles[(i * 37 + seed) % Math.max(1, grassTiles.length)];
    if (!pick || Phaser.Math.Distance.Between(pick.x, pick.y, spawnX, spawnY) < 64) continue;
    const tree = scene.add.image(pick.x, pick.y, "treeTex").setOrigin(0.5, 0.85).setDepth(4);
    tree.setData("kind", "tree"); tree.setData("cut", false);
    scene.physics.add.existing(tree, true);
    tree.body.setSize(16, 12); tree.body.setOffset(8, 24); tree.body.updateFromGameObject();
    trees.add(tree);
  }

  for (let i = 0; i < 18; i++) {
    const pick = sandTiles[(i * 29 + seed) % Math.max(1, sandTiles.length)];
    if (!pick) continue;
    const palm = scene.add.image(pick.x, pick.y, "palmTex").setOrigin(0.5, 0.85).setDepth(4);
    palm.setData("kind", "palm"); palm.setData("cut", false);
    scene.physics.add.existing(palm, true);
    palm.body.setSize(14, 12); palm.body.setOffset(9, 28); palm.body.updateFromGameObject();
    trees.add(palm);
  }

  caveBg = scene.add.rectangle(WORLD_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x1b1e26).setDepth(1).setVisible(false);
  player = buildPlayerSprite(scene, spawnX, spawnY);
  player.setDepth(5); player.body.setCollideWorldBounds(true);
  scene.physics.add.collider(player, trees);
  scene.physics.add.collider(player, caveEntrances);

  scene.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
  scene.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
  scene.cameras.main.startFollow(player, true, 0.08, 0.08);
  scene.cameras.main.setZoom(firstPerson && !inCave ? 1.45 : 1.0);

  nightOverlay = scene.add.rectangle(0, 0, scene.scale.width, scene.scale.height, 0x0b1628, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(9);
  caveDarkness = scene.add.graphics().setScrollFactor(0).setDepth(8).setVisible(false);

  scene.scale.on("resize", (gameSize) => {
    if (nightOverlay?.active) nightOverlay.setSize(gameSize.width, gameSize.height);
    if (inCave) drawCaveDarkness();
  });

  cursors = scene.input.keyboard.createCursorKeys();
  keys = scene.input.keyboard.addKeys("W,A,S,D,E,C,V");
  scene.input.keyboard.on("keydown-E", () => interact());
  scene.input.keyboard.on("keydown-SPACE", () => interact());
  scene.input.keyboard.on("keydown-C", () => toggleCrouchStop());
  scene.input.keyboard.on("keydown-V", () => toggleFirstPerson());

  bindDomEvents();
  syncHud(true);
}

let domBound = false;
function bindDomEvents() {
  if (domBound) return;
  domBound = true;
  document.getElementById("btn-create-world")?.addEventListener("click", createWorld);
  document.getElementById("btn-home")?.addEventListener("click", returnToHome);
  document.getElementById("toggle-view")?.addEventListener("click", toggleFirstPerson);
  document.getElementById("btn-interact")?.addEventListener("pointerdown", (e) => { e.preventDefault(); interact(); });
  document.querySelectorAll("[data-dir]").forEach((btn) => {
    const dir = btn.dataset.dir;
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); unlockAudio(); touchDirs[dir] = true; });
    const rel = () => { touchDirs[dir] = false; };
    btn.addEventListener("pointerup", rel); btn.addEventListener("pointerleave", rel); btn.addEventListener("pointercancel", rel);
  });
  document.getElementById("btn-stop")?.addEventListener("pointerdown", (e) => { e.preventDefault(); unlockAudio(); toggleCrouchStop(); });
  document.querySelectorAll(".hot-slot").forEach((el) => {
    el.addEventListener("click", () => { unlockAudio(); activeSlot = Number(el.dataset.slot); syncHotbar(); if (inCave) drawCaveDarkness(); });
  });
  const craftPanel = document.getElementById("craft-panel"), bagPanel = document.getElementById("bag-panel");
  document.getElementById("toggle-craft")?.addEventListener("click", () => { unlockAudio(); bagPanel?.classList.remove("open"); craftPanel?.classList.toggle("open"); if (craftPanel?.classList.contains("open")) renderCrafting(); });
  document.getElementById("toggle-bag")?.addEventListener("click", () => { unlockAudio(); craftPanel?.classList.remove("open"); bagPanel?.classList.toggle("open"); if (bagPanel?.classList.contains("open")) renderBackpack(); });
  document.getElementById("toggle-audio")?.addEventListener("click", (e) => { unlockAudio(); audioMuted = !audioMuted; if (audioMuted) clearPendingSfx(); e.currentTarget.textContent = audioMuted ? "🔇" : "🔊"; });
  document.getElementById("btn-exit-cave")?.addEventListener("click", exitCave);
}

function drawCaveDarkness() {
  if (!caveDarkness || !inCave) return;
  const w = game.scale.width, h = game.scale.height;
  const activeItem = hotbarSlots[activeSlot];
  const hasLight = (activeItem && activeItem.id === "torch") || torchCount > 0;
  caveDarkness.clear();
  caveDarkness.fillStyle(0x05070c, hasLight ? 0.25 : 0.74);
  caveDarkness.fillRect(0, 0, w, h);
  caveDarkness.setVisible(true);
}

function regrowStumps() {
  if (!trees) return;
  for (const t of trees.getChildren()) {
    if (t?.active && t.getData("cut")) {
      t.setData("cut", false);
      t.setTexture(t.getData("kind") === "palm" ? "palmTex" : "treeTex");
      if (t.body) t.body.enable = true;
    }
  }
  setStatusMessage(`Day ${day}! Cut trees have regrown.`);
  saveGame();
}

function update(time, delta) {
  if (!player || !player.body || isLoadingCave) return;
  const prevCycle = Math.floor(cycleElapsedMs / CYCLE_DURATION_MS);
  cycleElapsedMs += delta;
  if (Math.floor(cycleElapsedMs / CYCLE_DURATION_MS) > prevCycle) { day += 1; regrowStumps(); }

  const cyclePos = (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS;
  const isNight = cyclePos >= NIGHT_START_RATIO;
  const showSky = firstPerson && !inCave;
  document.body.classList.toggle("fp-mode", showSky);

  if (nightOverlay) {
    const target = inCave ? 0 : showSky ? 0.14 : (isNight ? 0.52 : 0);
    nightOverlay.alpha = Phaser.Math.Linear(nightOverlay.alpha, target, 0.02);
  }
  if (islandLayer) islandLayer.setAlpha(showSky ? 0.62 : 1);
  if (showSky) drawSky(cyclePos, time);
  if (inCave) drawCaveDarkness();

  hpDrainAccumulatorMs += delta;
  if (hpDrainAccumulatorMs >= 4000) {
    hpDrainAccumulatorMs = 0;
    const nearFire = campfires.getChildren().some((f) => f.active && Phaser.Math.Distance.Between(player.x, player.y, f.x, f.y) < 95);
    if (!inCave && isNight && !nearFire && hp > 0) { hp = Math.max(0, hp - 5); setStatusMessage("Cold night! Place a campfire."); }
    else if (nearFire && hp < 100) hp = Math.min(100, hp + 3);
  }
  syncHud(false);

  const speed = isCrouching ? 75 : 150;
  let vx = 0, vy = 0;
  if (cursors.left.isDown || keys.A.isDown || touchDirs.left) vx -= 1;
  if (cursors.right.isDown || keys.D.isDown || touchDirs.right) vx += 1;
  if (cursors.up.isDown || keys.W.isDown || touchDirs.up) vy -= 1;
  if (cursors.down.isDown || keys.S.isDown || touchDirs.down) vy += 1;

  if (vx || vy) {
    const len = Math.hypot(vx, vy);
    player.body.setVelocity((vx / len) * speed, (vy / len) * speed);
    lastFacing = Math.abs(vx) > Math.abs(vy) ? (vx < 0 ? "left" : "right") : (vy < 0 ? "up" : "down");
    if (spriteReady && player.anims) player.anims.play("walk-" + lastFacing, true);
  } else {
    player.body.setVelocity(0, 0);
    if (spriteReady && player.anims) { player.anims.stop(); player.setFrame({ down: 1, left: 4, right: 7, up: 10 }[lastFacing]); }
  }
}

function interact() {
  unlockAudio();
  const scene = activeScene || game.scene.scenes[0];
  if (!scene || !player || isLoadingCave) return;
  swingHand();

  const equipped = hotbarSlots[activeSlot];
  if (equipped?.id === "coconut" && coconuts > 0 && hp < 100) {
    coconuts -= 1; hp = Math.min(100, hp + 20); playSfx("eat");
    setStatusMessage("Ate a Coconut (+20 HP)!"); syncHud(true); saveGame(); return;
  }
  if (equipped?.id === "campfire" && campfireItems > 0 && !inCave) {
    campfireItems -= 1;
    campfires.add(scene.add.rectangle(player.x, player.y + 18, 18, 18, 0xff7b29).setDepth(4));
    playSfx("place"); setStatusMessage("Placed a Campfire!"); syncHud(true); saveGame(); return;
  }

  if (inCave && caveNodes) {
    let hitNode = null, bestDist = 64;
    for (const node of caveNodes.getChildren()) {
      if (!node?.active) continue;
      const d = Phaser.Math.Distance.Between(player.x, player.y, node.x, node.y);
      if (d < bestDist) { bestDist = d; hitNode = node; }
    }
    if (!hitNode) return setStatusMessage("Move closer to stone or coal.");
    const kind = hitNode.getData("kind");
    if (kind === "stone") {
      if (!hasWoodPick && !hasStonePick) return setStatusMessage("Craft a Wood Pickaxe to mine Stone!");
      const gain = hasStonePick ? 2 : 1; stone += gain; autoFillEmptyHotbar("stone"); playSfx("stone");
      setStatusMessage(`Mined +${gain} Stone!`); hitNode.destroy(); syncHud(true); saveGame();
    } else {
      if (!hasStonePick) return setStatusMessage("Craft a Stone Pickaxe to mine Coal!");
      coal += 1; autoFillEmptyHotbar("coal"); playSfx("stone");
      setStatusMessage("Mined +1 Coal!"); hitNode.destroy(); syncHud(true); saveGame();
    }
    return;
  }

  for (const hole of caveEntrances.getChildren()) {
    if (Phaser.Math.Distance.Between(player.x, player.y, hole.x, hole.y) < 62) {
      lastCaveEntrance = { x: hole.x, y: hole.y + 42 };
      enterCaveWithLoader(scene); return;
    }
  }

  let closest = null, closestDist = 58;
  for (const tree of trees.getChildren()) {
    if (!tree?.active || tree.getData("cut")) continue;
    const d = Phaser.Math.Distance.Between(player.x, player.y, tree.x, tree.y);
    if (d < closestDist) { closestDist = d; closest = tree; }
  }
  if (closest && !closest.getData("shaking")) {
    closest.setData("shaking", true); playSfx("wood");
    const startX = closest.x;
    scene.tweens.add({
      targets: closest, x: startX + 4, duration: 60, yoyo: true, repeat: 4,
      onComplete: () => {
        if (!closest.active) return;
        closest.x = startX; closest.setData("shaking", false); closest.setData("cut", true);
        closest.setTexture("stumpTex"); if (closest.body) closest.body.enable = false;
        const gain = hasStoneAxe ? 3 : hasWoodAxe ? 2 : 1;
        wood += gain; autoFillEmptyHotbar("wood");
        let msg = `Collected +${gain} Wood!`;
        if (closest.getData("kind") === "palm" && Math.random() < 0.55) { coconuts += 1; autoFillEmptyHotbar("coconut"); msg += " +1 Coconut!"; }
        setStatusMessage(msg); syncHud(true); saveGame();
      }
    });
  } else setStatusMessage("Nothing nearby to chop or mine.");
}

function enterCaveWithLoader(scene) {
  isLoadingCave = true; stopAllMovement();
  document.getElementById("cave-loader")?.classList.add("show");
  setTimeout(() => {
    inCave = true;
    document.body.classList.remove("fp-mode");
    scene.cameras.main.setZoom(1.0);
    islandLayer.setVisible(false); trees.setVisible(false); campfires.setVisible(false);
    caveEntrances.getChildren().forEach((h) => { h.setVisible(false); h.getData("label")?.setVisible(false); });
    caveBg.setVisible(true);
    const exitBtn = document.getElementById("btn-exit-cave");
    if (exitBtn) exitBtn.style.display = "inline-block";
    if (caveNodes) caveNodes.clear(true, true);
    caveNodes = scene.physics.add.staticGroup();
    const safeX = 640, safeY = 620;
    for (let i = 0; i < 24; i++) {
      let x = Phaser.Math.Between(360, 920), y = Phaser.Math.Between(260, 680);
      if (Phaser.Math.Distance.Between(x, y, safeX, safeY) < 90) x += 120;
      const isCoal = i % 3 === 0;
      const ore = scene.add.rectangle(x, y, 26, 26, isCoal ? 0x16181d : 0x868c94).setStrokeStyle(2, isCoal ? 0x3b404c : 0xb2b8c2).setDepth(4);
      ore.setData("kind", isCoal ? "coal" : "stone");
      scene.physics.add.existing(ore, true); caveNodes.add(ore);
    }
    player.setPosition(safeX, safeY); startMusicLoop(); drawCaveDarkness();
    document.getElementById("cave-loader")?.classList.remove("show");
    isLoadingCave = false;
    setStatusMessage(torchCount > 0 ? "Your Torch lights the cave!" : "It's dark! Craft a Torch.");
    syncHud(true);
  }, 1200);
}

function exitCave() {
  if (!inCave) return;
  inCave = false;
  if (caveNodes) { caveNodes.clear(true, true); caveNodes = null; }
  caveBg.setVisible(false); caveDarkness.setVisible(false);
  islandLayer.setVisible(true); trees.setVisible(true); campfires.setVisible(true);
  caveEntrances.getChildren().forEach((h) => { h.setVisible(true); h.getData("label")?.setVisible(true); });
  const exitBtn = document.getElementById("btn-exit-cave");
  if (exitBtn) exitBtn.style.display = "none";
  if (activeScene && firstPerson) {
    document.body.classList.add("fp-mode");
    activeScene.cameras.main.setZoom(1.45);
  }
  player.setPosition(lastCaveEntrance.x, lastCaveEntrance.y); startMusicLoop();
  setStatusMessage("Back on the island."); syncHud(true); saveGame();
}

function craftItem(item) {
  unlockAudio();
  if (item === "sticks" && wood >= 1) { wood -= 1; sticks += 2; playSfx("place"); setStatusMessage("Crafted 2 Sticks."); }
  else if (item === "torch" && coal >= 1 && sticks >= 1) { coal -= 1; sticks -= 1; torchCount += 1; autoFillEmptyHotbar("torch"); playSfx("place"); setStatusMessage("Crafted a Torch!"); }
  else if (item === "campfire" && wood >= 3) { wood -= 3; campfireItems += 1; autoFillEmptyHotbar("campfire"); playSfx("place"); setStatusMessage("Crafted a Campfire!"); }
  else if (item === "wood_pick" && !hasWoodPick && wood >= 3 && sticks >= 2) { wood -= 3; sticks -= 2; hasWoodPick = true; autoFillEmptyHotbar("wood_pick"); playSfx("place"); setStatusMessage("Crafted Wood Pickaxe!"); }
  else if (item === "stone_pick" && !hasStonePick && stone >= 3 && sticks >= 2) { stone -= 3; sticks -= 2; hasStonePick = true; autoFillEmptyHotbar("stone_pick"); playSfx("place"); setStatusMessage("Crafted Stone Pickaxe!"); }
  else if (item === "wood_axe" && !hasWoodAxe && wood >= 5) { wood -= 5; hasWoodAxe = true; autoFillEmptyHotbar("wood_axe"); playSfx("place"); setStatusMessage("Crafted Wood Axe!"); }
  else if (item === "stone_axe" && !hasStoneAxe && wood >= 3 && stone >= 4) { wood -= 3; stone -= 4; hasStoneAxe = true; autoFillEmptyHotbar("stone_axe"); playSfx("place"); setStatusMessage("Crafted Stone Axe!"); }
  else if (item === "bandage" && wood >= 4 && hp < 100) { wood -= 4; hp = Math.min(100, hp + 25); playSfx("eat"); setStatusMessage("Used a Bandage (+25 HP)."); }
  syncHud(true); saveGame();
}

renderWorldList();
