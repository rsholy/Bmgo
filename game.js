// ISLAND: LOST — Beta 0.85 (game.js)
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
let hunger = 100, copper = 0, iron = 0, copperIngot = 0, ironIngot = 0, meat = 0, furnaceItems = 0, furnaceSpots = [];
let furnaces, birds, caveFloor, caveCollider, torchGlow, lightKey = "", hungerMs = 0;
const CAVE_W = 2816, CAVE_H = 2112;
let hasIslandMap = false, hasBoat = false, island = 1, otherIsland = {}, arriving = false, onWater = false, islandSeed = 1337, boatSprite, mapItem;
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
  hasIslandMap = hasBoat = arriving = onWater = false; island = 1; otherIsland = {};
  hunger = 100; copper = iron = copperIngot = ironIngot = meat = furnaceItems = hungerMs = 0; furnaceSpots = [];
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
      treeStates, campfireSpots, furnaceSpots, hasIslandMap, hasBoat, island, otherIsland, hunger, copper, iron, copperIngot, ironIngot, meat, furnaceItems, hp, day, cycleElapsedMs, activeSlot,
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
    hunger = Number(d.hunger ?? 100); copper = Number(d.copper) || 0; iron = Number(d.iron) || 0;
    copperIngot = Number(d.copperIngot) || 0; ironIngot = Number(d.ironIngot) || 0; meat = Number(d.meat) || 0;
    furnaceItems = Number(d.furnaceItems) || 0; furnaceSpots = Array.isArray(d.furnaceSpots) ? d.furnaceSpots : [];
    hasIslandMap = Boolean(d.hasIslandMap); hasBoat = Boolean(d.hasBoat); island = d.island === 2 ? 2 : 1; otherIsland = d.otherIsland || {};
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
    case "meat": return meat > 0 ? { icon: "🍗", qty: String(meat) } : null;
    case "furnace": return furnaceItems > 0 ? { icon: "🧱", qty: String(furnaceItems) } : null;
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
  const hf = document.getElementById("hp-fill"), ff = document.getElementById("food-fill"), ft = document.getElementById("hud-food");
  if (hf) hf.style.width = hp + "%";
  if (ff) ff.style.width = hunger + "%";
  if (ft) ft.textContent = String(hunger);
  if (hudTime && hudTime.textContent !== timeText) hudTime.textContent = timeText;

  const stateKey = `${wood}|${sticks}|${stone}|${coal}|${coconuts}|${campfireItems}|${torchCount}|${hasWoodAxe}|${hasStoneAxe}|${hasWoodPick}|${hasStonePick}|${hasWoodSword}|${hasStoneSword}|${hp}|${activeSlot}|${meat}|${copper}|${iron}|${copperIngot}|${ironIngot}|${furnaceItems}|${nearFurnace()}|${hasBoat}|${hasIslandMap}`;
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
  if (hasBoat) items.push({ id: "sticks", label: "⛵ Boat", val: 1 });
  if (hasIslandMap) items.push({ id: "sticks", label: "🗺️ Island Map", val: 1 });
  if (meat > 0) items.push({ id: "meat", label: "🍗 Meat", val: meat });
  if (furnaceItems > 0) items.push({ id: "furnace", label: "🧱 Furnace", val: furnaceItems });
  [["🟠 Copper", copper], ["🟤 Iron", iron], ["🟧 Copper Ingot", copperIngot], ["⬜ Iron Ingot", ironIngot]].forEach(([label, val]) => { if (val > 0) items.push({ id: "sticks", label, val }); });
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
  const row = (label, id) => r.push(`<div class="panel-item"><span>${label}</span><button type="button" class="craft-btn" onclick="craftItem('${id}')">Make</button></div>`);
  if (!hasBoat && wood >= 10 && sticks >= 4) row("⛵ Boat (10W 4St)", "boat");
  if (stone >= 8) row("🧱 Furnace (8R)", "furnace");
  if (nearFurnace() && coal >= 1 && copper >= 2) row("🟧 Copper Ingot (2 Cu 1C)", "copper_ingot");
  if (nearFurnace() && coal >= 1 && iron >= 2) row("⬜ Iron Ingot (2 Fe 1C)", "iron_ingot");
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
  const grass=[45,270,495].map(x=>({x:x+5,y:48,w:170,h:170}));
  ["grassLowTex","grassMediumTex","grassHighTex"].forEach((k,i)=>cropSheet(scene,"grassSheet",k,grass[i]));
  const wood=[{x:59,y:27,w:143,h:143},{x:242,y:27,w:155,h:143},{x:437,y:27,w:144,h:143}];
  const stone=[{x:17,y:31,w:144,h:143},{x:201,y:31,w:156,h:143},{x:396,y:31,w:144,h:143}];
  ["woodSwordTex","woodAxeTex","woodPickTex"].forEach((k,i)=>cropSheet(scene,"woodToolsSheet",k,wood[i]));
  ["stoneSwordTex","stoneAxeTex","stonePickTex"].forEach((k,i)=>cropSheet(scene,"stoneToolsSheet",k,stone[i]));
  [38,308,570,827].forEach((x,i)=>cropSheet(scene,"floorSheet",`floor${i}`,{x:x+18,y:36,w:172,h:178}));
  const kinds=["stone","coal","copper","iron"];
  [20,146,273,399].forEach((x,i)=>cropSheet(scene,"oreSheet",`ore_${kinds[i]}`,{x,y:8,w:101,h:103}));
  [[57,41,294,253],[57,347,300,262],[63,657,285,272],[48,975,315,271]].forEach(([x,y,w,h],i)=>cropSheet(scene,"chunkSheet",`chunk_${kinds[i]}`,{x,y,w,h}));
  ["#8b929b","#23272e","#c9763a","#8a4b32"].forEach((col,i)=>["ore_","chunk_"].forEach(pre=>{if(!scene.textures.exists(pre+kinds[i]))makeCanvasTex(scene,pre+kinds[i],32,32,c=>{c.fillStyle=col;c.fillRect(3,6,26,22);});}));
  makeCanvasTex(scene,"furnaceTex",32,36,c=>{c.fillStyle="#6d737c";c.fillRect(2,6,28,30);c.fillStyle="#9aa1aa";c.fillRect(0,4,32,6);c.fillStyle="#1b1d22";c.fillRect(8,18,16,14);c.fillStyle="#ff8a2a";c.fillRect(10,25,12,7);c.fillStyle="#ffd45c";c.fillRect(13,28,6,4);});
  makeCanvasTex(scene,"birdTex",22,18,c=>{c.fillStyle="#d8473b";c.fillRect(5,6,11,8);c.fillRect(12,2,7,7);c.fillStyle="#8f2b25";c.fillRect(1,7,7,4);c.fillRect(7,9,7,3);c.fillStyle="#f5c542";c.fillRect(19,5,3,3);c.fillRect(8,14,2,4);c.fillRect(13,14,2,4);c.fillStyle="#000";c.fillRect(16,4,2,2);});
  makeCanvasTex(scene,"glowTex",256,256,c=>{const g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,"rgba(255,170,70,.45)");g.addColorStop(.5,"rgba(255,130,40,.18)");g.addColorStop(1,"rgba(255,110,20,0)");c.fillStyle=g;c.fillRect(0,0,256,256);});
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
  this.load.image("floorSheet", "Polish_20261226_141243941.png");
  this.load.image("oreSheet", "Polish_20261226_141145797.png");
  this.load.image("chunkSheet", "Polish_20261226_132305595.png");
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
  const seed = (worldMeta ? worldMeta.seed : 1337) + (island === 2 ? 7777 : 0);
  islandSeed = seed;
  let rngState = seed >>> 0; const rand=()=>{rngState=(rngState*1664525+1013904223)>>>0;return rngState/4294967296;};
  const cx=MAP_W/2,cy=MAP_H/2,grassTiles=[],sandTiles=[];
  for(let y=0;y<MAP_H;y++)for(let x=0;x<MAP_W;x++){
    const dx=(x-cx)/(MAP_W*0.39),dy=(y-cy)/(MAP_H*0.39),a=Math.atan2(dy,dx);
    const d=Math.hypot(dx,dy)+0.12*Math.sin(a*3+seed*.001)+0.075*Math.cos(a*5+seed*.002);
    let key="waterTex";
    if(d<0.79){const r=rand();key=r<.5?"grassLowTex":r<.9?"grassMediumTex":"grassHighTex";grassTiles.push({x:x*TILE+16,y:y*TILE+16});}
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
  caveDarkness = scene.add.image(0, 0, "glowTex").setDepth(8).setVisible(false);
  torchGlow = scene.add.image(0, 0, "glowTex").setDepth(10).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
  lightKey = ""; caveFloor = null; caveCollider = null;
  furnaces = scene.add.group();
  furnaceSpots.forEach((f) => furnaces.add(scene.add.image(f.x, f.y, "furnaceTex").setDepth(4)));
  birds = scene.add.group();
  spawnBirds(scene);
  mapItem = null;
  makeCanvasTex(scene, "boatTex", 52, 30, (c) => {
    c.fillStyle = "#5a3518"; c.beginPath(); c.moveTo(2, 6); c.lineTo(50, 6); c.lineTo(40, 28); c.lineTo(12, 28); c.closePath(); c.fill();
    c.fillStyle = "#a8692f"; c.fillRect(5, 8, 42, 6); c.fillStyle = "#c98a45"; c.fillRect(2, 4, 48, 4);
  });
  boatSprite = scene.add.image(0, 0, "boatTex").setDepth(5.5).setVisible(false);
  if (arriving) {
    arriving = false;
    let x = WORLD_W / 2;
    while (x > 48 && !waterAt(x + 32, WORLD_H / 2)) x -= TILE;
    player.setPosition(x, WORLD_H / 2);
    setStatusMessage(island === 2 ? "You reached the second island!" : "You are back on your first island.");
  }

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
  if (!caveDarkness || !inCave || !activeScene || !player) return;
  const size = Math.ceil(Math.max(game.scale.width, game.scale.height) * 2.4);
  const lit = torchCount > 0, key = size + "|" + lit;
  if (key !== lightKey) {
    lightKey = key;
    const radius = (lit ? 210 : 80) * 512 / size;
    caveDarkness.setTexture("glowTex");
    makeCanvasTex(activeScene, "darkTex", 512, 512, (c) => {
      const g = c.createRadialGradient(256, 256, radius * 0.25, 256, 256, radius);
      g.addColorStop(0, `rgba(3,5,10,${lit ? 0 : 0.35})`);
      g.addColorStop(0.6, `rgba(3,5,10,${lit ? 0.4 : 0.75})`);
      g.addColorStop(1, `rgba(3,5,10,${lit ? 0.9 : 0.96})`);
      c.fillStyle = g; c.fillRect(0, 0, 512, 512);
    });
    activeScene.textures.get("darkTex").setFilter(Phaser.Textures.FilterMode.LINEAR);
    caveDarkness.setTexture("darkTex").setDisplaySize(size, size);
  }
  caveDarkness.setPosition(player.x, player.y).setVisible(true);
}

function updateGlow(time, isNight) {
  if (!torchGlow) return;
  const on = torchCount > 0 && (inCave || isNight);
  const size = 300 + Math.sin(time / 90) * 7 + Math.sin(time / 230) * 9;
  torchGlow.setVisible(on).setPosition(player.x, player.y).setDisplaySize(size, size);
}

function nearFurnace() {
  return !!(player && furnaces && !inCave && furnaces.getChildren().some((f) => Phaser.Math.Distance.Between(player.x, player.y, f.x, f.y) < 80));
}

function spawnBirds(scene) {
  birds.clear(true, true);
  for (let i = 0; i < 9; i++) {
    const b = scene.add.image(WORLD_W / 2 + Phaser.Math.Between(-420, 420), WORLD_H / 2 + Phaser.Math.Between(-320, 320), "birdTex").setDepth(6).setVisible(!inCave);
    birds.add(b);
  }
}

function updateBirds(delta) {
  if (!birds || inCave) return;
  for (const b of birds.getChildren()) {
    let t = (b.getData("t") || 0) - delta;
    const d = Phaser.Math.Distance.Between(player.x, player.y, b.x, b.y);
    if (d < 70 && !isCrouching && t < 1500) {
      const a = Math.atan2(b.y - player.y, b.x - player.x);
      b.setData("vx", Math.cos(a) * 170).setData("vy", Math.sin(a) * 170); t = 1800;
    } else if (t <= 0) {
      const move = Math.random() < 0.5;
      b.setData("vx", move ? Phaser.Math.Between(-25, 25) : 0).setData("vy", move ? Phaser.Math.Between(-25, 25) : 0);
      t = Phaser.Math.Between(1600, 3000);
    }
    b.setData("t", t);
    const vx = b.getData("vx") || 0;
    b.x = Phaser.Math.Clamp(b.x + vx * delta / 1000, 40, WORLD_W - 40);
    b.y = Phaser.Math.Clamp(b.y + (b.getData("vy") || 0) * delta / 1000, 40, WORLD_H - 40);
    if (vx) b.setFlipX(vx < 0);
  }
}

function waterAt(px, py) {
  const dx = (Math.floor(px / TILE) - MAP_W / 2) / (MAP_W * 0.39), dy = (Math.floor(py / TILE) - MAP_H / 2) / (MAP_H * 0.39), a = Math.atan2(dy, dx);
  return Math.hypot(dx, dy) + 0.12 * Math.sin(a * 3 + islandSeed * 0.001) + 0.075 * Math.cos(a * 5 + islandSeed * 0.002) >= 0.94;
}

function updateBoat() {
  onWater = !inCave && waterAt(player.x, player.y);
  if (boatSprite) boatSprite.setVisible(hasBoat && onWater).setPosition(player.x, player.y + 12);
  const btn = document.getElementById("btn-map");
  if (btn) btn.style.display = hasBoat && hasIslandMap && onWater ? "block" : "none";
  if (inCave && mapItem && Phaser.Math.Distance.Between(player.x, player.y, mapItem.x, mapItem.y) < 36) {
    mapItem.destroy(); mapItem = null; hasIslandMap = true; playSfx("place");
    setStatusMessage("You found the Island Map! Now use a boat."); syncHud(true); saveGame();
  }
}

function travelWithMap() {
  if (!hasBoat || !hasIslandMap || !onWater || inCave || isLoadingCave) return;
  stopAllMovement(); closePanels();
  const next = otherIsland;
  otherIsland = { treeStates, campfireSpots, furnaceSpots };
  treeStates = next.treeStates || {}; campfireSpots = next.campfireSpots || []; furnaceSpots = next.furnaceSpots || [];
  island = island === 1 ? 2 : 1; arriving = true; onWater = false;
  saveGame();
  activeScene.scene.restart();
}

function respawn() {
  if (inCave) exitCave();
  hp = 100; hunger = 100;
  player.setPosition(WORLD_W / 2, WORLD_H / 2);
  setStatusMessage("You passed out and woke up at the start."); syncHud(true); saveGame();
}

function regrowStumps(){
  if(!trees)return;
  for(const t of trees.getChildren()){
    if(!t?.active)continue;
    const age=Math.min(3,(t.getData("growthDays")||0)+1);t.setData("growthDays",age);t.setData("hits",0);applyTreeStage(t,age);
    const idx=t.getData("treeIndex");if(idx!==undefined)treeStates[idx]={growthDays:age,hits:0,variant:t.getData("variant")||0,kind:t.getData("kind")||"tree"};
  }
  if (birds) spawnBirds(activeScene);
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
  updateGlow(time, isNight);
  updateBirds(delta);
  updateBoat();
  hungerMs += delta;
  if (hungerMs >= 6000) { hungerMs = 0; hunger = Math.max(0, hunger - 1); }

  hpDrainAccumulatorMs += delta;
  if (hpDrainAccumulatorMs >= 4000) {
    hpDrainAccumulatorMs = 0;
    const nearFire = campfires.getChildren().some((f) => f.active && Phaser.Math.Distance.Between(player.x, player.y, f.x, f.y) < 95);
    if (!inCave && isNight && !nearFire && hp > 0) { hp = Math.max(0, hp - 5); setStatusMessage("Cold night! Place a campfire."); }
    else if (nearFire && hp < 100) hp = Math.min(100, hp + 3);
    if (hunger === 0) { hp = Math.max(0, hp - 3); setStatusMessage("Starving! Eat something."); }
    else if (hunger > 70 && hp < 100 && !isNight) hp = Math.min(100, hp + 1);
    if (hp <= 0) respawn();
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
  if ((equipped?.id === "coconut" && coconuts > 0) || (equipped?.id === "meat" && meat > 0)) {
    if (hunger >= 100 && hp >= 100) return setStatusMessage("You are full.");
    const isMeat = equipped.id === "meat";
    if (isMeat) meat -= 1; else coconuts -= 1;
    hunger = Math.min(100, hunger + (isMeat ? 30 : 20)); hp = Math.min(100, hp + 10); playSfx("eat");
    setStatusMessage(isMeat ? "Ate meat (+30 food)." : "Ate a coconut (+20 food)."); syncHud(true); saveGame(); return;
  }
  if (equipped?.id === "furnace" && furnaceItems > 0 && !inCave) {
    furnaceItems -= 1; furnaceSpots.push({ x: player.x, y: player.y + 30 });
    furnaces.add(scene.add.image(player.x, player.y + 30, "furnaceTex").setDepth(4));
    playSfx("place"); setStatusMessage("Furnace placed. Open Craft beside it to smelt."); syncHud(true); saveGame(); return;
  }
  const bird = !inCave && birds.getChildren().find((b) => Phaser.Math.Distance.Between(player.x, player.y, b.x, b.y) < 55);
  if (bird) {
    bird.destroy(); meat += 1; autoFillEmptyHotbar("meat"); playSfx("wood");
    setStatusMessage("Caught a bird: +1 Meat."); syncHud(true); saveGame(); return;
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
    if (!hitNode) return setStatusMessage("Move closer to an ore.");
    const kind = hitNode.getData("kind");
    const hard = kind === "copper" || kind === "iron";
    if (hard && !hasStonePick) return setStatusMessage(`Craft a Stone Pickaxe to mine ${kind}!`);
    if (!hasWoodPick && !hasStonePick) return setStatusMessage("Craft a Wood Pickaxe first!");
    const gain = kind === "stone" && hasStonePick ? 2 : 1;
    if (kind === "stone") stone += gain; else if (kind === "coal") coal += gain; else if (kind === "copper") copper += gain; else iron += gain;
    if (kind === "stone" || kind === "coal") autoFillEmptyHotbar(kind);
    const drop = scene.add.image(hitNode.x, hitNode.y, "chunk_" + kind).setDisplaySize(28, 26).setDepth(9);
    scene.tweens.add({ targets: drop, y: drop.y - 34, alpha: 0, duration: 700, onComplete: () => drop.destroy() });
    hitNode.destroy(); playSfx("stone"); setStatusMessage(`Mined +${gain} ${kind}!`); syncHud(true); saveGame();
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
    const exitBtn = document.getElementById("btn-exit-cave");
    if (exitBtn) exitBtn.style.display = "inline-block";
    if (caveNodes) caveNodes.clear(true, true);
    caveNodes = scene.physics.add.staticGroup();
    const safeX = WORLD_W / 2, safeY = WORLD_H / 2 + 120;
    makeCanvasTex(scene, "caveFloorTex", CAVE_W, CAVE_H, (c) => {
      for (let y = 0; y < CAVE_H; y += 64) for (let x = 0; x < CAVE_W; x += 64) {
        const n = Math.random(), k = "floor" + (n < 0.4 ? 3 : n < 0.7 ? 0 : n < 0.88 ? 1 : 2);
        c.fillStyle = "#453c37"; c.fillRect(x, y, 64, 64);
        if (scene.textures.exists(k)) c.drawImage(scene.textures.get(k).getSourceImage(), x, y, 64, 64);
      }
    });
    caveFloor = scene.add.image(0, 0, "caveFloorTex").setOrigin(0).setDepth(1);
    scene.physics.world.setBounds(0, 0, CAVE_W, CAVE_H); scene.cameras.main.setBounds(0, 0, CAVE_W, CAVE_H);
    for (let i = 0; i < 110; i++) {
      const x = Phaser.Math.Between(60, CAVE_W - 60), y = Phaser.Math.Between(60, CAVE_H - 60);
      if (Phaser.Math.Distance.Between(x, y, safeX, safeY) < 115) continue;
      const n = Math.random(), kind = n < 0.55 ? "stone" : n < 0.8 ? "coal" : n < 0.93 ? "copper" : "iron";
      const ore = scene.add.image(x, y, "ore_" + kind).setDisplaySize(40, 40).setDepth(4);
      ore.setData("kind", kind);
      scene.physics.add.existing(ore, true); fitHitbox(ore, 30, 22); caveNodes.add(ore);
    }
    caveCollider = scene.physics.add.collider(player, caveNodes);
    if (!hasIslandMap) {
      const a = Math.random() * Math.PI * 2;
      mapItem = scene.add.text(Phaser.Math.Clamp(safeX + Math.cos(a) * 420, 60, CAVE_W - 60), Phaser.Math.Clamp(safeY + Math.sin(a) * 420, 60, CAVE_H - 60), "🗺️", { fontSize: "28px" }).setOrigin(0.5).setDepth(9);
      setStatusMessage("An old map is hidden in this cave. Look for it!");
    }
    boatSprite.setVisible(false);
    furnaces.setVisible(false); birds.setVisible(false);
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
  if (caveCollider) { caveCollider.destroy(); caveCollider = null; }
  if (caveNodes) { caveNodes.clear(true, true); caveNodes = null; }
  if (mapItem) { mapItem.destroy(); mapItem = null; }
  if (caveFloor) { caveFloor.destroy(); caveFloor = null; }
  activeScene.physics.world.setBounds(0, 0, WORLD_W, WORLD_H); activeScene.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
  furnaces.setVisible(true); birds.setVisible(true); torchGlow.setVisible(false);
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
  else if (item === "boat" && !hasBoat && wood >= 10 && sticks >= 4) { wood -= 10; sticks -= 4; hasBoat = true; playSfx("place"); setStatusMessage("Boat ready! Walk into the water to use it."); }
  else if (item === "furnace" && stone >= 8) { stone -= 8; furnaceItems += 1; autoFillEmptyHotbar("furnace"); playSfx("place"); setStatusMessage("Crafted a Furnace! Equip it and tap Act."); }
  else if (item === "copper_ingot" && nearFurnace() && coal >= 1 && copper >= 2) { coal -= 1; copper -= 2; copperIngot += 1; playSfx("place"); setStatusMessage("Smelted a Copper Ingot."); }
  else if (item === "iron_ingot" && nearFurnace() && coal >= 1 && iron >= 2) { coal -= 1; iron -= 2; ironIngot += 1; playSfx("place"); setStatusMessage("Smelted an Iron Ingot."); }
  syncHud(true); saveGame();
}

// --- Beta 0.7 HUD ---
(function setupHud() {
  document.title = "Lost Island — Beta 0.85";
  const badge = document.querySelector(".title-badge");
  if (badge) badge.textContent = "Beta 0.85 · Top-Down Edition";
  const style = document.createElement("style");
  style.textContent = ".hot-slot img{width:34px;height:34px;object-fit:contain;pointer-events:none}#btn-textures{display:none}#message{top:132px}.bar{display:inline-block;width:60px;height:8px;margin:0 4px;background:#0008;border-radius:4px;overflow:hidden}.bar i{display:block;height:100%;width:100%}";
  document.head.appendChild(style);
  const map = document.createElement("button");
  map.id = "btn-map"; map.type = "button"; map.textContent = "🗺️ Use Map"; map.style.display = "none";
  map.onclick = travelWithMap;
  document.getElementById("action-pad")?.prepend(map);
  const pill = document.getElementById("hud-hp")?.parentElement;
  if (pill) {
    pill.innerHTML = '❤️<span class="bar"><i id="hp-fill" style="background:#e5484d"></i></span><span id="hud-hp">100</span>';
    pill.insertAdjacentHTML("afterend", '<div class="hud-pill">🍗<span class="bar"><i id="food-fill" style="background:#e89a3c"></i></span><span id="hud-food">100</span></div>');
  }
})();

renderWorldList();
