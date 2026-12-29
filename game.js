(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startButton = document.getElementById("start-button");
  const scoreElement = document.getElementById("score");
  const timeElement = document.getElementById("time");
  const livesElement = document.getElementById("lives");
  const chargeElement = document.getElementById("charge");
  const bestElement = document.getElementById("best-score");
  const pauseButton = document.getElementById("pause-button");

  const W = 960;
  const H = 600;
  const FLOOR = 506;
  const ROUND_LENGTH = 60;
  const vents = [180, 388, 590, 790];
  const keys = new Set();
  const touch = { left: false, right: false, jump: false };
  const stars = Array.from({ length: 95 }, (_, i) => ({
    x: (i * 193 + 39) % W,
    y: 82 + ((i * 79) % 310),
    size: .7 + (i % 4) * .35,
    phase: i * .72
  }));
  const player = { x: 480, y: FLOOR - 42, vx: 0, vy: 0, w: 27, h: 39, grounded: true, invulnerable: 0, dashTime: 0, dashCooldown: 0, facing: 1 };
  let state = "ready";
  let elapsed = 0;
  let score = 0;
  let lives = 3;
  let charge = 0;
  let clock = 0;
  let lastFrame = 0;
  let particles = [];
  let droplets = [];
  let shake = 0;
  let best = Number(localStorage.getItem("geyserChronographBest") || 0);
  bestElement.textContent = formatScore(best);

  const random = (min, max) => min + Math.random() * (max - min);
  function formatScore(value) {
    return String(value).padStart(4, "0");
  }

  const geysers = vents.map((x, i) => ({
    x,
    phase: random(0, 3.8),
    interval: 3.3 + i * .27,
    warning: .85,
    duration: 1.8,
    height: 0,
    mode: "idle",
    cooldown: random(.1, 2.2)
  }));

  function resizeCanvas() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function startGame() {
    elapsed = 0;
    score = 0;
    lives = 3;
    charge = 0;
    clock = 0;
    particles = [];
    droplets = [];
    player.x = 480;
    player.y = FLOOR - player.h;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.invulnerable = 0;
    player.dashTime = 0;
    player.dashCooldown = 0;
    geysers.forEach((geyser, i) => {
      geyser.mode = "idle";
      geyser.phase = 0;
      geyser.cooldown = .5 + i * .38;
      geyser.height = 0;
    });
    updateHud();
    overlay.classList.add("hidden");
    state = "playing";
  }

  function finishGame(won) {
    state = "over";
    const newBest = score > best;
    if (newBest) {
      best = score;
      localStorage.setItem("geyserChronographBest", String(best));
      bestElement.textContent = formatScore(best);
    }
    document.getElementById("overlay-eyebrow").textContent = won ? "EXPEDITION COMPLETE" : "FIELD STUDY ENDED";
    document.getElementById("overlay-title").innerHTML = won ? "Time<br><em>well spent.</em>" : "The earth<br><em>keeps time.</em>";
    document.getElementById("overlay-copy").innerHTML = `${won ? "You mastered the springs." : "The springs claimed this round."}<br>Score: <b>${formatScore(score)}</b>${newBest ? " · NEW BEST!" : ""}`;
    startButton.innerHTML = 'RUN IT BACK <span aria-hidden="true">↗</span>';
    overlay.classList.remove("hidden");
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      document.getElementById("overlay-eyebrow").textContent = "EXPEDITION PAUSED";
      document.getElementById("overlay-title").innerHTML = "Catch<br><em>your breath.</em>";
      document.getElementById("overlay-copy").textContent = "The springs will wait. Your timing will not.";
      startButton.innerHTML = 'RESUME EXPEDITION <span aria-hidden="true">↗</span>';
      overlay.classList.remove("hidden");
    } else if (state === "paused") {
      state = "playing";
      overlay.classList.add("hidden");
    }
  }

  function updateHud() {
    scoreElement.textContent = formatScore(score);
    timeElement.textContent = String(Math.max(0, Math.ceil(ROUND_LENGTH - elapsed))).padStart(2, "0");
    livesElement.textContent = `${"♥ ".repeat(lives).trim()}${"♡ ".repeat(3 - lives)}`.trim();
    livesElement.setAttribute("aria-label", `${lives} ${lives === 1 ? "life" : "lives"}`);
    chargeElement.style.width = `${charge}%`;
  }

  function spawnBurst(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const angle = random(0, Math.PI * 2);
      const speed = random(35, 175);
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: random(.35, .8), maxLife: .8, size: random(2, 5), color });
    }
  }

  function startEruption(geyser) {
    geyser.mode = "warning";
    geyser.phase = 0;
    geyser.height = 0;
    for (let i = 0; i < 3; i++) {
      droplets.push({
        x: geyser.x + random(-12, 12),
        y: FLOOR - random(90, 150),
        vx: random(-22, 22),
        vy: random(-35, 15),
        radius: random(6, 8),
        phase: random(0, Math.PI * 2),
        collected: false
      });
    }
  }

  function updateGeysers(dt) {
    for (const geyser of geysers) {
      if (geyser.mode === "idle") {
        geyser.cooldown -= dt;
        if (geyser.cooldown <= 0) startEruption(geyser);
      } else {
        geyser.phase += dt;
        if (geyser.mode === "warning" && geyser.phase >= geyser.warning) {
          geyser.mode = "active";
          geyser.phase = 0;
          spawnBurst(geyser.x, FLOOR - 12, "#71d9d2", 16);
        } else if (geyser.mode === "active") {
          const progress = geyser.phase / geyser.duration;
          geyser.height = Math.sin(Math.min(1, progress) * Math.PI) * (190 + (ROUND_LENGTH - elapsed) * .9);
          if (progress >= 1) {
            geyser.mode = "cooldown";
            geyser.phase = 0;
            geyser.height = 0;
          }
        } else if (geyser.mode === "cooldown" && geyser.phase > .7) {
          geyser.mode = "idle";
          geyser.cooldown = geyser.interval * random(.8, 1.2);
        }
      }

      if (geyser.mode === "active" && player.invulnerable <= 0 && player.dashTime <= 0) {
        const overlapsX = Math.abs(player.x - geyser.x) < 34;
        const overlapsY = player.y + player.h > FLOOR - geyser.height;
        if (overlapsX && overlapsY) hitPlayer();
      }
    }
  }

  function hitPlayer() {
    lives -= 1;
    player.invulnerable = 1.35;
    player.vy = -320;
    player.vx = player.x < W / 2 ? -220 : 220;
    shake = .25;
    spawnBurst(player.x, player.y + player.h / 2, "#f18b76", 18);
    updateHud();
    if (lives <= 0) finishGame(false);
  }

  function updatePlayer(dt) {
    const left = keys.has("ArrowLeft") || keys.has("KeyA") || touch.left;
    const right = keys.has("ArrowRight") || keys.has("KeyD") || touch.right;
    const jump = keys.has("Space") || keys.has("ArrowUp") || keys.has("KeyW") || touch.jump;
    const dash = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const direction = (right ? 1 : 0) - (left ? 1 : 0);

    if (direction) {
      player.facing = direction;
      if (player.dashTime <= 0) player.vx += direction * 1350 * dt;
    } else if (player.dashTime <= 0) {
      player.vx *= Math.pow(.001, dt);
    }
    player.vx = Math.max(-255, Math.min(255, player.vx));

    if (jump && player.grounded) {
      player.vy = -565;
      player.grounded = false;
      spawnBurst(player.x, FLOOR - 4, "#d0d5aa", 5);
    }
    if (dash && player.dashCooldown <= 0) {
      player.dashTime = .2;
      player.dashCooldown = .85;
      player.vx = player.facing * 630;
      player.vy = 0;
      spawnBurst(player.x, player.y + player.h / 2, "#f4d57f", 8);
    }

    player.dashTime = Math.max(0, player.dashTime - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.vy += (player.dashTime > 0 ? 0 : 1500) * dt;
    player.x += player.vx * dt;
    player.y += player.vy * dt;

    if (player.x < 20) { player.x = 20; player.vx = Math.max(0, player.vx); }
    if (player.x > W - 20) { player.x = W - 20; player.vx = Math.min(0, player.vx); }
    if (player.y + player.h >= FLOOR) {
      player.y = FLOOR - player.h;
      player.vy = 0;
      player.grounded = true;
    } else player.grounded = false;
  }

  function updateCollectibles(dt) {
    for (const drop of droplets) {
      drop.phase += dt * 3;
      drop.vy += 120 * dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      if (!drop.collected && Math.abs(player.x - drop.x) < 22 && Math.abs(player.y + player.h / 2 - drop.y) < 26) {
        drop.collected = true;
        score += 100;
        charge = Math.min(100, charge + 13);
        spawnBurst(drop.x, drop.y, "#f2d274", 12);
      }
    }
    droplets = droplets.filter(drop => !drop.collected && drop.y < FLOOR + 30);
  }

  function updateEffects(dt) {
    particles = particles.filter(p => p.life > 0);
    for (const p of particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 95 * dt;
      p.vx *= .99;
    }
    shake = Math.max(0, shake - dt);
  }

  function update(dt) {
    if (state !== "playing") return;
    elapsed += dt;
    clock += dt;
    updatePlayer(dt);
    updateGeysers(dt);
    updateCollectibles(dt);
    updateEffects(dt);
    if (Math.floor(elapsed * 4) !== Math.floor((elapsed - dt) * 4)) updateHud();
    if (elapsed >= ROUND_LENGTH && state === "playing") finishGame(true);
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#102e3a");
    sky.addColorStop(.58, "#17434a");
    sky.addColorStop(1, "#263e3a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(690, 170, 15, 690, 170, 430);
    glow.addColorStop(0, "rgba(227,198,124,.12)");
    glow.addColorStop(1, "rgba(227,198,124,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 65, W, 430);

    for (const star of stars) {
      const twinkle = .35 + Math.sin(clock * 1.5 + star.phase) * .2;
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = "#d3d9b8";
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = "#173b40";
    ctx.beginPath();
    ctx.moveTo(0, 347);
    ctx.lineTo(110, 231);
    ctx.lineTo(195, 332);
    ctx.lineTo(310, 210);
    ctx.lineTo(434, 348);
    ctx.lineTo(565, 238);
    ctx.lineTo(711, 353);
    ctx.lineTo(837, 220);
    ctx.lineTo(960, 337);
    ctx.lineTo(960, FLOOR);
    ctx.lineTo(0, FLOOR);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(173, 194, 161, .18)";
    ctx.beginPath();
    ctx.moveTo(110, 231); ctx.lineTo(143, 270); ctx.lineTo(127, 258); ctx.lineTo(111, 270); ctx.lineTo(94, 249); ctx.closePath();
    ctx.moveTo(310, 210); ctx.lineTo(352, 257); ctx.lineTo(330, 247); ctx.lineTo(306, 263); ctx.lineTo(282, 239); ctx.closePath();
    ctx.moveTo(837, 220); ctx.lineTo(875, 259); ctx.lineTo(854, 249); ctx.lineTo(834, 265); ctx.lineTo(816, 242); ctx.closePath();
    ctx.fill();

    const mist = ctx.createLinearGradient(0, 345, 0, FLOOR);
    mist.addColorStop(0, "rgba(120, 203, 190, 0)");
    mist.addColorStop(1, "rgba(151, 213, 192, .12)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 345, W, FLOOR - 345);
  }

  function drawGround() {
    ctx.fillStyle = "#263b38";
    ctx.fillRect(0, FLOOR, W, H - FLOOR);
    ctx.fillStyle = "#b5b28a";
    ctx.fillRect(0, FLOOR, W, 3);
    ctx.fillStyle = "rgba(213, 196, 139, .25)";
    for (let i = 0; i < W; i += 29) {
      const seed = (i * 17) % 13;
      ctx.fillRect(i, FLOOR + 13 + seed, 3, 2);
      ctx.fillRect(i + 12, FLOOR + 28 + (seed % 7), 2, 2);
    }
    ctx.fillStyle = "rgba(123, 194, 178, .12)";
    ctx.fillRect(0, FLOOR - 16, W, 16);
  }

  function drawGeysers() {
    for (const geyser of geysers) {
      const active = geyser.mode === "active";
      const warning = geyser.mode === "warning";
      const pulse = .5 + Math.sin(clock * 8 + geyser.x) * .5;
      ctx.fillStyle = active ? "rgba(124, 224, 221, .65)" : warning ? `rgba(246, 192, 106, ${.25 + pulse * .32})` : "rgba(114, 163, 147, .2)";
      ctx.beginPath();
      ctx.ellipse(geyser.x, FLOOR + 1, active ? 36 : 24, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      if (warning) {
        ctx.strokeStyle = `rgba(245, 204, 121, ${.25 + pulse * .55})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(geyser.x, FLOOR - 2, 18 + pulse * 8, 4 + pulse * 2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#e9c87a";
        ctx.font = "9px DM Mono, monospace";
        ctx.textAlign = "center";
        ctx.fillText("!", geyser.x, FLOOR - 19 - pulse * 3);
      }

      if (active && geyser.height > 0) {
        const top = FLOOR - geyser.height;
        const jet = ctx.createLinearGradient(geyser.x - 25, top, geyser.x + 25, FLOOR);
        jet.addColorStop(0, "rgba(133, 225, 222, .12)");
        jet.addColorStop(.5, "rgba(132, 228, 223, .62)");
        jet.addColorStop(1, "rgba(130, 212, 204, .2)");
        ctx.fillStyle = jet;
        ctx.beginPath();
        ctx.moveTo(geyser.x - 8, FLOOR);
        ctx.bezierCurveTo(geyser.x - 36, FLOOR - geyser.height * .45, geyser.x - 10, top + 20, geyser.x + Math.sin(clock * 5 + geyser.x) * 5, top);
        ctx.bezierCurveTo(geyser.x + 31, top + geyser.height * .38, geyser.x + 23, FLOOR - geyser.height * .25, geyser.x + 8, FLOOR);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(204, 251, 237, .65)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(geyser.x - 5, FLOOR - 5);
        ctx.quadraticCurveTo(geyser.x - 17, FLOOR - geyser.height * .53, geyser.x + 1, top + 13);
        ctx.stroke();
        for (let i = 0; i < 5; i++) {
          const py = FLOOR - ((clock * 170 + i * 57 + geyser.x) % Math.max(30, geyser.height));
          ctx.fillStyle = "rgba(218, 250, 233, .7)";
          ctx.beginPath();
          ctx.arc(geyser.x + Math.sin(clock * 4 + i) * 13, py, 1.8 + (i % 2), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawCollectibles() {
    for (const drop of droplets) {
      const y = drop.y + Math.sin(drop.phase) * 4;
      ctx.save();
      ctx.translate(drop.x, y);
      ctx.rotate(Math.sin(drop.phase * .5) * .12);
      ctx.fillStyle = "#f4d57f";
      ctx.shadowColor = "#f5d37b";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(0, -drop.radius);
      ctx.quadraticCurveTo(drop.radius * 1.15, -drop.radius * .15, drop.radius * .65, drop.radius * .72);
      ctx.quadraticCurveTo(0, drop.radius * 1.45, -drop.radius * .65, drop.radius * .72);
      ctx.quadraticCurveTo(-drop.radius * 1.15, -drop.radius * .15, 0, -drop.radius);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff1bd";
      ctx.beginPath();
      ctx.arc(-2, -2, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayer() {
    if (player.invulnerable > 0 && Math.floor(clock * 15) % 2 === 0) return;
    const x = player.x;
    const y = player.y;
    ctx.save();
    ctx.translate(x, y);
    if (player.dashTime > 0) {
      ctx.globalAlpha = .25;
      ctx.fillStyle = "#f3d37e";
      ctx.fillRect(-player.facing * 27, 8, player.w, player.h - 4);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "#e9c67c";
    ctx.beginPath();
    ctx.ellipse(0, 13, 12, 14, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#263b3b";
    ctx.fillRect(-10, 12, 20, 23);
    ctx.fillStyle = "#d8d0a6";
    ctx.fillRect(-8, 27, 7, 11);
    ctx.fillRect(2, 27, 7, 11);
    ctx.fillStyle = "#e9c67c";
    ctx.fillRect(-13, 18, 5, 12);
    ctx.fillRect(8, 18, 5, 12);
    ctx.fillStyle = "#f5f0d7";
    ctx.fillRect(player.facing > 0 ? 2 : -8, 7, 6, 3);
    ctx.fillStyle = "#172a30";
    ctx.fillRect(player.facing > 0 ? 6 : -8, 7, 2, 3);
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawAmbientDetails() {
    ctx.fillStyle = "rgba(224, 208, 155, .35)";
    ctx.font = "9px DM Mono, monospace";
    ctx.textAlign = "left";
    ctx.fillText("OBSERVATION DECK // 2,357 M", 22, 93);
    ctx.textAlign = "right";
    ctx.fillText("SPRING ACTIVITY: " + (geysers.filter(g => g.mode === "active").length ? "HIGH" : "MONITORING"), W - 22, 93);
    ctx.textAlign = "left";
  }

  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate(random(-4, 4) * shake * 4, random(-3, 3) * shake * 4);
    drawBackground();
    drawAmbientDetails();
    drawGeysers();
    drawGround();
    drawCollectibles();
    drawPlayer();
    drawParticles();
    ctx.restore();
  }

  function frame(timestamp) {
    const dt = Math.min(.035, (timestamp - lastFrame) / 1000 || 0);
    lastFrame = timestamp;
    update(dt);
    if (state !== "playing") updateEffects(dt);
    draw();
    requestAnimationFrame(frame);
  }

  startButton.addEventListener("click", () => {
    if (state === "paused") togglePause();
    else {
      document.getElementById("overlay-eyebrow").textContent = "A TIMING ARCADE";
      document.getElementById("overlay-title").innerHTML = "Geyser<br><em>Chronograph</em>";
      document.getElementById("overlay-copy").innerHTML = "Read the earth. Ride the rhythm.<br>Collect chrono sparks and survive the springs.";
      startButton.innerHTML = 'BEGIN EXPEDITION <span aria-hidden="true">↗</span>';
      startGame();
    }
  });

  pauseButton.addEventListener("click", togglePause);
  window.addEventListener("keydown", event => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.code === "KeyP" && !event.repeat) togglePause();
    if (event.code === "Enter" && (state === "ready" || state === "over")) startButton.click();
  });
  window.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => {
    keys.clear();
    touch.left = touch.right = touch.jump = false;
  });

  document.querySelectorAll("[data-control]").forEach(button => {
    const control = button.dataset.control;
    const setPressed = pressed => {
      if (control === "left" || control === "right" || control === "jump") touch[control] = pressed;
      if (control === "dash" && pressed) keys.add("ShiftRight");
      if (control === "dash" && !pressed) keys.delete("ShiftRight");
    };
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      setPressed(true);
    });
    button.addEventListener("pointerup", () => setPressed(false));
    button.addEventListener("pointercancel", () => setPressed(false));
    button.addEventListener("lostpointercapture", () => setPressed(false));
  });

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();
  requestAnimationFrame(frame);
})();
