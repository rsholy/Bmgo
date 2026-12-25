// ISLAND: LOST — beta.03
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

let player, cursors, keys, trees, campfires;
let wood = 0;
let hp = 100;
let day = 1;
let hasAxe = false;
let campfireCount = 0;
let isCrouching = false;
let nightOverlay;
let lastFacing = "down";
let spriteReady = false;
let cycleElapsedMs = 0;
let hpDrainAccumulatorMs = 0;

const CYCLE_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const NIGHT_START_RATIO = 0.7; // First 3:30 day, last 1:30 night

const touchDirs = {
    up: false,
    down: false,
    left: false,
    right: false
};

function stopAllMovement() {
    touchDirs.up = false;
    touchDirs.down = false;
    touchDirs.left = false;
    touchDirs.right = false;
    if (player && player.body) {
        player.body.setVelocity(0, 0);
    }
}

function toggleCrouchStop() {
    stopAllMovement();
    isCrouching = !isCrouching;
    const btn = document.getElementById("btn-stop");
    if (btn) {
        btn.classList.toggle("crouching", isCrouching);
        btn.textContent = isCrouching ? "CROUCH" : "STOP";
    }
    if (player) {
        player.setScale(isCrouching ? 0.92 : 1, isCrouching ? 0.8 : 1);
    }
    setStatusMessage(isCrouching ? "Stopped (Crouching)." : "Standing.");
}

function closePanels() {
    document.getElementById("craft-panel")?.classList.remove("open");
    document.getElementById("bag-panel")?.classList.remove("open");
}

function setStatusMessage(text) {
    const el = document.getElementById("message");
    if (el) el.textContent = text;
}

function syncHud() {
    const remainingSec = Math.max(
        0,
        Math.ceil(
            (CYCLE_DURATION_MS - (cycleElapsedMs % CYCLE_DURATION_MS)) / 1000
        )
    );
    const mins = Math.floor(remainingSec / 60);
    const secs = String(remainingSec % 60).padStart(2, "0");
    const isNight =
        (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS >=
        NIGHT_START_RATIO;

    const hudWood = document.getElementById("hud-wood");
    const hudHp = document.getElementById("hud-hp");
    const hudTime = document.getElementById("hud-time");
    if (hudWood) hudWood.textContent = String(wood);
    if (hudHp) hudHp.textContent = String(hp);
    if (hudTime) {
        hudTime.textContent = `${isNight ? "🌙 Night" : "☀️ Day"} ${day} · ${mins}:${secs}`;
    }

    const bagWood = document.getElementById("bag-wood");
    const bagAxe = document.getElementById("bag-axe");
    const bagFires = document.getElementById("bag-fires");
    if (bagWood) bagWood.textContent = String(wood);
    if (bagAxe) bagAxe.textContent = hasAxe ? "Yes (2x Wood)" : "No";
    if (bagFires) bagFires.textContent = String(campfireCount);
}

function preload() {
    this.load.image("playerRaw", "Polish_20261225_134029906.jpg");
}

function createTreeTexture(scene) {
    if (scene.textures.exists("treeTex")) return;
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 40;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;

    // Trunk
    ctx.fillStyle = "#6e4324";
    ctx.fillRect(12, 24, 8, 14);
    ctx.fillStyle = "#4d2d16";
    ctx.fillRect(17, 24, 3, 14);

    // Canopy
    ctx.fillStyle = "#145326";
    ctx.fillRect(4, 12, 24, 14);
    ctx.fillRect(8, 6, 16, 8);

    ctx.fillStyle = "#227a38";
    ctx.fillRect(6, 10, 18, 11);
    ctx.fillRect(10, 4, 12, 7);

    ctx.fillStyle = "#3ca34e";
    ctx.fillRect(9, 7, 7, 5);

    scene.textures.addCanvas("treeTex", c);
}

function create() {
    const scene = this;
    const worldW = 1280;
    const worldH = 960;

    createTreeTexture(scene);

    // Island ground & ocean
    for (let y = 0; y < 30; y++) {
        for (let x = 0; x < 40; x++) {
            const isWater = x < 3 || y < 3 || x > 36 || y > 26;
            const isSand =
                !isWater && (x === 3 || y === 3 || x === 36 || y === 26);
            const color = isWater ? 0x287eae : isSand ? 0xe5cf8a : 0x368c47;
            scene.add.rectangle(x * 32 + 16, y * 32 + 16, 32, 32, color);
        }
    }

    // Trees
    trees = scene.physics.add.staticGroup();
    const spawnX = 640;
    const spawnY = 480;

    for (let i = 0; i < 55; i++) {
        const x = Phaser.Math.Between(140, 1120);
        const y = Phaser.Math.Between(140, 720);
        if (Phaser.Math.Distance.Between(x, y, spawnX, spawnY) < 68) continue;

        const tree = scene.add.image(x, y, "treeTex").setOrigin(0.5, 0.85);
        scene.physics.add.existing(tree, true);
        tree.body.setSize(16, 12);
        tree.body.setOffset(8, 24);
        trees.add(tree);
    }

    campfires = scene.add.group();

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
                } catch (err) {
                    console.warn("Could not strip white background:", err);
                }

                if (scene.textures.exists("playerSheet")) {
                    scene.textures.remove("playerSheet");
                }
                scene.textures.addSpriteSheet("playerSheet", sheetCanvas, {
                    frameWidth: frameW,
                    frameHeight: frameH
                });

                player = scene.physics.add.sprite(spawnX, spawnY, "playerSheet", 1);
                player.setDisplaySize(28, 36);
                player.body.setSize(
                    Math.max(8, Math.floor(frameW * 0.55)),
                    Math.max(8, Math.floor(frameH * 0.45))
                );
                player.body.setOffset(
                    Math.floor(frameW * 0.22),
                    Math.floor(frameH * 0.5)
                );

                const anims = [
                    { key: "walk-down", frames: [0, 1, 2, 1] },
                    { key: "walk-left", frames: [3, 4, 5, 4] },
                    { key: "walk-right", frames: [6, 7, 8, 7] },
                    { key: "walk-up", frames: [9, 10, 11, 10] }
                ];
                anims.forEach((a) => {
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

    scene.physics.world.setBounds(0, 0, worldW, worldH);
    scene.cameras.main.setBounds(0, 0, worldW, worldH);
    scene.cameras.main.startFollow(player, true, 0.08, 0.08);

    cursors = scene.input.keyboard.createCursorKeys();
    keys = scene.input.keyboard.addKeys("W,A,S,D,E,C");

    // Full-screen night lighting overlay
    nightOverlay = scene.add
        .rectangle(0, 0, scene.scale.width, scene.scale.height, 0x0b1628, 0)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(9);

    scene.scale.on("resize", (gameSize) => {
        if (nightOverlay && nightOverlay.active) {
            nightOverlay.setSize(gameSize.width, gameSize.height);
        }
    });

    scene.input.keyboard.on("keydown-E", () => interact());
    scene.input.keyboard.on("keydown-SPACE", () => interact());
    scene.input.keyboard.on("keydown-C", () => toggleCrouchStop());

    // Mobile D-pad
    document.querySelectorAll("[data-dir]").forEach((button) => {
        const dir = button.dataset.dir;
        button.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            touchDirs[dir] = true;
        });
        const release = () => {
            touchDirs[dir] = false;
        };
        button.addEventListener("pointerup", release);
        button.addEventListener("pointerleave", release);
        button.addEventListener("pointercancel", release);
    });

    // Center Stop / Crouch button
    const stopBtn = document.getElementById("btn-stop");
    if (stopBtn) {
        stopBtn.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            toggleCrouchStop();
        });
    }

    // Crafting & Backpack toggles
    const toggleCraft = document.getElementById("toggle-craft");
    const toggleBag = document.getElementById("toggle-bag");
    const craftPanel = document.getElementById("craft-panel");
    const bagPanel = document.getElementById("bag-panel");

    if (toggleCraft && craftPanel && bagPanel) {
        toggleCraft.addEventListener("click", () => {
            bagPanel.classList.remove("open");
            craftPanel.classList.toggle("open");
        });
    }
    if (toggleBag && craftPanel && bagPanel) {
        toggleBag.addEventListener("click", () => {
            craftPanel.classList.remove("open");
            bagPanel.classList.toggle("open");
            syncHud();
        });
    }

    syncHud();
}

function update(_, delta) {
    if (!player || !player.body) return;

    const prevCycle = Math.floor(cycleElapsedMs / CYCLE_DURATION_MS);
    cycleElapsedMs += delta;
    const nextCycle = Math.floor(cycleElapsedMs / CYCLE_DURATION_MS);
    if (nextCycle > prevCycle) {
        day += 1;
        setStatusMessage(`Day ${day} begins!`);
    }

    const cyclePos = (cycleElapsedMs % CYCLE_DURATION_MS) / CYCLE_DURATION_MS;
    const isNight = cyclePos >= NIGHT_START_RATIO;
    const targetAlpha = isNight ? 0.55 : 0;
    if (nightOverlay) {
        nightOverlay.alpha = Phaser.Math.Linear(nightOverlay.alpha, targetAlpha, 0.02);
    }

    hpDrainAccumulatorMs += delta;
    if (hpDrainAccumulatorMs >= 4000) {
        hpDrainAccumulatorMs = 0;
        const nearFire = campfires
            .getChildren()
            .some(
                (f) =>
                    f.active &&
                    Phaser.Math.Distance.Between(player.x, player.y, f.x, f.y) < 95
            );
        if (isNight && !nearFire && hp > 0) {
            hp = Math.max(0, hp - 5);
            setStatusMessage("It's cold at night! Open Crafting to build a campfire.");
        } else if (nearFire && hp < 100) {
            hp = Math.min(100, hp + 3);
        }
    }

    syncHud();

    // Movement
    const speed = isCrouching ? 75 : 150;
    const body = player.body;
    let vx = 0;
    let vy = 0;

    if (cursors.left.isDown || keys.A.isDown || touchDirs.left) vx -= 1;
    if (cursors.right.isDown || keys.D.isDown || touchDirs.right) vx += 1;
    if (cursors.up.isDown || keys.W.isDown || touchDirs.up) vy -= 1;
    if (cursors.down.isDown || keys.S.isDown || touchDirs.down) vy += 1;

    if (vx !== 0 || vy !== 0) {
        const len = Math.hypot(vx, vy);
        body.setVelocity((vx / len) * speed, (vy / len) * speed);
        lastFacing =
            Math.abs(vx) > Math.abs(vy)
                ? vx < 0
                    ? "left"
                    : "right"
                : vy < 0
                ? "up"
                : "down";
        if (spriteReady && player.anims) {
            player.anims.play("walk-" + lastFacing, true);
        }
    } else {
        body.setVelocity(0, 0);
        if (spriteReady && player.anims) {
            player.anims.stop();
            player.setFrame({ down: 1, left: 4, right: 7, up: 10 }[lastFacing]);
        }
    }
}

function interact() {
    if (!player || !trees) return;

    let closest = null;
    let closestDist = 56;

    for (const tree of trees.getChildren()) {
        if (!tree || !tree.active) continue;
        const d = Phaser.Math.Distance.Between(player.x, player.y, tree.x, tree.y);
        if (d < closestDist) {
            closest = tree;
            closestDist = d;
        }
    }

    if (closest) {
        const gain = hasAxe ? 2 : 1;
        wood += gain;
        closest.destroy();
        syncHud();
        setStatusMessage(`Collected +${gain} wood!`);
    } else {
        setStatusMessage("Nothing nearby to chop.");
    }
}

function craftItem(item) {
    const scene = game.scene.scenes[0];
    if (!scene || !player) return;

    if (item === "campfire") {
        if (wood < 3) return setStatusMessage("Need 3 Wood for a Campfire.");
        wood -= 3;
        campfireCount += 1;
        const fire = scene.add
            .rectangle(player.x, player.y + 18, 18, 18, 0xff7b29)
            .setDepth(4);
        campfires.add(fire);
        syncHud();
        setStatusMessage("Crafted a Campfire! Stay near it at night.");
    } else if (item === "axe") {
        if (hasAxe) return setStatusMessage("You already crafted an Axe.");
        if (wood < 5) return setStatusMessage("Need 5 Wood for an Axe.");
        wood -= 5;
        hasAxe = true;
        syncHud();
        setStatusMessage("Crafted an Axe! Trees now drop 2 Wood.");
    } else if (item === "bandage") {
        if (wood < 4) return setStatusMessage("Need 4 Wood for a Bandage.");
        if (hp >= 100) return setStatusMessage("HP is already full.");
        wood -= 4;
        hp = Math.min(100, hp + 25);
        syncHud();
        setStatusMessage("Used a Bandage (+25 HP).");
    }
}
