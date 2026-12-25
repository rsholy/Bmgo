const config = {
    type: Phaser.AUTO,
    width: 480,
    height: 320,
    parent: "game-root",
    backgroundColor: "#287eae",
    pixelArt: true,
    physics: {
        default: "arcade",
        arcade: { debug: false }
    },
    scene: { preload, create, update }
};

const game = new Phaser.Game(config);

let player, cursors, keys, trees;
let wood = 0;
let woodText, messageText;

let touchDirs = {
    up: false,
    down: false,
    left: false,
    right: false
};
let lastFacing = "down";

function preload() {
    this.load.image("playerRaw", "Polish_20261225_134029906.jpg");
}

function create() {
    const scene = this;

    // 3x4 spritesheet slicer
    const rawImg = scene.textures.get("playerRaw").getSourceImage();
    const frameW = Math.floor(rawImg.width / 3);
    const frameH = Math.floor(rawImg.height / 4);

    const sheetCanvas = document.createElement("canvas");
    sheetCanvas.width = frameW * 3;
    sheetCanvas.height = frameH * 4;
    const sctx = sheetCanvas.getContext("2d");

    if (sctx) {
        sctx.imageSmoothingEnabled = false;
        sctx.drawImage(rawImg, 0, 0, sheetCanvas.width, sheetCanvas.height);

        // Remove white/near-white background pixels
        try {
            const imgData = sctx.getImageData(0, 0, sheetCanvas.width, sheetCanvas.height);
            const data = imgData.data;
            const threshold = 240;

            for (let i = 0; i < data.length; i += 4) {
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                if (r >= threshold && g >= threshold && b >= threshold) {
                    data[i + 3] = 0;
                }
            }
            sctx.putImageData(imgData, 0, 0);
        } catch (err) {
            console.warn("Could not strip white background:", err);
        }
    }

    if (scene.textures.exists("playerSheet")) {
        scene.textures.remove("playerSheet");
    }
    scene.textures.addSpriteSheet("playerSheet", sheetCanvas, {
        frameWidth: frameW,
        frameHeight: frameH
    });

    // Island ground
    for (let y = 0; y < 30; y++) {
        for (let x = 0; x < 40; x++) {
            const edge =
                x < 3 || y < 3 || x > 36 || y > 26;

            scene.add.rectangle(
                x * 32 + 16,
                y * 32 + 16,
                32, 32,
                edge ? 0xe5cf8a : 0x368c47
            );
        }
    }

    // Water around island
    for (let y = 0; y < 30; y++) {
        for (let x = 0; x < 40; x++) {
            if (x < 3 || y < 3 || x > 36 || y > 26) {
                scene.add.rectangle(
                    x * 32 + 16,
                    y * 32 + 16,
                    32, 32, 0x287eae
                ).setDepth(-1);
            }
        }
    }

    // Trees
    trees = scene.physics.add.staticGroup();

    for (let i = 0; i < 55; i++) {
        const x = Phaser.Math.Between(140, 1120);
        const y = Phaser.Math.Between(140, 720);

        const tree = scene.add.rectangle(
            x, y, 25, 30, 0x17652c
        );

        scene.physics.add.existing(tree, true);
        trees.add(tree);
    }

    // Player
    player = scene.physics.add.sprite(640, 480, "playerSheet", 1);
    player.setCollideWorldBounds(true);
    player.body.setSize(Math.floor(frameW * 0.6), Math.floor(frameH * 0.5));
    player.body.setOffset(Math.floor(frameW * 0.2), Math.floor(frameH * 0.45));

    scene.physics.add.collider(player, trees);

    const anims = [
        { key: "walk-down",  frames: [0, 1, 2, 1] },
        { key: "walk-left",  frames: [3, 4, 5, 4] },
        { key: "walk-right", frames: [6, 7, 8, 7] },
        { key: "walk-up",    frames: [9, 10, 11, 10] }
    ];

    anims.forEach(a => {
        if (!scene.anims.exists(a.key)) {
            scene.anims.create({
                key: a.key,
                frames: scene.anims.generateFrameNumbers("playerSheet", { frames: a.frames }),
                frameRate: 8,
                repeat: -1
            });
        }
    });

    // World and camera
    scene.physics.world.setBounds(0, 0, 1280, 960);

    scene.cameras.main.setBounds(0, 0, 1280, 960);
    scene.cameras.main.startFollow(player, true, 0.08, 0.08);

    // Keyboard
    cursors = scene.input.keyboard.createCursorKeys();
    keys = scene.input.keyboard.addKeys("W,A,S,D,E");

    // Game HUD
    woodText = scene.add.text(12, 12, "Wood: 0", {
        fontSize: "16px",
        color: "#ffffff",
        backgroundColor: "#263b38",
        padding: 8
    }).setScrollFactor(0).setDepth(10);

    messageText = scene.add.text(
        12, 52, "Welcome to the island!", {
            fontSize: "12px",
            color: "#ffffff",
            backgroundColor: "#263b38",
            padding: 5
        }
    ).setScrollFactor(0).setDepth(10);

    // Interaction
    scene.input.keyboard.on("keydown-E", () => {
        interact(scene);
    });

    // Mobile controls
    document.querySelectorAll("[data-dir]").forEach(button => {
        const dir = button.dataset.dir;

        button.addEventListener("pointerdown", e => {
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
}

function update() {
    if (!player || !player.body) return;

    const speed = 150;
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

        if (Math.abs(vx) > Math.abs(vy)) {
            lastFacing = vx < 0 ? "left" : "right";
        } else {
            lastFacing = vy < 0 ? "up" : "down";
        }
        player.anims.play("walk-" + lastFacing, true);
    } else {
        body.setVelocity(0, 0);
        player.anims.stop();
        const idleFrame = { down: 1, left: 4, right: 7, up: 10 }[lastFacing];
        player.setFrame(idleFrame);
    }
}

function interact(scene) {
    let closest = null;
    let distance = 50;

    trees.children.iterate(tree => {
        if (!tree.active) return;

        const d = Phaser.Math.Distance.Between(
            player.x, player.y,
            tree.x, tree.y
        );

        if (d < distance) {
            closest = tree;
            distance = d;
        }
    });

    if (closest) {
        wood++;
        woodText.setText("Wood: " + wood);
        messageText.setText("You collected wood!");
        closest.destroy();
    } else {
        messageText.setText("Nothing nearby!");
    }
}
