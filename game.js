// ISLAND: LOST — Beta 0.6 (game.js)
const INDEX_KEY = "island_lost_0_5_3_worlds";
let currentWorldId = null;

function getWorlds() {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY) || "[]"); } catch { return []; }
}
function setWorlds(list) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); } catch {}
}
function worldSaveKey(id) {
  return `island_lost_0_5_3_save_${id}`;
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
  stopAllMovement(); isLoadingCave = false;
  document.getElementById("cave-loader")?.classList.remove("show");
  unlockAudio();
  currentWorldId = id;
  document.getElementById("title-screen")?.classList.add("hidden");
  document.body.classList.add("in-game");
  resetStateForLoad();
  loadGame();
  if (activeScene && activeScene.scene) activeScene.scene.restart();
}

function returnToHome() {
  saveGame();
  stopAllMovement();
  closePanels();
  document.body.classList.remove("in-game");
  document.getElementById("title-screen")?.classList.remove("hidden");
  renderWorldList();
}

// --- Phaser Config ---
const config = {
  type: Phaser.AUTO,
  width: window.innerWidth,
  height: window.innerHeight,
  parent: "game-root",
  backgroundColor: "#1a6d9c",
  pixelArt: true,
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
  physics: { default: "arcade", arcade: { debug: false } },
  scene: { preload, create, update }
};
const game = new Phaser.Game(config);

// --- Core Game State ---
let activeScene = null;
let player, cursors, keys, trees, rocks, campfires, caveEntrances, caveNodes;
let islandLayer, caveBg, caveDarkness, nightOverlay;
let spriteReady = false, lastFacing = "down", isCrouching = false;
let treeStates = {};
let campfireSpots = [];
let toolIconData = {};
let inCave = false, isLoadingCave = false;
let lastCaveEntrance = { x: 640, y: 480 };

let wood = 0, sticks = 0, stone = 0, coal = 0, coconuts = 0;
let campfireItems = 0, torchCount = 0;
let hasWoodAxe = false, hasStoneAxe = false, hasWoodPick = false, hasStonePick = false;
let hasWoodSword = false, hasStoneSword = false;
let hp = 100, day = 1, activeSlot = 0;
let hotbarSlots = [null, null, null, null, null];

const CYCLE_DURATION_MS = 5 * 60 * 1000;
const NIGHT_START_RATIO = 0.7;
let cycleElapsedMs = 0, hpDrainAccumulatorMs = 0, lastHudText = "";

const TILE = 32, MAP_W = 56, MAP_H = 42;
const WORLD_W = MAP_W * TILE, WORLD_H = MAP_H * TILE;
const touchDirs = { up: false, down: false, left: false, right: false };

function resetStateForLoad() {
  wood = sticks = stone = coal = coconuts = campfireItems = torchCount = 0;
  hasWoodAxe = hasStoneAxe = hasWoodPick = hasStonePick = false;
  hasWoodSword = hasStoneSword = false; treeStates = {}; campfireSpots = [];
  touchDirs.up = touchDirs.down = touchDirs.left = touchDirs.right = false;
  hp = 100; day = 1; activeSlot = 0; cycleElapsedMs = 0; hpDrainAccumulatorMs = 0;
  inCave = false; isLoadingCave = false; isCrouching = false; lastHudText = "";
  const exitBtn = document.getElementById("btn-exit-cave"); if (exitBtn) exitBtn.style.display = "none";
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
  osc.type = type; osc.frequency.setValueAtTime(freq, now);
  g.gain.setValueAtTime(gainVal, now); g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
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
      hasWoodAxe, hasStoneAxe, hasWoodPick, hasStonePick, hasWoodSword, hasStoneSword,
      treeStates, campfireSpots, hp, day, cycleElapsedMs, activeSlot,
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
    hasWoodSword = Boolean(d.hasWoodSword); hasStoneSword = Boolean(d.hasStoneSword);
    treeStates = d.treeStates && typeof d.treeStates === "object" ? d.treeStates : {};
    campfireSpots = Array.isArray(d.campfireSpots) ? d.campfireSpots : [];
    hp = Math.max(0, Math.min(100, Number(d.hp ?? 100)));
    day = Math.max(1, Number(d.day) || 1);
    cycleElapsedMs = Number(d.cycleElapsedMs) || 0;
    activeSlot = Math.max(0, Math.min(4, Number(d.activeSlot) || 0));
    if (Array.isArray(d.hotbarIds)) {
      hotbarSlots = d.hotbarIds.slice(0, 5).map((id) => (id ? { id } : null));
      while (hotbarSlots.length < 5) hotbarSlots.push(null);
    }
  } catch {}
}

// --- UI & Hotbar ---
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
    case "wood_sword": return hasWoodSword ? { icon: "🗡️", qty: "I" } : null;
    case "stone_sword": return hasStoneSword ? { icon: "🗡️", qty: "II" } : null;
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
    if (meta) slotEl.innerHTML = toolIconData[entry.id] ? `<img alt="" draggable="false" src="${toolIconData[entry.id]}"><span class="qty">${meta.qty}</span>` : `${meta.icon}<span class="qty">${meta.qty}</span>`;
    else { if (entry) hotbarSlots[i] = null; slotEl.innerHTML = ""; }
  }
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

  const stateKey = `${wood}|${sticks}|${stone}|${coal}|${coconuts}|${campfireItems}|${torchCount}|${hasWoodAxe}|${hasStoneAxe}|${hasWoodPick}|${hasStonePick}|${hasWoodSword}|${hasStoneSword}|${hp}|${activeSlot}`;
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
  if (hasStoneSword) items.push({ id: "stone_sword", label: "🗡️ Stone Sword", val: "II" });
  else if (hasWoodSword) items.push({ id: "wood_sword", label: "🗡️ Wood Sword", val: "I" });
  bagList.innerHTML = items.length ? items.map((it) => {
    const btn = it.id !== "sticks" ? `<button type="button" class="craft-btn" onclick="pinToActiveSlot('${it.id}')">Slot ${activeSlot + 1}</button>` : "";
    return `<div class="panel-item"><span>${it.label} <b>${it.val}</b></span>${btn}</div>`;
  }).join("") : `<div class="panel-item"><span>Backpack is empty</span></div>`;
}

function pinToActiveSlot(id) {
  assignHotbarSlot(activeSlot, id);
  setStatusMessage(`Equipped ${id.replace("_", " ")} in slot ${activeSlot + 1}.`);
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
  if (!hasWoodSword && wood >= 4 && sticks >= 1) r.push(`<div class="panel-item"><span>🗡️ Wood Sword (4W 1St)</span><button type="button" class="craft-btn" onclick="craftItem('wood_sword')">Make</button></div>`);
  if (!hasStoneSword && wood >= 2 && stone >= 5 && sticks >= 1) r.push(`<div class="panel-item"><span>🗡️ Stone Sword (2W 5R 1St)</span><button type="button" class="craft-btn" onclick="craftItem('stone_sword')">Make</button></div>`);
  if (wood >= 4 && hp < 100) r.push(`<div class="panel-item"><span>🩹 Bandage (4W)</span><button type="button" class="craft-btn" onclick="craftItem('bandage')">Use</button></div>`);
  craftList.innerHTML = r.length ? r.join("") : `<div class="panel-item"><span>Gather items to unlock recipes</span></div>`;
}

// --- Beta 0.6 asset textures ---
function makeCanvasTex(scene,key,w,h,drawFn){
  if(scene.textures.exists(key)) scene.textures.remove(key);
  const c=document.createElement("canvas"); c.width=w;c.height=h;
  const ctx=c.getContext("2d");ctx.imageSmoothingEnabled=false;drawFn(ctx,w,h);
  scene.textures.addCanvas(key,c);return c;
}
function cropSheet(scene,sourceKey,key,r){
  if(!scene.textures.exists(sourceKey)) return false;
  const src=scene.textures.get(sourceKey).getSourceImage();if(!src)return false;
  const c=document.createElement("canvas");c.width=r.w;c.height=r.h;
  const x=c.getContext("2d");x.imageSmoothingEnabled=false;x.clearRect(0,0,r.w,r.h);
  x.drawImage(src,r.x,r.y,r.w,r.h,0,0,r.w,r.h);
  if(scene.textures.exists(key))scene.textures.remove(key);scene.textures.addCanvas(key,c);return true;
}
function makeTextures(scene){
  // The uploaded PNGs have transparent backgrounds; crop their individual sprites.
  const grass=[{x:44,y:42,w:183,h:181},{x:269,y:42,w:182,h:181},{x:494,y:42,w:182,h:181}];
  ["grassLowTex","grassMediumTex","grassHighTex"].forEach((k,i)=>cropSheet(scene,"grassSheet",k,grass[i]));
  const wood=[{x:59,y:27,w:143,h:143},{x:242,y:27,w:155,h:143},{x:437,y:27,w:144,h:143}];
  const stone=[{x:17,y:31,w:144,h:143},{x:201,y:31,w:156,h:143},{x:396,y:31,w:144,h:143}];
  ["woodSwordTex","woodAxeTex","woodPickTex"].forEach((k,i)=>cropSheet(scene,"woodToolsSheet",k,wood[i]));
  ["stoneSwordTex","stoneAxeTex","stonePickTex"].forEach((k,i)=>cropSheet(scene,"stoneToolsSheet",k,stone[i]));
  const tr=[{x:84,y:13,w:186,h:266},{x:310,y:13,w:174,h:266},{x:561,y:72,w:116,h:202},{x:782,y:81,w:114,h:193},{x:1011,y:130,w:93,h:145},{x:1206,y:82,w:146,h:193},{x:1408,y:25,w:184,h:250},{x:1637,y:59,w:164,h:216}];
  tr.forEach((r,i)=>cropSheet(scene,"treeSheet",`tree${i}Tex`,r));
  const icons={wood_sword:"woodSwordTex",wood_axe:"woodAxeTex",wood_pick:"woodPickTex",stone_sword:"stoneSwordTex",stone_axe:"stoneAxeTex",stone_pick:"stonePickTex"};
  Object.entries(icons).forEach(([id,k])=>{if(scene.textures.exists(k)){const im=scene.textures.get(k).getSourceImage();if(im?.toDataURL)toolIconData[id]=im.toDataURL("image/png");}});
  const fallback=(key,color)=>makeCanvasTex(scene,key,32,32,(c)=>{c.fillStyle=color;c.fillRect(0,0,32,32);});
  if(!scene.textures.exists("grassLowTex"))fallback("grassLowTex","#79a33c");
  if(!scene.textures.exists("grassMediumTex"))fallback("grassMediumTex","#71983b");
  if(!scene.textures.exists("grassHighTex"))fallback("grassHighTex","#638b32");
  if(!scene.textures.exists("sandTex"))makeCanvasTex(scene,"sandTex",32,32,c=>{c.fillStyle="#e4ce8b";c.fillRect(0,0,32,32);c.fillStyle="#d4ba72";c.fillRect(2,10,10,2);c.fillRect(18,22,11,2);});
  if(!scene.textures.exists("waterTex"))makeCanvasTex(scene,"waterTex",32,32,c=>{c.fillStyle="#2379ab";c.fillRect(0,0,32,32);c.fillStyle="#3594c9";c.fillRect(4,8,12,2);c.fillRect(16,22,10,2);});
  if(!scene.textures.exists("treeTex"))makeCanvasTex(scene,"treeTex",32,40,c=>{c.fillStyle="#6e4324";c.fillRect(12,24,8,14);c.fillStyle="#227d39";c.fillRect(5,10,22,16);c.fillRect(9,4,14,8);});
  if(!scene.textures.exists("palmTex"))makeCanvasTex(scene,"palmTex",32,44,c=>{c.fillStyle="#96663c";c.fillRect(13,18,6,23);c.fillStyle="#28853a";c.fillRect(2,10,28,6);c.fillRect(7,5,18,6);});
  if(!scene.textures.exists("stumpTex"))makeCanvasTex(scene,"stumpTex",32,40,c=>{c.fillStyle="#6e4324";c.fillRect(10,28,12,10);c.fillStyle="#c89a6b";c.fillRect(11,26,10,4);});
  makeCanvasTex(scene,"rockTex",34,28,c=>{c.fillStyle="#68727d";c.beginPath();c.moveTo(3,23);c.lineTo(7,8);c.lineTo(17,2);c.lineTo(29,9);c.lineTo(32,23);c.closePath();c.fill();c.fillStyle="#b6c0c9";c.fillRect(9,9,8,3);});
  makeCanvasTex(scene,"stoneNodeTex",30,28,c=>{c.fillStyle="#777f89";c.beginPath();c.moveTo(2,23);c.lineTo(5,8);c.lineTo(14,2);c.lineTo(27,8);c.lineTo(29,23);c.closePath();c.fill();c.fillStyle="#c0c6cc";c.fillRect(8,8,7,3);});
  makeCanvasTex(scene,"coalNodeTex",30,28,c=>{c.fillStyle="#282d35";c.beginPath();c.moveTo(2,23);c.lineTo(5,8);c.lineTo(14,2);c.lineTo(27,8);c.lineTo(29,23);c.closePath();c.fill();c.fillStyle="#59616d";c.fillRect(8,8,7,3);});
}
function treeTexture(stage,variant){if(stage<=0)return "tree4Tex";if(stage===1)return "tree3Tex";if(stage===2)return "tree2Tex";return `tree${[0,1,6,7][variant%4]}Tex`;}
function fitHitbox(o,w,h){
  const b=o.body;b.offset.set(0,0);b.updateFromGameObject();b.setSize(w,h,false);
  b.setOffset((o.displayWidth-w)/2,o.displayHeight*o.originY-h/2);
}
function applyTreeStage(t,stage){
  if(!t?.active)return;const key=t.getData("kind")==="palm"?"palmTex":treeTexture(stage,t.getData("variant")||0);
  t.setTexture(activeScene.textures.exists(key)?key:"treeTex");const sizes=[25,36,49,62];const size=sizes[Math.max(0,Math.min(3,stage))];
  t.setDisplaySize(size*0.72,size);t.setOrigin(0.5,0.88);t.setData("growthDays",stage);
  if(t.body){t.body.enable=stage>=3;fitHitbox(t,Math.max(10,size*0.3),12);}
}

// --- Preload & Player ---
function preload() {
  this.load.on("loaderror", () => {});
  this.load.image("playerRaw", "Polish_20261225_134029906.jpg");
  this.load.image("grassSheet", "Polish_20261226_114029781.png");
  this.load.image("woodToolsSheet", "Polish_20261226_112925962.png");
  this.load.image("stoneToolsSheet", "Polish_20261226_113009106.png");
  this.load.image("treeSheet", "Polish_20261226_112336453.png");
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
        try {
          const imgData = sctx.getImageData(0, 0, sheetCanvas.width, sheetCanvas.height);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i] >= 238 && d[i + 1] >= 238 && d[i + 2] >= 238) d[i + 3] = 0;
          }
          sctx.putImageData(imgData, 0, 0);
        } catch {}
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
          // rebuild each world: old animations point at the removed sprite sheet
          if (scene.anims.exists(a.key)) scene.anims.remove(a.key);
          scene.anims.create({ key: a.key, frames: scene.anims.generateFrameNumbers("playerSheet", { frames: a.frames }), frameRate: 8, repeat: -1 });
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

  caveNodes = null;
  islandLayer = scene.add.group();
  caveEntrances = scene.physics.add.staticGroup();
  trees = scene.physics.add.staticGroup();
  campfires = scene.add.group();
  campfireSpots.forEach((f) => campfires.add(scene.add.rectangle(f.x, f.y, 18, 18, 0xff7b29).setDepth(4)));

  const worldMeta = getWorlds().find((w) => w.id === currentWorldId);
  const seed = worldMeta ? worldMeta.seed : 1337;
  let rngState = seed >>> 0; const rand=()=>{rngState=(rngState*1664525+1013904223)>>>0;return rngState/4294967296;};
  const cx=MAP_W/2,cy=MAP_H/2,grassTiles=[],sandTiles=[];
  for(let y=0;y<MAP_H;y++)for(let x=0;x<MAP_W;x++){
    const dx=(x-cx)/(MAP_W*0.39),dy=(y-cy)/(MAP_H*0.39),a=Math.atan2(dy,dx);
    const d=Math.hypot(dx,dy)+0.12*Math.sin(a*3+seed*.001)+0.075*Math.cos(a*5+seed*.002);
    let key="waterTex";
    if(d<0.79){const r=rand();key=r<.65?"grassLowTex":r<.91?"grassMediumTex":"grassHighTex";grassTiles.push({x:x*TILE+16,y:y*TILE+16});}
    else if(d<0.94){key="sandTex";sandTiles.push({x:x*TILE+16,y:y*TILE+16});}
    islandLayer.add(scene.add.image(x*TILE+16,y*TILE+16,key).setDepth(0));
  }
  const spawnX=WORLD_W/2,spawnY=WORLD_H/2;
  for(let i=0;i<3;i++){
    const pick=grassTiles[Math.floor(rand()*grassTiles.length)];if(!pick||Phaser.Math.Distance.Between(pick.x,pick.y,spawnX,spawnY)<190)continue;
    const hole=scene.add.ellipse(pick.x,pick.y,52,38,0x11151c).setStrokeStyle(4,0x656d79).setDepth(3);
    const inner=scene.add.ellipse(pick.x,pick.y-2,39,27,0x030508).setDepth(3);
    const label=scene.add.text(pick.x,pick.y-31,"CAVE",{fontSize:"10px",color:"#f5d879",backgroundColor:"#14181e",padding:{x:3,y:1}}).setOrigin(.5).setDepth(6);
    hole.setData("label",label);hole.setData("inner",inner);scene.physics.add.existing(hole,true);caveEntrances.add(hole);
  }
  for(let i=0;i<76;i++){
    const pick=grassTiles[Math.floor(rand()*grassTiles.length)];if(!pick||Phaser.Math.Distance.Between(pick.x,pick.y,spawnX,spawnY)<82)continue;
    const randomVariant=Math.floor(rand()*4);
    const st=treeStates[i]||{growthDays:3,hits:0,variant:randomVariant,kind:"tree"};
    const tree=scene.add.image(pick.x,pick.y,"treeTex").setOrigin(.5,.88).setDepth(4);
    tree.setData("kind","tree");tree.setData("treeIndex",i);tree.setData("growthDays",st.growthDays??3);tree.setData("hits",st.hits||0);tree.setData("variant",st.variant||0);tree.setData("shaking",false);
    scene.physics.add.existing(tree,true);trees.add(tree);applyTreeStage(tree,Math.min(3,tree.getData("growthDays")));
  }
  for(let i=0;i<18;i++){
    const pick=sandTiles[Math.floor(rand()*sandTiles.length)];if(!pick)continue;
    const palmState=treeStates[`p${i}`]||{growthDays:3,hits:0,variant:0,kind:"palm"};
    const palm=scene.add.image(pick.x,pick.y,"palmTex").setOrigin(.5,.85).setDepth(4);
    palm.setData("kind","palm");palm.setData("treeIndex",`p${i}`);palm.setData("growthDays",palmState.growthDays??3);palm.setData("hits",palmState.hits||0);palm.setData("variant",0);
    scene.physics.add.existing(palm,true);trees.add(palm);applyTreeStage(palm,Math.min(3,palm.getData("growthDays")));
  }
  rocks=scene.physics.add.staticGroup();
  for(let i=0;i<30;i++){
    const pick=grassTiles[Math.floor(rand()*grassTiles.length)];if(!pick||Phaser.Math.Distance.Between(pick.x,pick.y,spawnX,spawnY)<110)continue;
    const rock=scene.add.image(pick.x,pick.y,"rockTex").setOrigin(.5,.8).setDepth(3);rock.setData("hits",0);rock.setData("yield",rand()<.3?3:2);
    scene.physics.add.existing(rock,true);fitHitbox(rock,20,12);rocks.add(rock);
  }
  caveBg = scene.add.rectangle(WORLD_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x252832).setStrokeStyle(12,0x11141a).setDepth(1).setVisible(false);
  const caveDetails=scene.add.graphics().setDepth(2).setVisible(false);caveDetails.lineStyle(2,0x414956,.45);for(let i=0;i<100;i++)caveDetails.strokeCircle(70+(i*173)%(WORLD_W-140),70+(i*97)%(WORLD_H-140),3+(i%5));caveBg.setData("details",caveDetails);
  player = buildPlayerSprite(scene, spawnX, spawnY);
  player.setDepth(5); player.body.setCollideWorldBounds(true);
  scene.physics.add.collider(player, trees);
  scene.physics.add.collider(player, rocks);
  scene.physics.add.collider(player, caveEntrances);

  scene.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
  scene.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
  scene.cameras.main.startFollow(player, true, 0.08, 0.08);
  scene.cameras.main.setZoom(1.0);

  nightOverlay = scene.add.rectangle(0, 0, scene.scale.width, scene.scale.height, 0x0b1628, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(9);
  caveDarkness = scene.add.graphics().setScrollFactor(0).setDepth(8).setVisible(false);

  scene.scale.on("resize", (gameSize) => {
    if (nightOverlay?.active) nightOverlay.setSize(gameSize.width, gameSize.height);
    if (inCave) drawCaveDarkness();
  });

  cursors = scene.input.keyboard.createCursorKeys();
  keys = scene.input.keyboard.addKeys("W,A,S,D,E,C", false);
  scene.input.keyboard.clearCaptures();
  scene.input.keyboard.on("keydown-E", () => interact());
  scene.input.keyboard.on("keydown-SPACE", () => interact());
  scene.input.keyboard.on("keydown-C", () => toggleCrouchStop());
  scene.events.once("shutdown", () => stopAllMovement());
  scene.input.on("gameout", () => stopAllMovement());

  bindDomEvents();
  saveGame();
  syncHud(true);
}

let domBound = false;
function bindDomEvents() {
  if (domBound) return;
  domBound = true;
  const autoSave = () => { if (document.body.classList.contains("in-game")) saveGame(); };
  window.addEventListener("pagehide", autoSave);
  document.addEventListener("visibilitychange", () => { if (document.hidden) autoSave(); });
  document.getElementById("btn-create-world")?.addEventListener("click", createWorld);
  document.getElementById("btn-home")?.addEventListener("click", returnToHome);
  document.getElementById("btn-interact")?.addEventListener("pointerdown", (e) => { e.preventDefault(); interact(); });
  document.querySelectorAll("[data-dir]").forEach((btn) => {
    const dir = btn.dataset.dir;
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); unlockAudio(); try { btn.setPointerCapture(e.pointerId); } catch {} touchDirs[dir] = true; });
    const rel = () => { touchDirs[dir] = false; };
    btn.addEventListener("pointerup", rel); btn.addEventListener("pointercancel", rel); btn.addEventListener("lostpointercapture", rel);
  });
  const clearDirections = () => { touchDirs.up = touchDirs.down = touchDirs.left = touchDirs.right = false; };
  window.addEventListener("blur", clearDirections);
  window.addEventListener("pointercancel", clearDirections, true);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearDirections(); });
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

function regrowStumps(){
  if(!trees)return;
  for(const t of trees.getChildren()){
    if(!t?.active)continue;
    const age=Math.min(3,(t.getData("growthDays")||0)+1);t.setData("growthDays",age);t.setData("hits",0);applyTreeStage(t,age);
    const idx=t.getData("treeIndex");if(idx!==undefined)treeStates[idx]={growthDays:age,hits:0,variant:t.getData("variant")||0,kind:t.getData("kind")||"tree"};
  }
  setStatusMessage(`Day ${day}! Saplings have grown.`);saveGame();
}
function update(time, delta) {
  if (!player || !player.active || !player.body || !player.body.enable || isLoadingCave) return;
  if (!document.body.classList.contains("in-game")) return;
  const prevCycle = Math.floor(cycleElapsedMs / CYCLE_DURATION_MS);
  cycleElapsedMs += delta;
  if (Math.floor(cycleElapsedMs / CYCLE_DURATION_MS) > prevCycle) { day += 1; regrowStumps(); }

  const cyclePos = (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS;
  const isNight = cyclePos >= NIGHT_START_RATIO;
  if (nightOverlay) {
    const target = inCave ? 0 : (isNight ? 0.52 : 0);
    nightOverlay.alpha = Phaser.Math.Linear(nightOverlay.alpha, target, 0.02);
  }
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

  const equipped = hotbarSlots[activeSlot];
  if (equipped?.id === "wood_sword" || equipped?.id === "stone_sword") { setStatusMessage("Sword equipped — enemies are not added yet."); return; }
  if (equipped?.id === "coconut" && coconuts > 0 && hp < 100) {
    coconuts -= 1; hp = Math.min(100, hp + 20); playSfx("eat");
    setStatusMessage("Ate a Coconut (+20 HP)!"); syncHud(true); saveGame(); return;
  }
  if (equipped?.id === "campfire" && campfireItems > 0 && !inCave) {
    campfireItems -= 1;
    campfireSpots.push({ x: player.x, y: player.y + 18 });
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

  if(rocks&&(hasWoodPick||hasStonePick)){
    let target=null,dist=54;for(const r of rocks.getChildren()){if(!r?.active)continue;const d=Phaser.Math.Distance.Between(player.x,player.y,r.x,r.y);if(d<dist){dist=d;target=r;}}
    if(target){const hits=(target.getData("hits")||0)+1;target.setData("hits",hits);scene.tweens.add({targets:target,angle:{from:-5,to:5},duration:55,yoyo:true,repeat:1});
      if(hits>=2){const gain=(hasStonePick?2:1)+(target.getData("yield")===3?1:0);stone+=gain;autoFillEmptyHotbar("stone");target.destroy();playSfx("stone");setStatusMessage(`Mined +${gain} Stone!`);syncHud(true);saveGame();}else setStatusMessage("Rock cracked! Hit again.");return;}
  }
  for (const hole of caveEntrances.getChildren()) {
    if (Phaser.Math.Distance.Between(player.x, player.y, hole.x, hole.y) < 62) {
      lastCaveEntrance = { x: hole.x, y: hole.y + 42 };
      enterCaveWithLoader(scene); return;
    }
  }

  let closest=null,closestDist=66;
  for(const t of trees.getChildren()){if(!t?.active||t.getData("shaking"))continue;const d=Phaser.Math.Distance.Between(player.x,player.y,t.x,t.y);if(d<closestDist){closestDist=d;closest=t;}}
  if(closest){
    const idx=closest.getData("treeIndex"),stage=closest.getData("growthDays")??3,hits=(closest.getData("hits")||0)+1;
    closest.setData("hits",hits);closest.setData("shaking",true);playSfx("wood");
    scene.tweens.add({targets:closest,angle:{from:-5,to:5},duration:55,yoyo:true,repeat:2,onComplete:()=>{
      if(!closest.active)return;closest.setAngle(0);closest.setData("shaking",false);
      if(hits<3){setStatusMessage(`Chopping... ${3-hits} hit(s) left.`);return;}
      closest.setData("hits",0);
      if(stage<3){closest.setData("growthDays",0);if(idx!==undefined)treeStates[idx]={growthDays:0,hits:0,variant:closest.getData("variant")||0,kind:closest.getData("kind")};applyTreeStage(closest,0);setStatusMessage("Young tree cut — no drops. It will regrow.");saveGame();return;}
      const gain=hasStoneAxe?4:hasWoodAxe?3:1;wood+=gain;autoFillEmptyHotbar("wood");let msg=`Collected +${gain} Wood! A sapling remains.`;
      if(closest.getData("kind")==="palm"&&Math.random()<.55){coconuts++;autoFillEmptyHotbar("coconut");msg+=" +1 Coconut!";}
      closest.setData("growthDays",0);if(idx!==undefined)treeStates[idx]={growthDays:0,hits:0,variant:closest.getData("variant")||0,kind:closest.getData("kind")};applyTreeStage(closest,0);setStatusMessage(msg);syncHud(true);saveGame();
    }});
  }else setStatusMessage("Nothing nearby to chop or mine.");
}

function enterCaveWithLoader(scene) {
  isLoadingCave = true; stopAllMovement();
  document.getElementById("cave-loader")?.classList.add("show");
  setTimeout(() => {
    inCave = true;
    scene.cameras.main.setZoom(1.0);
    islandLayer.setVisible(false); trees.setVisible(false); rocks?.setVisible(false); campfires.setVisible(false);
    trees.getChildren().forEach((t) => { if (t.body) t.body.enable = false; });
    caveEntrances.getChildren().forEach((h) => { h.setVisible(false); h.getData("label")?.setVisible(false); if (h.body) h.body.enable = false; });
    rocks.getChildren().forEach((o) => { if (o.body) o.body.enable = false; });
    caveBg.setVisible(true); caveBg.getData("details")?.setVisible(true);
    const exitBtn = document.getElementById("btn-exit-cave");
    if (exitBtn) exitBtn.style.display = "inline-block";
    if (caveNodes) caveNodes.clear(true, true);
    caveNodes = scene.physics.add.staticGroup();
    const safeX = WORLD_W / 2, safeY = WORLD_H / 2 + 120;
    for (let i = 0; i < 42; i++) {
      let x = Phaser.Math.Between(100, WORLD_W - 100), y = Phaser.Math.Between(100, WORLD_H - 100);
      if (Phaser.Math.Distance.Between(x, y, safeX, safeY) < 115) x = Math.min(WORLD_W - 100, x + 150);
      const isCoal = i % 4 === 0;
      const ore = scene.add.image(x, y, isCoal ? "coalNodeTex" : "stoneNodeTex").setDepth(4);
      ore.setData("kind", isCoal ? "coal" : "stone");
      scene.physics.add.existing(ore, true); caveNodes.add(ore);
    }
    player.setPosition(safeX, safeY); player.body.setVelocity(0,0); startMusicLoop(); drawCaveDarkness();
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
  caveBg.setVisible(false); caveBg.getData("details")?.setVisible(false); caveDarkness.setVisible(false);
  islandLayer.setVisible(true); trees.setVisible(true); rocks?.setVisible(true); campfires.setVisible(true);
  trees.getChildren().forEach((t) => { if (t.body) t.body.enable = (t.getData("growthDays") ?? 3) >= 3; });
  caveEntrances.getChildren().forEach((h) => { h.setVisible(true); h.getData("label")?.setVisible(true); if (h.body) h.body.enable = true; });
  rocks.getChildren().forEach((o) => { if (o.body) o.body.enable = true; });
  const exitBtn = document.getElementById("btn-exit-cave");
  if (exitBtn) exitBtn.style.display = "none";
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
  else if (item === "wood_sword" && !hasWoodSword && wood >= 4 && sticks >= 1) { wood -= 4; sticks -= 1; hasWoodSword = true; autoFillEmptyHotbar("wood_sword"); playSfx("place"); setStatusMessage("Crafted Wooden Sword!"); }
  else if (item === "stone_sword" && !hasStoneSword && wood >= 2 && stone >= 5 && sticks >= 1) { wood -= 2; stone -= 5; sticks -= 1; hasStoneSword = true; autoFillEmptyHotbar("stone_sword"); playSfx("place"); setStatusMessage("Crafted Stone Sword!"); }
  else if (item === "bandage" && wood >= 4 && hp < 100) { wood -= 4; hp = Math.min(100, hp + 25); playSfx("eat"); setStatusMessage("Used a Bandage (+25 HP)."); }
  syncHud(true); saveGame();
}

renderWorldList();
