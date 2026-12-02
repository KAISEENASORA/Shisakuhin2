const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const overlayEyebrow = document.getElementById("overlayEyebrow");
const overlayTitle = document.getElementById("overlayTitle");
const overlayText = document.getElementById("overlayText");
const startButton = document.getElementById("startButton");
const pauseButton = document.getElementById("pauseButton");
const pauseIcon = document.getElementById("pauseIcon");
const musicButton = document.getElementById("musicButton");
const musicIcon = document.getElementById("musicIcon");
const scoreElement = document.getElementById("score");
const bestElement = document.getElementById("best");
const timeLeftElement = document.getElementById("timeLeft");
const leftButton = document.getElementById("leftButton");
const rightButton = document.getElementById("rightButton");
const upButton = document.getElementById("upButton");
const downButton = document.getElementById("downButton");

const GOAL_TIME = 60;
const START_DELAY_SECONDS = 5;
const OBSTACLE_SPEED = 205;
const CLEAR_ANIMATION_DURATION = 0.8;
const CLEAR_TARGET_DURATION = 0.65;
const keys = { left: false, right: false, up: false, down: false };
let width = 0;
let height = 0;
let player;
let obstacles = [];
let particles = [];
let running = false;
let paused = false;
let score = 0;
let best = Number(localStorage.getItem("skyfall-best") || 0);
let elapsed = 0;
let spawnTimer = 0;
let lastTime = 0;
let animationId;
let countdownTimer = null;
let clearing = false;
let clearElapsed = 0;
let clearStartX = 0;
let clearStartY = 0;
let audioContext = null;
let musicGain = null;
let musicTimer = null;
let musicStep = 0;
let nextNoteTime = 0;
let musicMuted = localStorage.getItem("skyfall-bgm-muted") === "true";
let wonState = false;

const BGM_NOTES = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 329.63];
const BGM_BASS = [130.81, 174.61, 196.0, 220.0];

bestElement.textContent = formatScore(best);
musicButton.setAttribute("aria-pressed", String(musicMuted));
musicButton.setAttribute("aria-label", musicMuted ? "Unmute music" : "Mute music");
musicIcon.textContent = musicMuted ? "×" : "♪";

function formatScore(value) {
  return Math.floor(value).toString().padStart(5, "0");
}

function formatTime(seconds) {
  const totalSeconds = Math.ceil(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
}

function initMusic() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    audioContext = new AudioContextClass();
    musicGain = audioContext.createGain();
    musicGain.gain.value = musicMuted ? 0 : 0.165;
    musicGain.connect(audioContext.destination);
  }
  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
}

function scheduleTone(frequency, start, duration, volume, type = "triangle") {
  if (!audioContext || !musicGain) return;

  const oscillator = audioContext.createOscillator();
  const envelope = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(envelope);
  envelope.connect(musicGain);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

function scheduleMusicStep(step, time) {
  if (step % 2 === 0) {
    const melodyIndex = (step / 2) % BGM_NOTES.length;
    scheduleTone(BGM_NOTES[melodyIndex] * 2, time, 0.19, 0.15, "triangle");
  }

  if (step % 4 === 0) {
    const bassIndex = Math.floor(step / 4) % BGM_BASS.length;
    scheduleTone(BGM_BASS[bassIndex], time, 0.38, 0.22, "sine");
  }

  if (step % 8 === 6) {
    scheduleTone(523.25, time, 0.12, 0.08, "sine");
  }
}

function musicTick() {
  if (!audioContext || musicMuted) return;

  while (nextNoteTime < audioContext.currentTime + 0.18) {
    scheduleMusicStep(musicStep, nextNoteTime);
    nextNoteTime += 0.25;
    musicStep = (musicStep + 1) % 16;
  }
}

function startMusic() {
  initMusic();
  if (!audioContext || musicMuted || musicTimer !== null) return;

  musicGain.gain.cancelScheduledValues(audioContext.currentTime);
  musicGain.gain.setTargetAtTime(0.165, audioContext.currentTime, 0.04);
  musicStep = 0;
  nextNoteTime = audioContext.currentTime + 0.06;
  musicTick();
  musicTimer = window.setInterval(musicTick, 25);
}

function stopMusic() {
  if (musicTimer !== null) {
    window.clearInterval(musicTimer);
    musicTimer = null;
  }
  if (musicGain && audioContext) {
    musicGain.gain.cancelScheduledValues(audioContext.currentTime);
    musicGain.gain.setTargetAtTime(0.0001, audioContext.currentTime, 0.025);
  }
}

function setMusicPaused(paused) {
  if (!audioContext || !musicGain || musicMuted) return;
  musicGain.gain.cancelScheduledValues(audioContext.currentTime);
  musicGain.gain.setTargetAtTime(
    paused ? 0.0001 : 0.165,
    audioContext.currentTime,
    paused ? 0.025 : 0.04
  );
}

function toggleMusic() {
  musicMuted = !musicMuted;
  localStorage.setItem("skyfall-bgm-muted", String(musicMuted));
  musicButton.setAttribute("aria-pressed", String(musicMuted));
  musicButton.setAttribute("aria-label", musicMuted ? "Unmute music" : "Mute music");
  musicIcon.textContent = musicMuted ? "×" : "♪";

  if (musicMuted) {
    stopMusic();
  } else if (running || countdownTimer !== null || wonState) {
    initMusic();
    if (musicGain && audioContext) {
      musicGain.gain.cancelScheduledValues(audioContext.currentTime);
      musicGain.gain.setTargetAtTime(paused ? 0.0001 : 0.165, audioContext.currentTime, 0.04);
    }
    startMusic();
  }
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = rect.width;
  height = rect.height;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (!player) {
    player = { x: width / 2, y: height - 70, w: 34, h: 34, angle: 0 };
  } else {
    player.x = Math.max(player.w / 2, Math.min(width - player.w / 2, player.x));
    player.y = Math.max(player.h / 2, Math.min(height - player.h / 2, player.y));
  }
  draw();
}

function resetGame() {
  obstacles = [];
  particles = [];
  clearing = false;
  elapsed = 0;
  spawnTimer = 0;
  score = 0;
  player = { x: width / 2, y: height - 70, w: 34, h: 34, angle: 0 };
  scoreElement.textContent = "00000";
  timeLeftElement.textContent = formatTime(GOAL_TIME);
}

function startGame() {
  if (countdownTimer !== null) return;

  initMusic();
  wonState = false;
  startMusic();
  resetGame();
  overlayEyebrow.textContent = "GET READY";
  overlayTitle.textContent = String(START_DELAY_SECONDS);
  overlayText.textContent = `Starting in ${START_DELAY_SECONDS} seconds.`;
  startButton.disabled = true;
  startButton.innerHTML = "GET READY <span>→</span>";
  overlay.classList.add("countdown-active");
  overlay.classList.remove("hidden");

  let secondsRemaining = START_DELAY_SECONDS;
  countdownTimer = window.setInterval(() => {
    secondsRemaining -= 1;

    if (secondsRemaining > 0) {
      overlayTitle.textContent = String(secondsRemaining);
      overlayText.textContent = `Starting in ${secondsRemaining} seconds.`;
      return;
    }

    window.clearInterval(countdownTimer);
    countdownTimer = null;
    startButton.disabled = false;
    overlay.classList.remove("countdown-active");
    beginGame();
  }, 1000);
}

function beginGame() {
  running = true;
  paused = false;
  startMusic();
  overlay.classList.add("hidden");
  pauseIcon.textContent = "Ⅱ";
  lastTime = performance.now();
  cancelAnimationFrame(animationId);
  animationId = requestAnimationFrame(gameLoop);
}

function togglePause() {
  if (!running || clearing) return;

  paused = !paused;
  pauseIcon.textContent = paused ? "▶" : "Ⅱ";
  setMusicPaused(paused);

  if (paused) {
    overlayEyebrow.textContent = "GAME PAUSED";
    overlayTitle.textContent = "WAIT";
    overlayText.textContent = "Take a breath. The sky can wait.";
    startButton.innerHTML = "RESUME <span>→</span>";
    overlay.classList.remove("hidden");
  } else {
    overlay.classList.add("hidden");
    lastTime = performance.now();
  }
}

function endGame(won = false) {
  running = false;
  paused = false;
  clearing = false;
  wonState = won;
  cancelAnimationFrame(animationId);
  if (!won) {
    stopMusic();
  }

  best = Math.max(best, Math.floor(score));
  localStorage.setItem("skyfall-best", String(best));
  bestElement.textContent = formatScore(best);

  overlayEyebrow.textContent = won ? "GOAL REACHED" : "RUN OVER";
  overlayTitle.textContent = won ? "CLEAR!" : "HIT";
  overlayText.textContent = won
    ? `You survived for ${GOAL_TIME} seconds and scored ${formatScore(score)} points.`
    : `You scored ${formatScore(score)} points.`;
  startButton.innerHTML = won ? "PLAY AGAIN <span>→</span>" : "TRY AGAIN <span>→</span>";
  overlay.classList.remove("hidden");
}

function spawnObstacle() {
  const size = 18 + Math.random() * 24;
  const horizontal = Math.random() < 0.4;
  const speed = OBSTACLE_SPEED;
  const obstacle = {
    x: horizontal
      ? (Math.random() < 0.5 ? -size / 2 : width + size / 2)
      : size / 2 + Math.random() * (width - size),
    y: horizontal
      ? Math.max(size, Math.min(height - size, player.y + (Math.random() - 0.5) * 90))
      : -size,
    w: size,
    h: size,
    vx: 0,
    vy: horizontal ? 0 : speed,
    spin: (Math.random() - 0.5) * 2,
    angle: Math.random() * Math.PI,
    type: Math.random() > 0.72 ? "spike" : "block"
  };

  if (horizontal) {
    obstacle.vx = obstacle.x < 0 ? speed : -speed;
  }
  obstacles.push(obstacle);
}

function update(dt) {
  if (clearing) {
    const rotationDt = Math.min(dt, Math.max(0, CLEAR_ANIMATION_DURATION - clearElapsed));
    clearElapsed += dt;
    const progress = Math.min(clearElapsed / CLEAR_ANIMATION_DURATION, 1);
    const easedProgress = 1 - (1 - progress) ** 3;
    player.x = clearStartX + (width / 2 - clearStartX) * easedProgress;
    player.y = clearStartY + (height / 2 - clearStartY) * easedProgress;
    player.angle += rotationDt * 4;

    if (clearElapsed >= CLEAR_ANIMATION_DURATION + CLEAR_TARGET_DURATION) {
      endGame(true);
    }
    return;
  }

  elapsed += dt;
  const timeLeft = formatTime(Math.max(0, GOAL_TIME - elapsed));
  if (timeLeftElement.textContent !== timeLeft) {
    timeLeftElement.textContent = timeLeft;
  }
  player.angle += dt * 4;
  score += dt * 10;
  scoreElement.textContent = formatScore(score);

  const direction = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const verticalDirection = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  const speed = (330 + elapsed * 2) * dt;
  player.x += direction * speed;
  player.y += verticalDirection * speed;
  player.x = Math.max(player.w / 2 + 8, Math.min(width - player.w / 2 - 8, player.x));
  player.y = Math.max(player.h / 2 + 8, Math.min(height - player.h / 2 - 8, player.y));

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnObstacle();
    const interval = Math.max(0.32, 0.82 - elapsed * 0.008);
    spawnTimer = interval * (0.65 + Math.random() * 0.75);
  }

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obstacle = obstacles[i];
    obstacle.x += obstacle.vx * dt;
    obstacle.y += obstacle.vy * dt;
    obstacle.angle += obstacle.spin * dt;

    if (
      Math.abs(obstacle.x - player.x) < (obstacle.w + player.w) * 0.42 &&
      Math.abs(obstacle.y - player.y) < (obstacle.h + player.h) * 0.42
    ) {
      for (let p = 0; p < 18; p++) {
        particles.push({
          x: player.x,
          y: player.y,
          vx: (Math.random() - 0.5) * 260,
          vy: (Math.random() - 0.5) * 260,
          life: 0.5 + Math.random() * 0.4
        });
      }
      endGame();
      return;
    }

    if (
      obstacle.x + obstacle.w / 2 < 0 ||
      obstacle.x - obstacle.w / 2 > width ||
      obstacle.y - obstacle.h / 2 > height
    ) {
      obstacles.splice(i, 1);
    }
  }

  if (elapsed >= GOAL_TIME) {
    clearing = true;
    clearElapsed = 0;
    clearStartX = player.x;
    clearStartY = player.y;
    return;
  }

  particles.forEach((particle) => {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.life -= dt;
  });
  particles = particles.filter((particle) => particle.life > 0);
}

function drawPlayer() {
  const embedded = clearing && clearElapsed >= CLEAR_ANIMATION_DURATION;
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);

  ctx.shadowColor = embedded ? "rgba(9, 11, 22, 0.8)" : "rgba(255, 223, 100, 0.32)";
  ctx.shadowBlur = embedded ? 4 : 18;
  ctx.shadowOffsetX = embedded ? 3 : 0;
  ctx.shadowOffsetY = embedded ? 4 : 0;
  ctx.fillStyle = "#ffdf64";
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(5, -5);
  ctx.lineTo(18, 0);
  ctx.lineTo(5, 5);
  ctx.lineTo(0, 18);
  ctx.lineTo(-5, 5);
  ctx.lineTo(-18, 0);
  ctx.lineTo(-5, -5);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "#090b16";
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTarget(x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.5, 1.5);
  ctx.strokeStyle = "#f4f2ea";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#ff5b73";
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f4f2ea";
  ctx.beginPath();
  ctx.arc(0, 0, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ff5b73";
  ctx.beginPath();
  ctx.arc(0, 0, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#090b16";
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawObstacle(obstacle) {
  ctx.save();
  ctx.translate(obstacle.x, obstacle.y);
  ctx.rotate(obstacle.angle);

  ctx.shadowColor = "rgba(255, 91, 115, 0.22)";
  ctx.shadowBlur = 12;
  ctx.fillStyle = obstacle.type === "spike" ? "#ff6e83" : "#d9dcf2";

  if (obstacle.type === "spike") {
    ctx.beginPath();
    ctx.moveTo(0, -obstacle.h / 2);
    ctx.lineTo(obstacle.w / 2, obstacle.h / 2);
    ctx.lineTo(-obstacle.w / 2, obstacle.h / 2);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(-obstacle.w / 2, -obstacle.h / 2, obstacle.w, obstacle.h);
  }

  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = "#aeb4d4";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(18, height - 28);
  ctx.lineTo(width - 18, height - 28);
  ctx.stroke();
  ctx.restore();

  obstacles.forEach(drawObstacle);
  if (clearing && clearElapsed >= CLEAR_ANIMATION_DURATION) {
    drawTarget(player.x, player.y);
  }
  if (player) drawPlayer();

  particles.forEach((particle) => {
    ctx.globalAlpha = Math.max(0, particle.life * 1.5);
    ctx.fillStyle = "#ffdf64";
    ctx.fillRect(particle.x - 2, particle.y - 2, 4, 4);
  });
  ctx.globalAlpha = 1;
}

function gameLoop(time) {
  if (!running) return;

  const dt = Math.min((time - lastTime) / 1000, 0.032);
  lastTime = time;

  if (!paused) {
    update(dt);
  }
  draw();
  animationId = requestAnimationFrame(gameLoop);
}

function setKey(code, active) {
  if (code === "ArrowLeft" || code === "KeyA") keys.left = active;
  if (code === "ArrowRight" || code === "KeyD") keys.right = active;
  if (code === "ArrowUp" || code === "KeyW") keys.up = active;
  if (code === "ArrowDown" || code === "KeyS") keys.down = active;
}

window.addEventListener("keydown", (event) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(event.code)) {
    event.preventDefault();
  }
  setKey(event.code, true);
  if (event.code === "KeyP" || event.code === "Escape" || event.code === "Space") togglePause();
});

window.addEventListener("keyup", (event) => setKey(event.code, false));
window.addEventListener("blur", () => {
  Object.keys(keys).forEach((direction) => {
    keys[direction] = false;
  });
  if (running && !paused) togglePause();
});

function bindHold(button, direction) {
  const activate = (event) => {
    event.preventDefault();
    keys[direction] = true;
    button.classList.add("pressed");
  };
  const deactivate = (event) => {
    event.preventDefault();
    keys[direction] = false;
    button.classList.remove("pressed");
  };

  button.addEventListener("pointerdown", activate);
  button.addEventListener("pointerup", deactivate);
  button.addEventListener("pointerleave", deactivate);
  button.addEventListener("pointercancel", deactivate);
}

bindHold(leftButton, "left");
bindHold(rightButton, "right");
bindHold(upButton, "up");
bindHold(downButton, "down");

startButton.addEventListener("click", () => {
  if (running && paused) togglePause();
  else startGame();
});

pauseButton.addEventListener("click", togglePause);
musicButton.addEventListener("click", toggleMusic);
window.addEventListener("resize", resize);

resize();
