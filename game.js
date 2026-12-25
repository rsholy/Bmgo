// ISLAND: LOST — 0.4 beta
const config = {
    type: Phaser.AUTO,
    width: window.innerWidth,
    height: window.innerHeight,
    parent: "game-root",
    backgroundColor: "#287eae",
    pixelArt: true,
    scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH
    },
    physics: {
        default: "arcade",
        arcade: { debug: false }
    },
    scene: { preload, create, update }
};

const game = new Phaser.Game(config);

const SAVE_KEY = "island_lost_0_4_beta_save";

// --- Core Game State ---
let activeScene = null;
let player, cursors, keys, trees, campfires, caveEntrances, caveNodes;
let islandLayer, caveBg, caveDarkness, nightOverlay;
let spriteReady = false;
let lastFacing = "down";
let isCrouching = false;
let inCave = false;
let isLoadingCave = false;
let lastCaveEntrance = { x: 640, y: 480 };

// Inventory & Progression
let wood = 0;
let sticks = 0;
let stone = 0;
let coal = 0;
let coconuts = 0;
let campfireItems = 0;
let torchCount = 0;
let hasWoodAxe = false;
let hasStoneAxe = false;
let hasWoodPick = false;
let hasStonePick = false;
let hp = 100;
let day = 1;

// Hotbar (5 slots: stores { id, icon, qty } or null)
let activeSlot = 0;
let hotbarSlots = [null, null, null, null, null];

// Day / Night cycle (5 minutes)
const CYCLE_DURATION_MS = 5 * 60 * 1000;
const NIGHT_START_RATIO = 0.7;
let cycleElapsedMs = 0;
let hpDrainAccumulatorMs = 0;
let lastHudText = "";

// World dimensions
const TILE = 32;
const MAP_W = 40;
const MAP_H = 30;
const WORLD_W = MAP_W * TILE;
const WORLD_H = MAP_H * TILE;

const touchDirs = { up: false, down: false, left: false, right: false };

// --- Audio Synth (Web Audio API — zero external audio files) ---
let audioCtx = null;
let audioMuted = false;
let musicTimer = null;
let musicStep = 0;
let sfxTimers = [];

function clearPendingSfx() {
    while (sfxTimers.length) {
        clearTimeout(sfxTimers.pop());
    }
}

function scheduleTone(delayMs, freq, duration, type, gainVal) {
    const id = setTimeout(() => {
        if (!audioMuted) playTone(freq, duration, type, gainVal);
    }, delayMs);
    sfxTimers.push(id);
}

function unlockAudio() {
    if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
    }
    if (!musicTimer && audioCtx) {
        startMusicLoop();
    }
}

function playTone(freq, duration = 0.12, type = "square", gainVal = 0.04) {
    if (audioMuted || !audioCtx || audioCtx.state !== "running") return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
}

function playSfx(kind) {
    unlockAudio();
    if (audioMuted) return;
    if (kind === "wood") {
        playTone(190, 0.07, "triangle", 0.09);
        scheduleTone(40, 130, 0.08, "square", 0.05);
    } else if (kind === "stone") {
        playTone(620, 0.06, "square", 0.06);
        scheduleTone(35, 840, 0.07, "triangle", 0.05);
    } else if (kind === "place") {
        playTone(150, 0.1, "sine", 0.1);
    } else if (kind === "eat") {
        playTone(440, 0.07, "triangle", 0.06);
        scheduleTone(65, 660, 0.09, "triangle", 0.06);
    }
}

function startMusicLoop() {
    if (musicTimer) clearInterval(musicTimer);
    const islandMelody = [262, 330, 392, 523, 392, 330, 294, 392];
    const caveMelody = [147, 175, 220, 175, 131, 165, 196, 165];
    musicTimer = setInterval(() => {
        if (audioMuted || !audioCtx || audioCtx.state !== "running") return;
        const notes = inCave ? caveMelody : islandMelody;
        const f = notes[musicStep % notes.length];
        playTone(f, inCave ? 0.35 : 0.18, inCave ? "triangle" : "square", inCave ? 0.025 : 0.018);
        musicStep += 1;
    }, inCave ? 520 : 340);
}

// --- Persistence ---
function saveGame() {
    try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({
            wood, sticks, stone, coal, coconuts, campfireItems, torchCount,
            hasWoodAxe, hasStoneAxe, hasWoodPick, hasStonePick,
            hp, day, cycleElapsedMs, activeSlot,
            hotbarIds: hotbarSlots.map((s) => (s ? s.id : null))
        }));
    } catch (e) {}
}

function loadGame() {
    try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return;
        const d = JSON.parse(raw);
        wood = Number(d.wood) || 0;
        sticks = Number(d.sticks) || 0;
        stone = Number(d.stone) || 0;
        coal = Number(d.coal) || 0;
        coconuts = Number(d.coconuts) || 0;
        campfireItems = Number(d.campfireItems) || 0;
        torchCount = Number(d.torchCount) || 0;
        hasWoodAxe = Boolean(d.hasWoodAxe);
        hasStoneAxe = Boolean(d.hasStoneAxe);
        hasWoodPick = Boolean(d.hasWoodPick);
        hasStonePick = Boolean(d.hasStonePick);
        hp = Math.max(0, Math.min(100, Number(d.hp) || 100));
        day = Math.max(1, Number(d.day) || 1);
        cycleElapsedMs = Number(d.cycleElapsedMs) || 0;
        activeSlot = Math.max(0, Math.min(4, Number(d.activeSlot) || 0));
        if (Array.isArray(d.hotbarIds)) {
            hotbarSlots = d.hotbarIds.slice(0, 5).map((id) => (id ? { id } : null));
            while (hotbarSlots.length < 5) hotbarSlots.push(null);
        }
    } catch (e) {}
}

// --- Helpers ---
function setStatusMessage(text) {
    const el = document.getElementById("message");
    if (el) el.textContent = text;
}

function closePanels() {
    document.getElementById("craft-panel")?.classList.remove("open");
    document.getElementById("bag-panel")?.classList.remove("open");
}

function stopAllMovement() {
    touchDirs.up = false;
    touchDirs.down = false;
    touchDirs.left = false;
    touchDirs.right = false;
    if (player && player.body) player.body.setVelocity(0, 0);
}

// Fixed Crouch: keeps body hitbox stable and avoids setScale ballooning
function toggleCrouchStop() {
    stopAllMovement();
    isCrouching = !isCrouching;
    const btn = document.getElementById("btn-stop");
    if (btn) {
        btn.classList.toggle("crouching", isCrouching);
        btn.textContent = isCrouching ? "CROUCH" : "STOP";
    }
    if (player) {
        player.setAlpha(isCrouching ? 0.78 : 1);
        if (spriteReady && player.setDisplaySize) {
            player.setDisplaySize(28, isCrouching ? 31 : 36);
        }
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

function autoFillEmptyHotbar(id) {
    if (hotbarSlots.some((s) => s && s.id === id)) return;
    const emptyIdx = hotbarSlots.findIndex((s) => s === null);
    if (emptyIdx !== -1) hotbarSlots[emptyIdx] = { id };
}

function assignHotbarSlot(slotIndex, id) {
    if (slotIndex < 0 || slotIndex > 4) return;
    for (let i = 0; i < 5; i++) {
        if (i !== slotIndex && hotbarSlots[i] && hotbarSlots[i].id === id) {
            hotbarSlots[i] = null;
        }
    }
    hotbarSlots[slotIndex] = id ? { id } : null;
    activeSlot = slotIndex;
    syncHotbar();
    saveGame();
}

function syncHotbar() {
    for (let i = 0; i < 5; i++) {
        const slotEl = document.querySelector(`.hot-slot[data-slot="${i}"]`);
        if (!slotEl) continue;
        slotEl.classList.toggle("active", i === activeSlot);
        const entry = hotbarSlots[i];
        const meta = entry ? getItemMeta(entry.id) : null;
        if (meta) {
            slotEl.innerHTML = `${meta.icon}<span class="qty">${meta.qty}</span>`;
        } else {
            if (entry) hotbarSlots[i] = null;
            slotEl.innerHTML = "";
        }
    }
}

function syncHud(forceMenus = false) {
    const remainingSec = Math.max(
        0,
        Math.ceil((CYCLE_DURATION_MS - (cycleElapsedMs % CYCLE_DURATION_MS)) / 1000)
    );
    const mins = Math.floor(remainingSec / 60);
    const secs = String(remainingSec % 60).padStart(2, "0");
    const isNight =
        (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS >= NIGHT_START_RATIO;
    const place = inCave ? "⛏️ Cave" : isNight ? "🌙 Night" : "☀️ Day";
    const timeText = `${place} ${day} · ${mins}:${secs}`;

    const hudWood = document.getElementById("hud-wood");
    const hudHp = document.getElementById("hud-hp");
    const hudTime = document.getElementById("hud-time");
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
    if (wood > 0) items.push({ id: "wood", label: "🪵 Wood", val: String(wood) });
    if (sticks > 0) items.push({ id: "sticks", label: "🥢 Stick", val: String(sticks) });
    if (stone > 0) items.push({ id: "stone", label: "🪨 Stone", val: String(stone) });
    if (coal > 0) items.push({ id: "coal", label: "⚫ Coal", val: String(coal) });
    if (coconuts > 0) items.push({ id: "coconut", label: "🥥 Coconut", val: String(coconuts) });
    if (torchCount > 0) items.push({ id: "torch", label: "🔦 Torch", val: String(torchCount) });
    if (campfireItems > 0) items.push({ id: "campfire", label: "🔥 Campfire", val: String(campfireItems) });
    if (hasStoneAxe) items.push({ id: "stone_axe", label: "🪓 Stone Axe", val: "Owned" });
    else if (hasWoodAxe) items.push({ id: "wood_axe", label: "🪓 Wood Axe", val: "Owned" });
    if (hasStonePick) items.push({ id: "stone_pick", label: "⛏️ Stone Pick", val: "Owned" });
    else if (hasWoodPick) items.push({ id: "wood_pick", label: "⛏️ Wood Pick", val: "Owned" });

    if (!items.length) {
        bagList.innerHTML = `<div class="panel-item"><span>Backpack is empty</span></div>`;
        return;
    }

    bagList.innerHTML = items.map((it) => {
        const canPin = it.id !== "sticks";
        const btn = canPin
            ? `<button class="craft-btn" onclick="pinToActiveSlot('${it.id}')">Slot ${activeSlot + 1}</button>`
            : "";
        return `<div class="panel-item"><span>${it.label} <b>${it.val}</b></span>${btn}</div>`;
    }).join("");
}

function pinToActiveSlot(id) {
    assignHotbarSlot(activeSlot, id);
    setStatusMessage(`Put ${id.replace("_", " ")} in slot ${activeSlot + 1}.`);
    renderBackpack();
}

function renderCrafting() {
    const craftList = document.getElementById("craft-list");
    if (!craftList) return;
    const recipes = [];

    if (wood >= 1) {
        recipes.push(`<div class="panel-item"><span>🥢 2 Sticks (1W)</span><button class="craft-btn" onclick="craftItem('sticks')">Make</button></div>`);
    }
    if (coal >= 1 && sticks >= 1) {
        recipes.push(`<div class="panel-item"><span>🔦 Torch (1C 1S)</span><button class="craft-btn" onclick="craftItem('torch')">Make</button></div>`);
    }
    if (wood >= 3) {
        recipes.push(`<div class="panel-item"><span>🔥 Campfire (3W)</span><button class="craft-btn" onclick="craftItem('campfire')">Make</button></div>`);
    }
    if (!hasWoodPick && wood >= 3 && sticks >= 2) {
        recipes.push(`<div class="panel-item"><span>⛏️ Wood Pick (3W 2St)</span><button class="craft-btn" onclick="craftItem('wood_pick')">Make</button></div>`);
    }
    if (!hasStonePick && stone >= 3 && sticks >= 2) {
        recipes.push(`<div class="panel-item"><span>⛏️ Stone Pick (3R 2St)</span><button class="craft-btn" onclick="craftItem('stone_pick')">Make</button></div>`);
    }
    if (!hasWoodAxe && wood >= 5) {
        recipes.push(`<div class="panel-item"><span>🪓 Wood Axe (5W)</span><button class="craft-btn" onclick="craftItem('wood_axe')">Make</button></div>`);
    }
    if (!hasStoneAxe && wood >= 3 && stone >= 4) {
        recipes.push(`<div class="panel-item"><span>🪓 Stone Axe (3W 4R)</span><button class="craft-btn" onclick="craftItem('stone_axe')">Make</button></div>`);
    }
    if (wood >= 4 && hp < 100) {
        recipes.push(`<div class="panel-item"><span>🩹 Bandage (4W)</span><button class="craft-btn" onclick="craftItem('bandage')">Use</button></div>`);
    }

    craftList.innerHTML = recipes.length
        ? recipes.join("")
        : `<div class="panel-item"><span>Gather items to unlock recipes</span></div>`;
}

// --- Preload & Procedural Textures ---
function preload() {
    this.load.on("loaderror", () => {});
    this.load.image("playerRaw", "Polish_20261225_134029906.jpg");
}

function makeTextures(scene) {
    if (!scene.textures.exists("treeTex")) {
        const c = document.createElement("canvas");
        c.width = 32; c.height = 40;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#6e4324"; ctx.fillRect(12, 24, 8, 14);
        ctx.fillStyle = "#4d2d16"; ctx.fillRect(17, 24, 3, 14);
        ctx.fillStyle = "#145326"; ctx.fillRect(4, 12, 24, 14); ctx.fillRect(8, 6, 16, 8);
        ctx.fillStyle = "#227a38"; ctx.fillRect(6, 10, 18, 11); ctx.fillRect(10, 4, 12, 7);
        ctx.fillStyle = "#3ca34e"; ctx.fillRect(9, 7, 7, 5);
        scene.textures.addCanvas("treeTex", c);
    }
    if (!scene.textures.exists("palmTex")) {
        const c = document.createElement("canvas");
        c.width = 32; c.height = 44;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#8f6239"; ctx.fillRect(13, 18, 6, 22);
        ctx.fillStyle = "#6e4324"; ctx.fillRect(13, 24, 6, 2); ctx.fillRect(13, 32, 6, 2);
        ctx.fillStyle = "#2c8a3e";
        ctx.fillRect(4, 10, 24, 6);
        ctx.fillRect(8, 5, 16, 6);
        ctx.fillStyle = "#4cb859";
        ctx.fillRect(2, 13, 9, 4); ctx.fillRect(21, 13, 9, 4);
        ctx.fillStyle = "#4a2e16";
        ctx.fillRect(11, 15, 4, 4); ctx.fillRect(17, 15, 4, 4);
        scene.textures.addCanvas("palmTex", c);
    }
    if (!scene.textures.exists("stumpTex")) {
        const c = document.createElement("canvas");
        c.width = 32; c.height = 40;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#6e4324"; ctx.fillRect(11, 28, 10, 9);
        ctx.fillStyle = "#b88a5c"; ctx.fillRect(12, 26, 8, 4);
        scene.textures.addCanvas("stumpTex", c);
    }
}

// --- Scene Create ---
function create() {
    const scene = this;
    activeScene = scene;
    loadGame();
    makeTextures(scene);

    islandLayer = scene.add.group();
    caveEntrances = scene.physics.add.staticGroup();
    trees = scene.physics.add.staticGroup();
    campfires = scene.add.group();

    const cx = MAP_W / 2;
    const cy = MAP_H / 2;
    const p1 = Math.random() * Math.PI * 2;
    const p2 = Math.random() * Math.PI * 2;
    const grassTiles = [];
    const sandTiles = [];

    for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
            const dx = (x - cx) / 15.5;
            const dy = (y - cy) / 11.2;
            const angle = Math.atan2(dy, dx);
            const wobble = 0.14 * Math.sin(angle * 3 + p1) + 0.09 * Math.cos(angle * 5 + p2);
            const dist = Math.hypot(dx, dy) + wobble;

            let color = 0x287eae;
            if (dist < 0.78) {
                color = 0x368c47;
                grassTiles.push({ x: x * TILE + 16, y: y * TILE + 16 });
            } else if (dist < 0.92) {
                color = 0xe5cf8a;
                sandTiles.push({ x: x * TILE + 16, y: y * TILE + 16 });
            }
            const t = scene.add.rectangle(x * TILE + 16, y * TILE + 16, TILE, TILE, color);
            islandLayer.add(t);
        }
    }

    const spawnX = WORLD_W / 2;
    const spawnY = WORLD_H / 2;

    const caveCount = Math.random() < 0.5 ? 1 : 2;
    for (let i = 0; i < caveCount; i++) {
        const pick = grassTiles[Math.floor(Math.random() * grassTiles.length)];
        if (!pick || Phaser.Math.Distance.Between(pick.x, pick.y, spawnX, spawnY) < 120) continue;
        const hole = scene.add.rectangle(pick.x, pick.y, 44, 34, 0x202229).setDepth(3);
        const label = scene.add.text(pick.x, pick.y - 26, "CAVE", {
            fontSize: "10px",
            color: "#f5d879",
            backgroundColor: "#14181e",
            padding: { x: 3, y: 1 }
        }).setOrigin(0.5).setDepth(6);
        hole.setData("label", label);
        scene.physics.add.existing(hole, true);
        caveEntrances.add(hole);
    }

    for (let i = 0; i < 42; i++) {
        const pick = grassTiles[Math.floor(Math.random() * grassTiles.length)];
        if (!pick || Phaser.Math.Distance.Between(pick.x, pick.y, spawnX, spawnY) < 64) continue;
        const tree = scene.add.image(pick.x, pick.y, "treeTex").setOrigin(0.5, 0.85).setDepth(4);
        tree.setData("kind", "tree");
        tree.setData("cut", false);
        scene.physics.add.existing(tree, true);
        tree.body.setSize(16, 12);
        tree.body.setOffset(8, 24);
        trees.add(tree);
    }

    for (let i = 0; i < 18; i++) {
        const pick = sandTiles[Math.floor(Math.random() * sandTiles.length)];
        if (!pick) continue;
        const palm = scene.add.image(pick.x, pick.y, "palmTex").setOrigin(0.5, 0.85).setDepth(4);
        palm.setData("kind", "palm");
        palm.setData("cut", false);
        scene.physics.add.existing(palm, true);
        palm.body.setSize(14, 12);
        palm.body.setOffset(9, 28);
        trees.add(palm);
    }

    caveBg = scene.add.rectangle(WORLD_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x1b1e26)
        .setDepth(1)
        .setVisible(false);

    spriteReady = false;
    if (scene.textures.exists("playerRaw")) {
        const rawImg = scene.textures.get("playerRaw").getSourceImage();
        if (rawImg && rawImg.complete && rawImg.width >= 3 && rawImg.height >= 4) {
            const frameW = Math.max(1, Math.floor(rawImg.width / 3));
            const frameH = Math.max(1, Math.floor(rawImg.height / 4));
            const sheetCanvas = document.createElement("canvas");
            sheetCanvas.width = frameW * 3;
            sheetCanvas.height = frameH * 4;
            const sctx = sheetCanvas.getContext("2d");
            if (sctx) {
                sctx.imageSmoothingEnabled = false;
                sctx.drawImage(rawImg, 0, 0, sheetCanvas.width, sheetCanvas.height);
                try {
                    const imgData = sctx.getImageData(0, 0, sheetCanvas.width, sheetCanvas.height);
                    const data = imgData.data;
                    for (l
