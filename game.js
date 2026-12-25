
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
    scene: { create, update }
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

function create() {
    const scene = this;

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
    player = scene.add.rectangle(
        640, 480, 18, 25, 0xe6b58c
    );

    scene.physics.add.existing(player);
    player.body.setCollideWorldBounds(true);

    scene.physics.add.collider(player, trees);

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

    body.setVelocity(0);

    if (cursors.left.isDown || keys.A.isDown || touchDirs.left) {
        body.setVelocityX(-speed);
    } else if (cursors.right.isDown || keys.D.isDown || touchDirs.right) {
        body.setVelocityX(speed);
    }

    if (cursors.up.isDown || keys.W.isDown || touchDirs.up) {
        body.setVelocityY(-speed);
    } else if (cursors.down.isDown || keys.S.isDown || touchDirs.down) {
        body.setVelocityY(speed);
    }

    body.velocity.normalize().scale(speed);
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
