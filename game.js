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

// --- Core Game State ---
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

// Hotbar
let activeSlot = 0;
let hotbarItems = [null, null, null, null, null];

// Day / Night cycle (5 minutes)
const CYCLE_DURATION_MS = 5 * 60 * 1000;
const NIGHT_START_RATIO = 0.7;
let cycleElapsedMs = 0;
let hpDrainAccumulatorMs = 0;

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
    if (audioMuted || !audioCtx) return;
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
    if (kind === "wood") {
        playTone(190, 0.07, "triangle", 0.09);
        setTimeout(() => playTone(130, 0.08, "square", 0.05), 40);
    } else if (kind === "stone") {
        playTone(620, 0.06, "square", 0.06);
        setTimeout(() => playTone(840, 0.07, "triangle", 0.05), 35);
    } else if (kind === "place") {
        playTone(150, 0.1, "sine", 0.1);
    } else if (kind === "eat") {
        playTone(440, 0.07, "triangle", 0.06);
        setTimeout(() => playTone(660, 0.09, "triangle", 0.06), 65);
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

// Fixed Crouch (uses alpha + slight display size adjust without setScale ballooning)
function toggleCrouchStop() {
    stopAllMovement();
    isCrouching = !isCrouching;
    const btn = document.getElementById("btn-stop");
    if (btn) {
        btn.classList.toggle("crouching", isCrouching);
        btn.textContent = isCrouching ? "CROUCH" : "STOP";
    }
    if (player && player.setDisplaySize) {
        player.setDisplaySize(isCrouching ? 26 : 28, isCrouching ? 30 : 36);
        player.setAlpha(isCrouching ? 0.85 : 1);
    }
    setStatusMessage(isCrouching ? "Stopped (Crouching)." : "Standing.");
}

function syncHotbar() {
    const pool = [];
    if (hasStoneAxe) pool.push({ id: "stone_axe", icon: "🪓", qty: "II" });
    else if (hasWoodAxe) pool.push({ id: "wood_axe", icon: "🪓", qty: "I" });

    if (hasStonePick) pool.push({ id: "stone_pick", icon: "⛏️", qty: "II" });
    else if (hasWoodPick) pool.push({ id: "wood_pick", icon: "⛏️", qty: "I" });

    if (torchCount > 0) pool.push({ id: "torch", icon: "🔦", qty: String(torchCount) });
    if (campfireItems > 0) pool.push({ id: "campfire", icon: "🔥", qty: String(campfireItems) });
    if (coconuts > 0) pool.push({ id: "coconut", icon: "🥥", qty: String(coconuts) });

    for (let i = 0; i < 5; i++) {
        hotbarItems[i] = pool[i] || null;
        const slotEl = document.querySelector(`.hot-slot[data-slot="${i}"]`);
        if (!slotEl) continue;
        slotEl.classList.toggle("active", i === activeSlot);
        if (hotbarItems[i]) {
            slotEl.innerHTML = `${hotbarItems[i].icon}<span class="qty">${hotbarItems[i].qty}</span>`;
        } else {
            slotEl.innerHTML = "";
        }
    }
}

function syncHud() {
    const remainingSec = Math.max(
        0,
        Math.ceil((CYCLE_DURATION_MS - (cycleElapsedMs % CYCLE_DURATION_MS)) / 1000)
    );
    const mins = Math.floor(remainingSec / 60);
    const secs = String(remainingSec % 60).padStart(2, "0");
    const isNight =
        (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS >= NIGHT_START_RATIO;

    const hudWood = document.getElementById("hud-wood");
    const hudHp = document.getElementById("hud-hp");
    const hudTime = document.getElementById("hud-time");
    if (hudWood) hudWood.textContent = String(wood);
    if (hudHp) hudHp.textContent = String(hp);
    if (hudTime) {
        const place = inCave ? "⛏️ Cave" : isNight ? "🌙 Night" : "☀️ Day";
        hudTime.textContent = `${place} ${day} · ${mins}:${secs}`;
    }

    syncHotbar();
    renderBackpack();
    renderCrafting();
}

function renderBackpack() {
    const bagList = document.getElementById("bag-list");
    if (!bagList) return;
    const rows = [];
    if (wood > 0) rows.push(`<div class="panel-item"><span>🪵 Wood</span><b>${wood}</b></div>`);
    if (sticks > 0) rows.push(`<div class="panel-item"><span>🥢 Stick</span><b>${sticks}</b></div>`);
    if (stone > 0) rows.push(`<div class="panel-item"><span>🪨 Stone</span><b>${stone}</b></div>`);
    if (coal > 0) rows.push(`<div class="panel-item"><span>⚫ Coal</span><b>${coal}</b></div>`);
    if (coconuts > 0) rows.push(`<div class="panel-item"><span>🥥 Coconut</span><b>${coconuts}</b></div>`);
    if (torchCount > 0) rows.push(`<div class="panel-item"><span>🔦 Torch</span><b>${torchCount}</b></div>`);
    if (campfireItems > 0) rows.push(`<div class="panel-item"><span>🔥 Campfire</span><b>${campfireItems}</b></div>`);
    if (hasStoneAxe) rows.push(`<div class="panel-item"><span>🪓 Stone Axe</span><b>Owned</b></div>`);
    else if (hasWoodAxe) rows.push(`<div class="panel-item"><span>🪓 Wood Axe</span><b>Owned</b></div>`);
    if (hasStonePick) rows.push(`<div class="panel-item"><span>⛏️ Stone Pick</span><b>Owned</b></div>`);
    else if (hasWoodPick) rows.push(`<div class="panel-item"><span>⛏️ Wood Pick</span><b>Owned</b></div>`);

    bagList.innerHTML = rows.length
        ? rows.join("")
        : `<div class="panel-item"><span>Backpack is empty</span></div>`;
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
    this.load.image("playerRaw", "Polish_20261225_134029906.jpg");
}

function makeTextures(scene) {
    // Grass tree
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
    // Coconut palm tree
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
        // Coconuts
        ctx.fillStyle = "#4a2e16";
        ctx.fillRect(11, 15, 4, 4); ctx.fillRect(17, 15, 4, 4);
        scene.textures.addCanvas("palmTex", c);
    }
    // Tree stump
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
    makeTextures(scene);

    islandLayer = scene.add.group();
    caveEntrances = scene.physics.add.staticGroup();
    trees = scene.physics.add.staticGroup();
    campfires = scene.add.group();

    // Build random uneven island shape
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

    // 1–2 random cave entrances on grass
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

    // Spawn regular trees on grass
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

    // Spawn coconut palm trees on sand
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

    // Cave background (hidden while outside)
    caveBg = scene.add.rectangle(WORLD_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x1b1e26)
        .setDepth(1)
        .setVisible(false);

    // Player spritesheet slicer
    let frameW = 24;
    let frameH = 32;
    spriteReady = false;

    if (scene.textures.exists("playerRaw")) {
        const rawImg = scene.textures.get("playerRaw").getSourceImage();
        if (rawImg && rawImg.width >= 3 && rawImg.height >= 4) {
            frameW = Math.max(1, Math.floor(rawImg.width / 3));
            frameH = Math.max(1, Math.floor(rawImg.height / 4));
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
                    for (let i = 0; i < data.length; i += 4) {
                        if (data[i] >= 240 && data[i + 1] >= 240 && data[i + 2] >= 240) {
                            data[i + 3] = 0;
                        }
                    }
                    sctx.putImageData(imgData, 0, 0);
                } catch (e) {}
                if (scene.textures.exists("playerSheet")) scene.textures.remove("playerSheet");
                scene.textures.addSpriteSheet("playerSheet", sheetCanvas, {
                    frameWidth: frameW,
                    frameHeight: frameH
                });
                player = scene.physics.add.sprite(spawnX, spawnY, "playerSheet", 1);
                player.setDisplaySize(28, 36);
                player.body.setSize(Math.max(8, Math.floor(frameW * 0.55)), Math.max(8, Math.floor(frameH * 0.45)));
                player.body.setOffset(Math.floor(frameW * 0.22), Math.floor(frameH * 0.5));
                [
                    { key: "walk-down", frames: [0, 1, 2, 1] },
                    { key: "walk-left", frames: [3, 4, 5, 4] },
                    { key: "walk-right", frames: [6, 7, 8, 7] },
                    { key: "walk-up", frames: [9, 10, 11, 10] }
                ].forEach((a) => {
                    if (!scene.anims.exists(a.key)) {
                        scene.anims.create({
                            key: a.key,
                            frames: scene.anims.generateFrameNumbers("playerSheet", { frames: a.frames }),
                            frameRate: 8,
                            repeat: -1
                        });
                    }
                });
                spriteReady = true;
            }
        }
    }
    if (!player) {
        player = scene.add.rectangle(spawnX, spawnY, 20, 28, 0xe6b58c);
        scene.physics.add.existing(player);
    }

    player.setDepth(5);
    player.body.setCollideWorldBounds(true);
    scene.physics.add.collider(player, trees);
    scene.physics.add.collider(player, caveEntrances);

    scene.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
    scene.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    scene.cameras.main.startFollow(player, true, 0.08, 0.08);

    // Night lighting overlay
    nightOverlay = scene.add
        .rectangle(0, 0, scene.scale.width, scene.scale.height, 0x0b1628, 0)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(9);

    // Cave darkness vignette overlay (toggled inside cave, brightened by Torch)
    caveDarkness = scene.add.graphics().setScrollFactor(0).setDepth(8).setVisible(false);

    scene.scale.on("resize", (gameSize) => {
        if (nightOverlay && nightOverlay.active) {
            nightOverlay.setSize(gameSize.width, gameSize.height);
        }
    });

    cursors = scene.input.keyboard.createCursorKeys();
    keys = scene.input.keyboard.addKeys("W,A,S,D,E,C");

    scene.input.keyboard.on("keydown-E", () => interact());
    scene.input.keyboard.on("keydown-SPACE", () => interact());
    scene.input.keyboard.on("keydown-C", () => toggleCrouchStop());

    // Mobile controls
    document.querySelectorAll("[data-dir]").forEach((button) => {
        const dir = button.dataset.dir;
        button.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            unlockAudio();
            touchDirs[dir] = true;
        });
        const release = () => { touchDirs[dir] = false; };
        button.addEventListener("pointerup", release);
        button.addEventListener("pointerleave", release);
        button.addEventListener("pointercancel", release);
    });

    document.getElementById("btn
