const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const canvasWrap = document.getElementById("canvasWrap");

const creditsDisplay = document.getElementById("creditsDisplay");
const deliveredDisplay = document.getElementById("deliveredDisplay");
const goalDisplay = document.getElementById("goalDisplay");
const goalProgressBar = document.getElementById("goalProgressBar");
const pauseBtn = document.getElementById("pauseBtn");
const resetBtn = document.getElementById("resetBtn");
const rotateBtn = document.getElementById("rotateBtn");
const dirBtnLabel = document.getElementById("dirBtnLabel");
const demolishModeBtn = document.getElementById("demolishModeBtn");
const toolButtons = Array.from(document.querySelectorAll(".tool-btn"));

const GRID_SIZE = 12;
let canvasSize = 768;
let TILE_SIZE = canvasSize / GRID_SIZE;
const TICK_MS = 350;

const INITIAL_CREDITS = 80;
let credits = INITIAL_CREDITS;
let deliveredCount = 0;
let isPaused = false;
let demolishMode = false;

let lastTickTime = performance.now();
let tickProgress = 0;
let beltScroll = 0;
let hubPulse = 0;

let isLeftDragging = false;
let isRightDragging = false;
let activeTouchId = null;

const MILESTONES = [
  {
    label: "Traguardo 1 · $150",
    progress: () => Math.min(1, Math.max(0, (credits - INITIAL_CREDITS) / (150 - INITIAL_CREDITS))),
    done: () => credits >= 150
  },
  {
    label: "Traguardo 2 · 15 pezzi",
    progress: () => Math.min(1, Math.max(0, deliveredCount / 15)),
    done: () => deliveredCount >= 15
  },
  {
    label: "Traguardo 3 · $400",
    progress: () => Math.min(1, Math.max(0, credits / 400)),
    done: () => credits >= 400
  },
  {
    label: "Traguardo 4 · 50 pezzi",
    progress: () => Math.min(1, Math.max(0, deliveredCount / 50)),
    done: () => deliveredCount >= 50
  },
  {
    label: "Fabbrica al top!",
    progress: () => 1,
    done: () => false
  }
];
let currentMilestoneIndex = 0;

const MACHINES = {
  extractor: { key: "1", name: "Estrattore", badge: "EXT", cost: 15, color: "#d97706", accent: "#fde68a", workTicks: 2 },
  conveyor:  { key: "2", name: "Nastro", badge: "BELT", cost: 2, color: "#334155", accent: "#94a3b8", workTicks: 1 },
  furnace:   { key: "3", name: "Fornace", badge: "FRN", cost: 25, color: "#dc2626", accent: "#fdba74", workTicks: 2 },
  assembler: { key: "4", name: "Assemblatore", badge: "ASM", cost: 45, color: "#7e22ce", accent: "#e9d5ff", workTicks: 2 }
};

const ITEMS = {
  ore:   { name: "Minerale", value: 2, color: "#f59e0b", highlight: "#fef08a" },
  ingot: { name: "Lingotto", value: 8, color: "#38bdf8", highlight: "#e0f2fe" },
  gear:  { name: "Ingranaggio", value: 22, color: "#10b981", highlight: "#a7f3d0" }
};

// 0: Destra, 1: Giù, 2: Sinistra, 3: Su
const DIRECTIONS = [
  { name: "Destra (→)", symbol: "→", dx: 1, dy: 0, angle: 0 },
  { name: "Giù (↓)", symbol: "↓", dx: 0, dy: 1, angle: Math.PI / 2 },
  { name: "Sinistra (←)", symbol: "←", dx: -1, dy: 0, angle: Math.PI },
  { name: "Su (↑)", symbol: "↑", dx: 0, dy: -1, angle: -Math.PI / 2 }
];

let selectedTool = "extractor";
let currentDirIndex = 0;
let hoverTile = null;
let movingItems = [];
let floatingPopups = [];

const initialOreTiles = [
  { col: 1, row: 1 }, { col: 2, row: 1 },
  { col: 10, row: 2 }, { col: 1, row: 10 }, { col: 9, row: 9 }
];

const hubTiles = [
  { col: 5, row: 5 }, { col: 6, row: 5 },
  { col: 5, row: 6 }, { col: 6, row: 6 }
];

function createEmptyGrid() {
  const g = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => ({
      terrain: "empty",
      machine: null,
      item: null
    }))
  );
  for (const t of initialOreTiles) g[t.row][t.col].terrain = "ore";
  for (const t of hubTiles) g[t.row][t.col].terrain = "hub";
  return g;
}

let grid = createEmptyGrid();

function resizeCanvasToFit() {
  const isLandscapeCompact = window.matchMedia("(max-height: 640px) and (orientation: landscape)").matches;
  const isPortraitPhone = window.matchMedia("(max-width: 600px)").matches;
  const wrapWidth = canvasWrap ? canvasWrap.clientWidth : window.innerWidth - 16;
  const maxW = Math.min(768, wrapWidth);

  let reservedVertical = 240;
  if (isLandscapeCompact) {
    reservedVertical = 12;
  } else if (isPortraitPhone) {
    reservedVertical = 285;
  }

  const maxH = window.innerHeight - reservedVertical;
  const targetSize = Math.max(228, Math.floor(Math.min(maxW, maxH)));
  const alignedSize = Math.max(228, Math.floor(targetSize / GRID_SIZE) * GRID_SIZE);
  canvasSize = alignedSize;
  TILE_SIZE = canvasSize / GRID_SIZE;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = canvasSize + "px";
  canvas.style.height = canvasSize + "px";
  canvas.width = Math.round(canvasSize * dpr);
  canvas.height = Math.round(canvasSize * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function inBounds(col, row) {
  return col >= 0 && col < GRID_SIZE && row >= 0 && row < GRID_SIZE;
}

function oppositeDir(dirIndex) {
  return (dirIndex + 2) % 4;
}

function isTurn(d1, d2) {
  const diff = Math.abs(d1 - d2);
  return diff === 1 || diff === 3;
}

function getIncomingSides(col, row) {
  const sides = [];
  for (let d = 0; d < DIRECTIONS.length; d++) {
    const dir = DIRECTIONS[d];
    const prevCol = col - dir.dx;
    const prevRow = row - dir.dy;
    if (!inBounds(prevCol, prevRow)) continue;
    const prevCell = grid[prevRow][prevCol];
    if (prevCell.machine && prevCell.machine.dir === d) {
      sides.push(oppositeDir(d));
    }
  }
  return sides;
}

function hasOutgoingConnection(col, row, dirIndex) {
  const dir = DIRECTIONS[dirIndex];
  const nextCol = col + dir.dx;
  const nextRow = row + dir.dy;
  if (!inBounds(nextCol, nextRow)) return false;
  const nextCell = grid[nextRow][nextCol];
  return nextCell.terrain === "hub" || Boolean(nextCell.machine);
}

function checkMilestones() {
  while (
    currentMilestoneIndex < MILESTONES.length - 1 &&
    MILESTONES[currentMilestoneIndex].done()
  ) {
    currentMilestoneIndex += 1;
  }
}

function updateHUD() {
  checkMilestones();
  const milestone = MILESTONES[currentMilestoneIndex];

  if (creditsDisplay) creditsDisplay.textContent = "$" + credits;
  if (deliveredDisplay) deliveredDisplay.textContent = String(deliveredCount);
  if (goalDisplay) goalDisplay.textContent = milestone.label;
  if (goalProgressBar) {
    goalProgressBar.style.width = Math.round(milestone.progress() * 100) + "%";
  }
  if (pauseBtn) pauseBtn.textContent = isPaused ? "Riprendi" : "Pausa";
  if (dirBtnLabel) dirBtnLabel.textContent = DIRECTIONS[currentDirIndex].symbol;

  for (const btn of toolButtons) {
    const cost = MACHINES[btn.dataset.tool].cost;
    const isSelected = !demolishMode && btn.dataset.tool === selectedTool;
    btn.classList.toggle("active", isSelected);
    btn.classList.toggle("insufficient", credits < cost && !isSelected);
  }

  if (demolishModeBtn) {
    demolishModeBtn.innerHTML = demolishMode
      ? `Demolisci: <strong>ON</strong> <span class="key-hint">[X]</span>`
      : `Demolisci: <strong>OFF</strong> <span class="key-hint">[X]</span>`;
    demolishModeBtn.classList.toggle("demolish-active", demolishMode);
  }
}

function canAcceptItem(target, itemType) {
  if (target.terrain === "hub") return true;
  if (target.item !== null) return false;
  if (!target.machine) return false;

  if (target.machine.type === "extractor") return false;
  if (target.machine.type === "furnace") return itemType === "ore";
  if (target.machine.type === "assembler") return itemType === "ingot";
  if (target.machine.type === "conveyor") return true;
  return false;
}

function spawnMovingItem(itemType, fromCol, fromRow, toCol, toRow, dirIndex, toHub) {
  const targetCell = grid[toRow][toCol];
  let entrySide = oppositeDir(dirIndex);
  let exitSide = dirIndex;
  let turn = false;

  if (targetCell.machine && targetCell.machine.type === "conveyor") {
    entrySide = oppositeDir(dirIndex);
    exitSide = targetCell.machine.dir;
    turn = isTurn(entrySide, exitSide);
  }

  movingItems.push({
    type: itemType,
    fromCol,
    fromRow,
    toCol,
    toRow,
    entrySide,
    exitSide,
    isTurn: turn,
    toHub,
    progress: 0
  });
}

function pushItemOut(fromCol, fromRow, dirIndex, itemType) {
  const dir = DIRECTIONS[dirIndex];
  const nextCol = fromCol + dir.dx;
  const nextRow = fromRow + dir.dy;
  if (!inBounds(nextCol, nextRow)) return false;

  const target = grid[nextRow][nextCol];
  if (!canAcceptItem(target, itemType)) return false;

  if (target.terrain === "hub") {
    const val = ITEMS[itemType].value;
    credits += val;
    deliveredCount += 1;
    hubPulse = 1;
    floatingPopups.push({
      text: "+$" + val,
      x: nextCol * TILE_SIZE + TILE_SIZE / 2,
      y: nextRow * TILE_SIZE + TILE_SIZE / 2,
      age: 0,
      maxAge: 650
    });
    updateHUD();
    spawnMovingItem(itemType, fromCol, fromRow, nextCol, nextRow, dirIndex, true);
    return true;
  }

  target.item = itemType;
  spawnMovingItem(itemType, fromCol, fromRow, nextCol, nextRow, dirIndex, false);
  return true;
}

function stepSimulation() {
  if (isPaused) return;

  movingItems = [];

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const cell = grid[row][col];
      const m = cell.machine;
      if (!m) continue;

      if (m.type === "furnace") {
        if (m.outputItem) {
          if (pushItemOut(col, row, m.dir, m.outputItem)) {
            m.outputItem = null;
          }
        } else if (cell.item === "ore") {
          m.timer += 1;
          if (m.timer >= MACHINES.furnace.workTicks) {
            cell.item = null;
            m.outputItem = "ingot";
            m.timer = 0;
          }
        } else {
          m.timer = 0;
        }
      } else if (m.type === "assembler") {
        if (m.outputItem) {
          if (pushItemOut(col, row, m.dir, m.outputItem)) {
            m.outputItem = null;
          }
        } else if (cell.item === "ingot") {
          m.timer += 1;
          if (m.timer >= MACHINES.assembler.workTicks) {
            cell.item = null;
            m.outputItem = "gear";
            m.timer = 0;
          }
        } else {
          m.timer = 0;
        }
      }
    }
  }

  const movedThisTick = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => false)
  );

  for (let row = GRID_SIZE - 1; row >= 0; row--) {
    for (let col = GRID_SIZE - 1; col >= 0; col--) {
      if (movedThisTick[row][col]) continue;
      const cell = grid[row][col];
      if (!cell.item || !cell.machine || cell.machine.type !== "conveyor") continue;

      const dir = DIRECTIONS[cell.machine.dir];
      const nextCol = col + dir.dx;
      const nextRow = row + dir.dy;

      if (pushItemOut(col, row, cell.machine.dir, cell.item)) {
        cell.item = null;
        if (inBounds(nextCol, nextRow)) {
          movedThisTick[nextRow][nextCol] = true;
        }
      }
    }
  }

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const cell = grid[row][col];
      const m = cell.machine;
      if (!m || m.type !== "extractor") continue;

      if (cell.item) {
        if (pushItemOut(col, row, m.dir, cell.item)) {
          cell.item = null;
        }
      }

      m.timer += 1;
      if (m.timer >= MACHINES.extractor.workTicks) {
        m.timer = 0;
        if (!pushItemOut(col, row, m.dir, "ore") && cell.item === null) {
          cell.item = "ore";
        }
      }
    }
  }
}

function drawOreDeposit(x, y) {
  const s = TILE_SIZE / 64;
  ctx.save();

  ctx.fillStyle = "#1c2331";
  ctx.beginPath();
  ctx.roundRect(x + 3 * s, y + 3 * s, TILE_SIZE - 6 * s, TILE_SIZE - 6 * s, 10 * s);
  ctx.fill();

  ctx.strokeStyle = "rgba(245, 158, 11, 0.42)";
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.stroke();

  ctx.fillStyle = "#121722";
  ctx.beginPath();
  ctx.roundRect(x + 7 * s, y + 9 * s, TILE_SIZE - 14 * s, TILE_SIZE - 14 * s, 8 * s);
  ctx.fill();

  ctx.strokeStyle = "rgba(245, 158, 11, 0.28)";
  ctx.lineWidth = Math.max(1.4, 2.6 * s);
  ctx.beginPath();
  ctx.moveTo(x + 11 * s, y + 46 * s);
  ctx.lineTo(x + 49 * s, y + 15 * s);
  ctx.stroke();

  const nuggets = [
    { ox: 20, oy: 22, r: 8, rot: -0.3 },
    { ox: 42, oy: 25, r: 6.5, rot: 0.4 },
    { ox: 31, oy: 43, r: 8.5, rot: 0.15 }
  ];
  for (const n of nuggets) {
    const r = n.r * s;
    ctx.save();
    ctx.translate(x + n.ox * s, y + n.oy * s);
    ctx.rotate(n.rot);

    ctx.fillStyle = "#b45309";
    ctx.strokeStyle = "#090d16";
    ctx.lineWidth = Math.max(1, 1.6 * s);
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.4);
    ctx.lineTo(-r * 0.2, -r);
    ctx.lineTo(r * 0.9, -r * 0.5);
    ctx.lineTo(r * 0.7, r * 0.8);
    ctx.lineTo(-r * 0.6, r * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, -r * 0.3);
    ctx.lineTo(-r * 0.1, -r * 0.75);
    ctx.lineTo(r * 0.5, -r * 0.2);
    ctx.lineTo(0, r * 0.15);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.35, Math.max(1.2, 2 * s), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  if (TILE_SIZE >= 44) {
    ctx.font = `700 ${Math.max(8, Math.round(8.5 * s))}px system-ui, sans-serif`;
    ctx.fillStyle = "rgba(253, 230, 138, 0.72)";
    ctx.textAlign = "left";
    ctx.fillText("CAVA", x + 7 * s, y + 13 * s);
  }

  ctx.restore();
}

function drawHubTile(x, y, col, row) {
  const s = TILE_SIZE / 64;
  ctx.save();

  ctx.fillStyle = "#13214a";
  ctx.fillRect(x + 2 * s, y + 2 * s, TILE_SIZE - 4 * s, TILE_SIZE - 4 * s);

  const glowAlpha = 0.22 + hubPulse * 0.48;
  ctx.fillStyle = "#1d4ed8";
  ctx.fillRect(x + 6 * s, y + 6 * s, TILE_SIZE - 12 * s, TILE_SIZE - 12 * s);

  ctx.fillStyle = `rgba(56, 189, 248, ${glowAlpha.toFixed(2)})`;
  ctx.fillRect(x + 9 * s, y + 9 * s, TILE_SIZE - 18 * s, TILE_SIZE - 18 * s);

  ctx.strokeStyle = "rgba(125, 211, 252, 0.75)";
  ctx.lineWidth = Math.max(1, 1.4 * s);
  ctx.strokeRect(x + 6 * s, y + 6 * s, TILE_SIZE - 12 * s, TILE_SIZE - 12 * s);

  const cx = x + TILE_SIZE / 2;
  const cy = y + TILE_SIZE / 2 + 2 * s;

  ctx.strokeStyle = "#f0f9ff";
  ctx.lineWidth = Math.max(1.5, 2.2 * s);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(cx, cy - 11 * s);
  ctx.lineTo(cx, cy + 3 * s);
  ctx.moveTo(cx - 6 * s, cy - 2 * s);
  ctx.lineTo(cx, cy + 4 * s);
  ctx.lineTo(cx + 6 * s, cy - 2 * s);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - 10 * s, cy + 6 * s);
  ctx.lineTo(cx - 10 * s, cy + 11 * s);
  ctx.lineTo(cx + 10 * s, cy + 11 * s);
  ctx.lineTo(cx + 10 * s, cy + 6 * s);
  ctx.stroke();

  if (row === 5 && col === 5 && TILE_SIZE >= 44) {
    ctx.font = `700 ${Math.max(8, Math.round(8.5 * s))}px system-ui, sans-serif`;
    ctx.fillStyle = "#e0f2fe";
    ctx.textAlign = "left";
    ctx.fillText("HUB", x + 9 * s, y + 16 * s);
  }

  ctx.strokeStyle = "#bae6fd";
  ctx.lineWidth = Math.max(1.4, 2.2 * s);
  const isTop = row === 5;
  const isBottom = row === 6;
  const isLeft = col === 5;
  const isRight = col === 6;

  ctx.beginPath();
  if (isTop) {
    ctx.moveTo(x + 2 * s, y + 2 * s);
    ctx.lineTo(x + TILE_SIZE - 2 * s, y + 2 * s);
  }
  if (isBottom) {
    ctx.moveTo(x + 2 * s, y + TILE_SIZE - 2 * s);
    ctx.lineTo(x + TILE_SIZE - 2 * s, y + TILE_SIZE - 2 * s);
  }
  if (isLeft) {
    ctx.moveTo(x + 2 * s, y + 2 * s);
    ctx.lineTo(x + 2 * s, y + TILE_SIZE - 2 * s);
  }
  if (isRight) {
    ctx.moveTo(x + TILE_SIZE - 2 * s, y + 2 * s);
    ctx.lineTo(x + TILE_SIZE - 2 * s, y + TILE_SIZE - 2 * s);
  }
  ctx.stroke();

  ctx.restore();
}

function edgePoint(cx, cy, sideDir) {
  const dir = DIRECTIONS[sideDir];
  const half = TILE_SIZE / 2;
  return {
    x: cx + dir.dx * half,
    y: cy + dir.dy * half
  };
}

function getArcGeometry(cx, cy, sideA, sideB) {
  const half = TILE_SIZE / 2;
  const dA = DIRECTIONS[sideA];
  const dB = DIRECTIONS[sideB];

  const pivotX = cx + (dA.dx + dB.dx) * half;
  const pivotY = cy + (dA.dy + dB.dy) * half;

  const pA = edgePoint(cx, cy, sideA);
  const pB = edgePoint(cx, cy, sideB);

  const startAngle = Math.atan2(pA.y - pivotY, pA.x - pivotX);
  const endAngle = Math.atan2(pB.y - pivotY, pB.x - pivotX);

  let delta = endAngle - startAngle;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;

  return {
    pivotX,
    pivotY,
    radius: half,
    startAngle,
    endAngle: startAngle + delta,
    anticlockwise: delta < 0
  };
}

function drawCurveBelt(cx, cy, fromSide, toSide) {
  const s = TILE_SIZE / 64;
  const arc = getArcGeometry(cx, cy, fromSide, toSide);

  ctx.save();
  ctx.lineCap = "butt";

  ctx.strokeStyle = "#1a2230";
  ctx.lineWidth = 30 * s;
  ctx.beginPath();
  ctx.arc(arc.pivotX, arc.pivotY, arc.radius, arc.startAngle, arc.endAngle, arc.anticlockwise);
  ctx.stroke();

  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 24 * s;
  ctx.beginPath();
  ctx.arc(arc.pivotX, arc.pivotY, arc.radius, arc.startAngle, arc.endAngle, arc.anticlockwise);
  ctx.stroke();

  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 4 * s;
  ctx.setLineDash([8 * s, 8 * s]);
  ctx.lineDashOffset = -beltScroll * 0.4 * s;
  ctx.beginPath();
  ctx.arc(arc.pivotX, arc.pivotY, arc.radius, arc.startAngle, arc.endAngle, arc.anticlockwise);
  ctx.stroke();

  ctx.restore();
}

function drawStraightArm(cx, cy, edgeDir) {
  const s = TILE_SIZE / 64;
  const dir = DIRECTIONS[edgeDir];
  const half = TILE_SIZE / 2;
  const beltW = 28 * s;
  const railW = 4 * s;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dir.angle);

  ctx.fillStyle = "#263244";
  ctx.fillRect(0, -beltW / 2, half, beltW);

  ctx.fillStyle = "#64748b";
  ctx.fillRect(0, -beltW / 2, half, railW);
  ctx.fillRect(0, beltW / 2 - railW, half, railW);

  const step = 12 * s;
  const shift = (beltScroll * s) % step;
  ctx.fillStyle = "#94a3b8";
  for (let bx = 2 * s + shift; bx < half - 4 * s; bx += step) {
    ctx.fillRect(bx, -2.5 * s, 6 * s, 5 * s);
  }

  ctx.restore();
}

function drawConveyor(x, y, col, row, dirIndex) {
  const s = TILE_SIZE / 64;
  const cx = x + TILE_SIZE / 2;
  const cy = y + TILE_SIZE / 2;
  const incomingSides = getIncomingSides(col, row);

  if (incomingSides.length === 1 && isTurn(incomingSides[0], dirIndex)) {
    drawCurveBelt(cx, cy, incomingSides[0], dirIndex);
  } else {
    const sidesToDraw = new Set([dirIndex, ...incomingSides]);
    if (incomingSides.length === 0) {
      sidesToDraw.add(oppositeDir(dirIndex));
    }

    for (const side of sidesToDraw) {
      drawStraightArm(cx, cy, side);
    }

    ctx.save();
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.roundRect(cx - 14 * s, cy - 14 * s, 28 * s, 28 * s, 4 * s);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(DIRECTIONS[dirIndex].angle);
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.moveTo(8 * s, 0);
  ctx.lineTo(-4 * s, -5.5 * s);
  ctx.lineTo(-1.5 * s, 0);
  ctx.lineTo(-4 * s, 5.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawConnectorLink(cx, cy, sideDir, color) {
  const s = TILE_SIZE / 64;
  const dir = DIRECTIONS[sideDir];
  const half = TILE_SIZE / 2;
  const beltW = 24 * s;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dir.angle);

  ctx.fillStyle = color;
  ctx.fillRect(10 * s, -beltW / 2, half - 10 * s, beltW);

  ctx.fillStyle = "#64748b";
  ctx.fillRect(10 * s, -beltW / 2, half - 10 * s, 3 * s);
  ctx.fillRect(10 * s, beltW / 2 - 3 * s, half - 10 * s, 3 * s);
  ctx.restore();
}

function drawMachineProgressBar(x, y, machine) {
  if (machine.type !== "furnace" && machine.type !== "assembler") return;
  const s = TILE_SIZE / 64;
  const maxTicks = MACHINES[machine.type].workTicks;
  const ratio = machine.outputItem
    ? 1
    : Math.min(1, Math.max(0, (machine.timer + (isPaused ? 0 : tickProgress)) / maxTicks));

  if (ratio <= 0) return;

  const barX = x + 11 * s;
  const barY = y + TILE_SIZE - 13 * s;
  const barW = TILE_SIZE - 22 * s;
  const barH = 5 * s;

  ctx.save();
  ctx.fillStyle = "rgba(9, 13, 22, 0.9)";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 2.5 * s);
  ctx.fill();

  ctx.fillStyle = machine.outputItem ? "#34d399" : "#fbbf24";
  ctx.beginPath();
  ctx.roundRect(barX + 1 * s, barY + 1 * s, Math.max(0, (barW - 2 * s) * ratio), Math.max(0, barH - 2 * s), 2 * s);
  ctx.fill();
  ctx.restore();
}

function drawMachine(x, y, col, row, machine) {
  if (machine.type === "conveyor") {
    drawConveyor(x, y, col, row, machine.dir);
    return;
  }

  const s = TILE_SIZE / 64;
  const info = MACHINES[machine.type];
  const cx = x + TILE_SIZE / 2;
  const cy = y + TILE_SIZE / 2;

  const incomingSides = getIncomingSides(col, row);
  for (const side of incomingSides) {
    drawConnectorLink(cx, cy, side, "#263244");
  }

  if (hasOutgoingConnection(col, row, machine.dir)) {
    drawConnectorLink(cx, cy, machine.dir, "#334155");
  }

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetY = 3 * s;

  ctx.fillStyle = info.color;
  ctx.beginPath();
  ctx.roundRect(x + 7 * s, y + 7 * s, TILE_SIZE - 14 * s, TILE_SIZE - 14 * s, 9 * s);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = Math.max(1, 1.4 * s);
  ctx.beginPath();
  ctx.roundRect(x + 7 * s, y + 7 * s, TILE_SIZE - 14 * s, TILE_SIZE - 14 * s, 9 * s);
  ctx.stroke();

  if (machine.type === "extractor") {
    ctx.strokeStyle = info.accent;
    ctx.lineWidth = Math.max(1.2, 2 * s);
    ctx.beginPath();
    ctx.arc(cx, cy, 9.5 * s, 0, Math.PI * 2);
    ctx.stroke();
  } else if (machine.type === "furnace") {
    ctx.fillStyle = "rgba(69, 10, 10, 0.85)";
    ctx.beginPath();
    ctx.roundRect(x + 16 * s, y + 17 * s, TILE_SIZE - 32 * s, TILE_SIZE - 34 * s, 5 * s);
    ctx.fill();
    ctx.fillStyle = "#fb923c";
    ctx.fillRect(x + 21 * s, y + 23 * s, TILE_SIZE - 42 * s, 4.5 * s);
  } else if (machine.type === "assembler") {
    ctx.strokeStyle = info.accent;
    ctx.lineWidth = Math.max(1.4, 2.2 * s);
    ctx.beginPath();
    ctx.roundRect(x + 15 * s, y + 15 * s, TILE_SIZE - 30 * s, TILE_SIZE - 30 * s, 5 * s);
    ctx.stroke();
  }

  if (TILE_SIZE >= 46) {
    ctx.font = `700 ${Math.max(7.5, Math.round(7.5 * s))}px system-ui, sans-serif`;
    ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
    ctx.textAlign = "center";
    ctx.fillText(info.badge, cx, y + 15 * s);
  }

  ctx.translate(cx, cy);
  ctx.rotate(DIRECTIONS[machine.dir].angle);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(16 * s, 0);
  ctx.lineTo(6.5 * s, -5.5 * s);
  ctx.lineTo(8.5 * s, 0);
  ctx.lineTo(6.5 * s, 5.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  drawMachineProgressBar(x, y, machine);
}

function drawItemAt(cx, cy, itemType, scale = 1) {
  const s = (TILE_SIZE / 64) * scale;
  const info = ITEMS[itemType];

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);

  if (itemType === "ore") {
    ctx.fillStyle = info.color;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (itemType === "ingot") {
    ctx.fillStyle = info.color;
    ctx.beginPath();
    ctx.roundRect(-9, -6, 18, 12, 3.5);
    ctx.fill();
  } else if (itemType === "gear") {
    ctx.fillStyle = info.color;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#090d16";
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = "#090d16";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = info.highlight;
  ctx.beginPath();
  ctx.arc(-2.5, -2.5, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function getAnimatedItemPosition(item) {
  const t = Math.min(1, Math.max(0, item.progress));
  const fromCx = item.fromCol * TILE_SIZE + TILE_SIZE / 2;
  const fromCy = item.fromRow * TILE_SIZE + TILE_SIZE / 2;
  const toCx = item.toCol * TILE_SIZE + TILE_SIZE / 2;
  const toCy = item.toRow * TILE_SIZE + TILE_SIZE / 2;

  if (item.isTurn) {
    const arc = getArcGeometry(toCx, toCy, item.entrySide, item.exitSide);
    const pStart = {
      x: arc.pivotX + Math.cos(arc.startAngle) * arc.radius,
      y: arc.pivotY + Math.sin(arc.startAngle) * arc.radius
    };

    if (t < 0.5) {
      const u = t * 2;
      return {
        x: fromCx + (pStart.x - fromCx) * u,
        y: fromCy + (pStart.y - fromCy) * u,
        scale: 1
      };
    }

    const u = (t - 0.5) * 2;
    const angle = arc.startAngle + (arc.endAngle - arc.startAngle) * u;
    const arcPt = {
      x: arc.pivotX + Math.cos(angle) * arc.radius,
      y: arc.pivotY + Math.sin(angle) * arc.radius
    };

    return {
      x: arcPt.x + (toCx - arcPt.x) * (u * 0.25),
      y: arcPt.y + (toCy - arcPt.y) * (u * 0.25),
      scale: 1
    };
  }

  const edgeX = (fromCx + toCx) / 2;
  const edgeY = (fromCy + toCy) / 2;

  if (t < 0.5) {
    const u = t * 2;
    return {
      x: fromCx + (edgeX - fromCx) * u,
      y: fromCy + (edgeY - fromCy) * u,
      scale: 1
    };
  }

  const u = (t - 0.5) * 2;
  const scale = item.toHub ? Math.max(0.2, 1 - u * 0.7) : 1;
  return {
    x: edgeX + (toCx - edgeX) * u,
    y: edgeY + (toCy - edgeY) * u,
    scale
  };
}

function drawPreviewArrow(x, y, dirIndex) {
  const s = TILE_SIZE / 64;
  const cx = x + TILE_SIZE / 2;
  const cy = y + TILE_SIZE / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(DIRECTIONS[dirIndex].angle);

  ctx.fillStyle = "rgba(56, 189, 248, 0.92)";
  ctx.beginPath();
  ctx.moveTo(18 * s, 0);
  ctx.lineTo(6 * s, -8 * s);
  ctx.lineTo(9 * s, 0);
  ctx.lineTo(6 * s, 8 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPopups() {
  const s = TILE_SIZE / 64;
  for (const p of floatingPopups) {
    const ratio = Math.min(1, p.age / p.maxAge);
    const alpha = 1 - ratio;
    const py = p.y - ratio * 24 * s;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${Math.max(11, Math.round(13.5 * s))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "#34d399";
    ctx.strokeStyle = "#090d16";
    ctx.lineWidth = Math.max(2, 3.2 * s);
    ctx.strokeText(p.text, p.x, py);
    ctx.fillText(p.text, p.x, py);
    ctx.restore();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvasSize, canvasSize);

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const x = col * TILE_SIZE;
      const y = row * TILE_SIZE;

      ctx.fillStyle = (row + col) % 2 === 0 ? "#161c28" : "#121722";
      ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);

      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, TILE_SIZE, TILE_SIZE);
    }
  }

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const x = col * TILE_SIZE;
      const y = row * TILE_SIZE;
      const cell = grid[row][col];

      if (cell.terrain === "ore") {
        drawOreDeposit(x, y);
      } else if (cell.terrain === "hub") {
        drawHubTile(x, y, col, row);
      }
    }
  }

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const cell = grid[row][col];
      if (cell.machine) {
        drawMachine(col * TILE_SIZE, row * TILE_SIZE, col, row, cell.machine);
      }
    }
  }

  const animatedTargets = new Set(movingItems.map((m) => `${m.toCol},${m.toRow}`));
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const cell = grid[row][col];
      const staticItem =
        (cell.machine && cell.machine.outputItem) ||
        (!animatedTargets.has(`${col},${row}`) ? cell.item : null);

      if (staticItem) {
        drawItemAt(
          col * TILE_SIZE + TILE_SIZE / 2,
          row * TILE_SIZE + TILE_SIZE / 2,
          staticItem,
          1
        );
      }
    }
  }

  for (const mItem of movingItems) {
    const pos = getAnimatedItemPosition(mItem);
    drawItemAt(pos.x, pos.y, mItem.type, pos.scale);
  }

  drawPopups();

  if (hoverTile) {
    const hx = hoverTile.col * TILE_SIZE;
    const hy = hoverTile.row * TILE_SIZE;
    const cell = grid[hoverTile.row][hoverTile.col];
    const machineInfo = MACHINES[selectedTool];

    let canBuildHere = cell.terrain !== "hub" && cell.machine === null && credits >= machineInfo.cost;
    if (selectedTool === "extractor" && cell.terrain !== "ore") canBuildHere = false;
    if (selectedTool !== "extractor" && selectedTool !== "conveyor" && cell.terrain === "ore") canBuildHere = false;

    const strokeColor = demolishMode
      ? "#f87171"
      : (canBuildHere ? "#38bdf8" : "rgba(248, 113, 113, 0.65)");

    ctx.save();
    ctx.fillStyle = demolishMode
      ? "rgba(248, 113, 113, 0.12)"
      : (canBuildHere ? "rgba(56, 189, 248, 0.10)" : "rgba(248, 113, 113, 0.08)");
    ctx.fillRect(hx + 1, hy + 1, TILE_SIZE - 2, TILE_SIZE - 2);

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(hx + 2, hy + 2, TILE_SIZE - 4, TILE_SIZE - 4);
    ctx.restore();

    if (!cell.machine && !demolishMode && canBuildHere) {
      drawPreviewArrow(hx, hy, currentDirIndex);
    }
  }
}

function tryPlaceAtTile(tile) {
  if (!tile) return;
  const cell = grid[tile.row][tile.col];
  const machineInfo = MACHINES[selectedTool];

  if (cell.terrain === "hub" || cell.machine !== null) return;
  if (selectedTool === "extractor" && cell.terrain !== "ore") return;
  if (selectedTool !== "extractor" && selectedTool !== "conveyor" && cell.terrain === "ore") return;
  if (credits < machineInfo.cost) return;

  credits -= machineInfo.cost;
  cell.machine = { type: selectedTool, dir: currentDirIndex, timer: 0, outputItem: null };
  updateHUD();
}

function tryDemolishAtTile(tile) {
  if (!tile) return;
  const cell = grid[tile.row][tile.col];
  if (cell.machine) {
    credits += MACHINES[cell.machine.type].cost;
    cell.machine = null;
    cell.item = null;
    updateHUD();
  }
}

function applyActionAtTile(tile, forceDemolish = false) {
  if (!tile) return;
  if (forceDemolish || demolishMode) {
    tryDemolishAtTile(tile);
  } else {
    tryPlaceAtTile(tile);
  }
}

function getTileFromClientXY(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const relX = ((clientX - rect.left) / rect.width) * canvasSize;
  const relY = ((clientY - rect.top) / rect.height) * canvasSize;
  const col = Math.floor(relX / TILE_SIZE);
  const row = Math.floor(relY / TILE_SIZE);
  return inBounds(col, row) ? { col, row } : null;
}

function renderLoop(now) {
  const dt = Math.min(100, now - lastTickTime);
  lastTickTime = now;

  if (!isPaused) {
    tickProgress += dt / TICK_MS;
    beltScroll += (dt / 1000) * 18;
    hubPulse = Math.max(0, hubPulse - dt / 300);

    for (const p of floatingPopups) {
      p.age += dt;
    }
    floatingPopups = floatingPopups.filter((p) => p.age < p.maxAge);

    while (tickProgress >= 1) {
      tickProgress -= 1;
      stepSimulation();
    }

    for (const mItem of movingItems) {
      mItem.progress = tickProgress;
    }
  }

  draw();
  requestAnimationFrame(renderLoop);
}

pauseBtn.addEventListener("click", () => {
  isPaused = !isPaused;
  lastTickTime = performance.now();
  updateHUD();
});

resetBtn.addEventListener("click", () => {
  grid = createEmptyGrid();
  movingItems = [];
  floatingPopups = [];
  credits = INITIAL_CREDITS;
  deliveredCount = 0;
  currentMilestoneIndex = 0;
  isPaused = false;
  demolishMode = false;
  tickProgress = 0;
  hubPulse = 0;
  lastTickTime = performance.now();
  updateHUD();
});

rotateBtn.addEventListener("click", () => {
  currentDirIndex = (currentDirIndex + 1) % DIRECTIONS.length;
  updateHUD();
});

demolishModeBtn.addEventListener("click", () => {
  demolishMode = !demolishMode;
  updateHUD();
});

for (const btn of toolButtons) {
  btn.addEventListener("click", () => {
    selectedTool = btn.dataset.tool;
    demolishMode = false;
    updateHUD();
  });
}

window.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  if (key === "1") { selectedTool = "extractor"; demolishMode = false; }
  if (key === "2") { selectedTool = "conveyor"; demolishMode = false; }
  if (key === "3") { selectedTool = "furnace"; demolishMode = false; }
  if (key === "4") { selectedTool = "assembler"; demolishMode = false; }
  if (key === "x") { demolishMode = !demolishMode; }
  if (key === "r") { currentDirIndex = (currentDirIndex + 1) % DIRECTIONS.length; }
  updateHUD();
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 0) isLeftDragging = false;
  if (e.button === 2) isRightDragging = false;
});

canvas.addEventListener("mousedown", (e) => {
  hoverTile = getTileFromClientXY(e.clientX, e.clientY);
  if (e.button === 0) {
    isLeftDragging = true;
    applyActionAtTile(hoverTile, false);
  } else if (e.button === 2) {
    isRightDragging = true;
    applyActionAtTile(hoverTile, true);
  }
});

canvas.addEventListener("mousemove", (e) => {
  const nextTile = getTileFromClientXY(e.clientX, e.clientY);
  const changed =
    (!hoverTile && nextTile) ||
    (hoverTile && !nextTile) ||
    (hoverTile && nextTile && (hoverTile.col !== nextTile.col || hoverTile.row !== nextTile.row));

  hoverTile = nextTile;
  if (changed && hoverTile) {
    if (isLeftDragging) applyActionAtTile(hoverTile, false);
    if (isRightDragging) applyActionAtTile(hoverTile, true);
  }
});

canvas.addEventListener("touchstart", (e) => {
  if (activeTouchId !== null) return;
  const touch = e.changedTouches[0];
  if (!touch) return;
  e.preventDefault();
  activeTouchId = touch.identifier;
  hoverTile = getTileFromClientXY(touch.clientX, touch.clientY);
  applyActionAtTile(hoverTile, false);
}, { passive: false });

canvas.addEventListener("touchmove", (e) => {
  const touch = Array.from(e.changedTouches).find((t) => t.identifier === activeTouchId);
  if (!touch) return;
  e.preventDefault();
  const nextTile = getTileFromClientXY(touch.clientX, touch.clientY);
  const changed =
    (!hoverTile && nextTile) ||
    (hoverTile && !nextTile) ||
    (hoverTile && nextTile && (hoverTile.col !== nextTile.col || hoverTile.row !== nextTile.row));

  hoverTile = nextTile;
  if (changed && hoverTile) {
    applyActionAtTile(hoverTile, false);
  }
}, { passive: false });

function endTouch(e) {
  const touch = Array.from(e.changedTouches).find((t) => t.identifier === activeTouchId);
  if (!touch) return;
  activeTouchId = null;
}

canvas.addEventListener("touchend", endTouch);
canvas.addEventListener("touchcancel", endTouch);

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});

window.addEventListener("resize", () => {
  resizeCanvasToFit();
  draw();
});

resizeCanvasToFit();
updateHUD();
requestAnimationFrame(renderLoop);