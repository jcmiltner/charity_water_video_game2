/**
 * Water Run: Bucket Balance Game
 * ================================
 * A single-player browser game where the player balances a water
 * bucket while walking forward as far as possible.
 *
 * Controls: LEFT / RIGHT arrow keys, or A / D keys
 * Goal: Travel as far as possible without spilling all the water.
 */

// ─────────────────────────────────────────────────────────────
// DOM references
// ─────────────────────────────────────────────────────────────
const startScreen     = document.getElementById('start-screen');
const gameScreen      = document.getElementById('game-screen');
const gameoverScreen  = document.getElementById('gameover-screen');

const distanceDisplay = document.getElementById('distance-display');
const speedDisplay    = document.getElementById('speed-display');
const goalDisplay     = document.getElementById('goal-display');
const timeDisplay     = document.getElementById('time-display');
const difficultyDisplay = document.getElementById('difficulty-display');
const waterBar        = document.getElementById('water-bar');
const waterPercent    = document.getElementById('water-percent');

const bucketArm       = document.getElementById('bucket-arm');
const bucketWater     = document.getElementById('bucket-water');
const tiltNeedle      = document.getElementById('tilt-needle');
const dripWarning     = document.getElementById('drip-warning');
const roadBump        = document.getElementById('road-bump');
const obstacleLayer   = document.getElementById('obstacle-layer');

const startBtn        = document.getElementById('start-btn');
const resetBtn        = document.getElementById('reset-btn');
const playAgainBtn    = document.getElementById('play-again-btn');

const gameoverDistEl  = document.getElementById('gameover-distance');
const gameoverMsgEl   = document.getElementById('gameover-message');
const gameoverTitleEl = document.getElementById('gameover-title');

const difficultyButtons = document.querySelectorAll('.difficulty-btn');

const groundTrack     = document.getElementById('ground-track');

// ─────────────────────────────────────────────────────────────
// Game state variables
// ─────────────────────────────────────────────────────────────
let waterLevel;     // 0–100: how full the bucket is
let tilt;           // −45 to +45: bucket lean angle (degrees)
let distance;       // meters walked (score)
let speed;          // multiplier, starts at 1 and grows over time

let gameRunning;    // bool: is the game loop active?
let lastTimestamp;  // used to calculate delta time in the loop
let bumpTimer;      // countdown (seconds) until next terrain bump
let bumpWarnShown;      // whether the road-bump cue has been spawned this cycle
let activeBumpTimer;    // seconds remaining of active sustained bump force
let activeBumpDir;      // direction of active bump force (−1 or +1)
let activeBumpStrength; // magnitude of active bump force (degrees/second)
let difficulty;         // currently selected difficulty profile
let timeRemaining;      // seconds left to reach mode goal
let obstacles;          // active obstacle objects currently in the DOM
let obstacleSpawnTimer; // countdown to next obstacle spawn

// Track which keys are currently pressed
const keys = { left: false, right: false };

// ─────────────────────────────────────────────────────────────
// Constants — tweak these to adjust difficulty / feel
// ─────────────────────────────────────────────────────────────
const TILT_MAX           = 45;    // maximum tilt angle
const TILT_INPUT_RATE    = 55;    // degrees/second added when key held
const TILT_RETURN_RATE   = 28;    // degrees/second auto-centering
const SPEED_START        = 1.0;   // initial speed multiplier
const SPEED_INCREMENT    = 0.04;  // how much speed grows per second
const SPEED_MAX          = 4.0;   // cap on speed

// Water drain rates (% per second) — based on tilt severity
const DRAIN_NONE     = 0.5;   // slight idle drain while perfectly balanced
const DRAIN_SMALL    = 1.8;   // |tilt| < 15°
const DRAIN_MEDIUM   = 4.5;   // 15° ≤ |tilt| < 30°
const DRAIN_LARGE    = 10.0;  // 30° ≤ |tilt| < 40°
const DRAIN_EXTREME  = 22.0;  // |tilt| ≥ 40°

const OBSTACLE_BASE_INTERVAL = 2.2;  // seconds at low speed
const OBSTACLE_MIN_INTERVAL  = 0.8;  // fastest spawn cadence
const OBSTACLE_BASE_SPEED    = 220;  // px/s at speed 1.0
const OBSTACLE_SPEED_SCALE   = 75;   // added px/s per speed level
const OBSTACLE_HIT_PADDING   = 24;   // collision half-width in px
const OBSTACLE_WATER_PENALTY = 8;    // water lost on collision

const DIFFICULTY_SETTINGS = {
  easy: {
    label: 'Easy',
    goalDistance: 85,
    timeLimit: 90,
    speedIncrement: 0.03,
    speedMax: 3.2,
    drainMultiplier: 0.85,
    bumpMultiplier: 0.8
  },
  normal: {
    label: 'Normal',
    goalDistance: 120,
    timeLimit: 75,
    speedIncrement: 0.04,
    speedMax: 4.0,
    drainMultiplier: 1.0,
    bumpMultiplier: 1.0
  },
  hard: {
    label: 'Hard',
    goalDistance: 165,
    timeLimit: 60,
    speedIncrement: 0.052,
    speedMax: 4.7,
    drainMultiplier: 1.2,
    bumpMultiplier: 1.25
  }
};

// ─────────────────────────────────────────────────────────────
// Initialise / reset all game variables
// ─────────────────────────────────────────────────────────────
function resetGame() {
  if (!difficulty) {
    difficulty = DIFFICULTY_SETTINGS.normal;
  }

  waterLevel  = 100;
  tilt        = 0;
  distance    = 0;
  speed       = SPEED_START;
  timeRemaining = difficulty.timeLimit;
  gameRunning = false;
  lastTimestamp = null;
  bumpTimer         = 2.0;  // first bump after 2 s
  bumpWarnShown      = false;
  activeBumpTimer    = 0;
  activeBumpDir      = 0;
  activeBumpStrength = 0;
  obstacles = [];
  obstacleSpawnTimer = 1.1;
  clearObstacles();
}

function clearObstacles() {
  if (!obstacleLayer) return;
  obstacleLayer.innerHTML = '';
  obstacles = [];
}

function spawnObstacle() {
  if (!obstacleLayer) return;

  const obstacle = document.createElement('div');
  obstacle.className = 'obstacle';

  const startX = gameScreen.clientWidth + 60;
  obstacle.style.left = `${startX}px`;

  obstacleLayer.appendChild(obstacle);
  obstacles.push({
    el: obstacle,
    x: startX,
    width: 42
  });
}

function updateObstacles(dt) {
  if (!obstacles.length) return;

  const obstacleSpeed = OBSTACLE_BASE_SPEED + Math.max(0, speed - 1) * OBSTACLE_SPEED_SCALE;
  const playerX = gameScreen.clientWidth * 0.5;

  obstacles = obstacles.filter((obstacle) => {
    obstacle.x -= obstacleSpeed * dt;
    obstacle.el.style.left = `${obstacle.x}px`;

    // Remove obstacles after they pass off-screen.
    if (obstacle.x < -80) {
      obstacle.el.remove();
      return false;
    }

    const centerX = obstacle.x + obstacle.width / 2;
    if (Math.abs(centerX - playerX) <= OBSTACLE_HIT_PADDING) {
      // On collision, remove obstacle from DOM and apply a small gameplay penalty.
      obstacle.el.remove();
      waterLevel = Math.max(0, waterLevel - OBSTACLE_WATER_PENALTY);
      tilt += (Math.random() < 0.5 ? -1 : 1) * 7;
      return false;
    }

    return true;
  });
}

// ─────────────────────────────────────────────────────────────
// Screen helpers
// ─────────────────────────────────────────────────────────────
function showScreen(screenEl) {
  [startScreen, gameScreen, gameoverScreen].forEach(s => s.classList.remove('active'));
  screenEl.classList.add('active');
}

// ─────────────────────────────────────────────────────────────
// Start / restart the game
// ─────────────────────────────────────────────────────────────
function startGame() {
  resetGame();
  showScreen(gameScreen);
  updateHUD();          // set initial display values
  gameRunning = true;
  requestAnimationFrame(gameLoop);
}

// ─────────────────────────────────────────────────────────────
// End the game
// ─────────────────────────────────────────────────────────────
function endGame() {
  endGameWithResult('water');
}

function endGameWithResult(reason) {
  gameRunning = false;
  roadBump.classList.add('hidden');
  activeBumpTimer = 0;
  clearObstacles();

  // Round distance to one decimal
  const metres = Math.round(distance * 10) / 10;   // meters walked

  let title = '💧 Water Gone!';

  // Build game-over message depending on why the run ended
  let message;
  if (reason === 'win') {
    title = '🏆 Goal Reached!';
    message = `Great job! You reached the ${difficulty.label} goal of ${difficulty.goalDistance} meters with ${Math.round(waterLevel)}% water left.`;
  } else if (reason === 'time') {
    title = '⏱ Time Up!';
    message = `You ran out of time on ${difficulty.label}. Reach ${difficulty.goalDistance} meters faster on your next try!`;
  } else if (metres < 10) {
    message = "Don't give up! A good balance takes practice. Try again!";
  } else if (metres < 30) {
    message = "Nice try! You're getting the feel for it. Keep at it!";
  } else if (metres < 75) {
    message = 'Good effort! You carried water for a solid stretch - well done!';
  } else if (metres < 150) {
    message = "Impressive! You'd be a real help to a village in need. 💪";
  } else if (metres < 300) {
    message = 'Amazing! You carried water like a true champion. 🏆';
  } else {
    message = "Legendary! You're a water-carrying hero — communities everywhere thank you! 🌍💧";
  }

  gameoverTitleEl.textContent = title;
  gameoverDistEl.textContent = `You walked ${metres} meter${metres === 1 ? '' : 's'} before your water ran out.`;
  if (reason === 'win') {
    gameoverDistEl.textContent = `You walked ${metres} meter${metres === 1 ? '' : 's'} and completed the ${difficulty.label} challenge.`;
  } else if (reason === 'time') {
    gameoverDistEl.textContent = `You walked ${metres} meter${metres === 1 ? '' : 's'} before the timer ended.`;
  }
  gameoverMsgEl.textContent  = message;

  showScreen(gameoverScreen);
}

// ─────────────────────────────────────────────────────────────
// Update all on-screen HUD elements to match current state
// ─────────────────────────────────────────────────────────────
function updateHUD() {
  // Distance
  distanceDisplay.textContent = `${Math.floor(distance)} m`;

  // Speed
  speedDisplay.textContent = `${speed.toFixed(1)}x`;
  goalDisplay.textContent = `${difficulty.goalDistance} m`;
  timeDisplay.textContent = `${Math.max(0, Math.ceil(timeRemaining))}s`;
  difficultyDisplay.textContent = difficulty.label;

  // Water bar width + colour
  const pct = Math.max(0, Math.min(100, waterLevel));
  waterBar.style.width = `${pct}%`;
  waterPercent.textContent = `${Math.round(pct)}%`;

  // Change bar colour: blue → yellow → red as water drops
  if (pct > 50) {
    waterBar.style.background = 'linear-gradient(90deg, #00c6ff, #0072ff)';
  } else if (pct > 25) {
    waterBar.style.background = 'linear-gradient(90deg, #ffe066, #f0a500)';
  } else {
    waterBar.style.background = 'linear-gradient(90deg, #ff6b6b, #ff0000)';
  }

  // Bucket water fill height (matches waterLevel %)
  bucketWater.style.height = `${pct}%`;

  // Bucket / arm rotation based on tilt
  bucketArm.style.transform = `rotate(${tilt}deg)`;

  // Tilt needle position — map tilt from [−45, +45] to [0%, 100%] of track width
  // The needle is 10 px wide; track is 160 px wide; usable range = 150 px
  const needlePercent = ((tilt + TILT_MAX) / (TILT_MAX * 2)) * 100;
  tiltNeedle.style.left = `${needlePercent}%`;

  // "Spilling!" warning — show when tilt is large
  const absTilt = Math.abs(tilt);
  if (absTilt >= 30) {
    dripWarning.classList.remove('hidden');
  } else {
    dripWarning.classList.add('hidden');
  }
}

// ─────────────────────────────────────────────────────────────
// Calculate how fast water drains based on current tilt
// ─────────────────────────────────────────────────────────────
function getDrainRate() {
  const absTilt = Math.abs(tilt);
  const modeDrainMultiplier = difficulty ? difficulty.drainMultiplier : 1;
  if (absTilt >= 40) return DRAIN_EXTREME * modeDrainMultiplier;
  if (absTilt >= 30) return DRAIN_LARGE * modeDrainMultiplier;
  if (absTilt >= 15) return DRAIN_MEDIUM * modeDrainMultiplier;
  return (absTilt > 2 ? DRAIN_SMALL : DRAIN_NONE) * modeDrainMultiplier;
}

// ─────────────────────────────────────────────────────────────
// Main game loop — called every animation frame
// ─────────────────────────────────────────────────────────────
function gameLoop(timestamp) {
  if (!gameRunning) return;

  // Calculate seconds elapsed since last frame (capped to avoid large jumps)
  if (!lastTimestamp) lastTimestamp = timestamp;
  const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.1); // seconds
  lastTimestamp = timestamp;

  // ── 1. Handle player input: adjust tilt ──────────────────
  if (keys.left) {
    tilt -= TILT_INPUT_RATE * dt;
  }
  if (keys.right) {
    tilt += TILT_INPUT_RATE * dt;
  }

  // ── 1b. Terrain bumps — grow in force and frequency with speed
  bumpTimer -= dt;

  // Spawn approaching rock visual 1.5 s before impact (once per cycle)
  if (speed > 1.0 && bumpTimer <= 1.5 && !bumpWarnShown) {
    bumpWarnShown = true;
    roadBump.style.animationDuration = `${Math.max(0.1, bumpTimer).toFixed(2)}s`;
    roadBump.classList.remove('hidden');
  }

  if (bumpTimer <= 0) {
    // Stronger start: higher multiplier, sustained over ~0.55 s
    const bumpMultiplier = difficulty ? difficulty.bumpMultiplier : 1;
    const intensity = Math.max(0, (speed - 1.0) * 13 * bumpMultiplier);
    if (intensity > 0) {
      activeBumpDir      = Math.random() < 0.5 ? -1 : 1;
      activeBumpStrength = intensity * (0.6 + Math.random() * 0.4);
      activeBumpTimer    = 0.55;
    }
    roadBump.classList.add('hidden');
    bumpWarnShown = false;
    // Bumps arrive more frequently as speed climbs
    bumpTimer = Math.max(0.5, 2.5 - (speed - 1) * 0.45);
  }

  // Apply sustained bump force for its active duration
  if (activeBumpTimer > 0) {
    tilt += activeBumpDir * activeBumpStrength * dt;
    activeBumpTimer = Math.max(0, activeBumpTimer - dt);
  }

  // ── 2. Auto-centre tilt toward 0 when no key pressed ─────
  if (!keys.left && !keys.right) {
    if (tilt > 0) {
      tilt = Math.max(0, tilt - TILT_RETURN_RATE * dt);
    } else if (tilt < 0) {
      tilt = Math.min(0, tilt + TILT_RETURN_RATE * dt);
    }
  }

  // ── 3. Clamp tilt to allowed range ───────────────────────
  tilt = Math.max(-TILT_MAX, Math.min(TILT_MAX, tilt));

  // ── 3b. Spawn and advance obstacles ──────────────────────
  obstacleSpawnTimer -= dt;
  if (obstacleSpawnTimer <= 0) {
    spawnObstacle();
    const spawnInterval = Math.max(
      OBSTACLE_MIN_INTERVAL,
      OBSTACLE_BASE_INTERVAL - (speed - 1) * 0.35
    );
    obstacleSpawnTimer = spawnInterval * (0.82 + Math.random() * 0.36);
  }
  updateObstacles(dt);

  // ── 4. Drain water based on tilt ─────────────────────────
  const drainRate = getDrainRate();
  waterLevel -= drainRate * dt;
  waterLevel = Math.max(0, waterLevel);

  // ── 4b. Count down time remaining in this challenge ─────
  timeRemaining = Math.max(0, timeRemaining - dt);

  // ── 5. Increase distance and gradually speed up ───────────
  distance += speed * 3.5 * dt;           // ~3.5 m/s base walking pace
  const modeSpeedIncrement = difficulty ? difficulty.speedIncrement : SPEED_INCREMENT;
  const modeSpeedMax = difficulty ? difficulty.speedMax : SPEED_MAX;
  speed = Math.min(modeSpeedMax, speed + modeSpeedIncrement * dt);

  // ── 6. Adjust ground-scroll animation speed ──────────────
  // CSS animation duration controls scroll speed: shorter = faster
  const baseScrollDuration = 2.5;         // seconds at speed 1.0
  const scrollDuration = baseScrollDuration / speed;
  groundTrack.style.animationDuration = `${scrollDuration.toFixed(2)}s`;

  // ── 7. Update all visuals ─────────────────────────────────
  updateHUD();

  // ── 8. Check game-over condition ─────────────────────────
  if (distance >= difficulty.goalDistance) {
    endGameWithResult('win');
    return;
  }

  if (timeRemaining <= 0) {
    endGameWithResult('time');
    return;
  }

  if (waterLevel <= 0) {
    endGameWithResult('water');
    return;
  }

  // ── 9. Request next frame ─────────────────────────────────
  requestAnimationFrame(gameLoop);
}

// ─────────────────────────────────────────────────────────────
// Keyboard event listeners
// ─────────────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (!gameRunning) return;
  if (e.key === 'ArrowLeft'  || e.key === 'a' || e.key === 'A') keys.left  = true;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
  // Prevent arrow keys from scrolling the page during play
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.preventDefault();
});

document.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft'  || e.key === 'a' || e.key === 'A') keys.left  = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
});

// ─────────────────────────────────────────────────────────────
// Button listeners
// ─────────────────────────────────────────────────────────────

// Start screen → begin game
startBtn.addEventListener('click', startGame);

difficultyButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const selectedKey = btn.dataset.difficulty;
    difficulty = DIFFICULTY_SETTINGS[selectedKey] || DIFFICULTY_SETTINGS.normal;
    difficultyButtons.forEach((otherBtn) => {
      const isSelected = otherBtn === btn;
      otherBtn.classList.toggle('selected', isSelected);
      otherBtn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
  });
});

// Reset button (during gameplay) → restart immediately
resetBtn.addEventListener('click', () => {
  if (gameScreen.classList.contains('active')) {
    startGame();
  }
});

// Game over screen → play again
playAgainBtn.addEventListener('click', startGame);

// ─────────────────────────────────────────────────────────────
// Initialise on page load
// ─────────────────────────────────────────────────────────────
resetGame();
showScreen(startScreen);
