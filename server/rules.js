const CONFIG = Object.freeze({
  width: 1200, height: 760, tickMs: 50, snapshotMs: 100,
  roundSeconds: 360, graceSeconds: 10, countdownSeconds: 3,
  objectiveSeconds: 5, rescueSeconds: 4, extractionSeconds: 3,
  captureSeconds: 20, protectionSeconds: 2, tagSeconds: 0.5,
  tagRadius: 38, interactRadius: 48, rescueRadius: 58,
  runnerSpeed: 180, hunterSpeed: 170, burstSpeed: 260,
  burstDuration: 1.5, burstCooldown: 25, focusCooldown: 35, decoyCooldown: 30
});

const WALLS = [
  { x: 0, y: 0, w: 1200, h: 20 }, { x: 0, y: 740, w: 1200, h: 20 },
  { x: 0, y: 0, w: 20, h: 760 }, { x: 1180, y: 0, w: 20, h: 760 },
  { x: 230, y: 140, w: 190, h: 30 }, { x: 500, y: 80, w: 30, h: 160 },
  { x: 690, y: 170, w: 170, h: 30 }, { x: 960, y: 80, w: 30, h: 175 },
  { x: 170, y: 350, w: 30, h: 170 }, { x: 380, y: 315, w: 200, h: 30 },
  { x: 760, y: 300, w: 30, h: 180 }, { x: 920, y: 380, w: 190, h: 30 },
  { x: 270, y: 585, w: 210, h: 30 }, { x: 560, y: 530, w: 30, h: 145 },
  { x: 760, y: 620, w: 190, h: 30 }, { x: 1010, y: 540, w: 30, h: 115 }
];
const OBJECTIVES = [{ id: 'relay', x: 155, y: 225 }, { id: 'archive', x: 600, y: 390 }, { id: 'switchyard', x: 1030, y: 270 }];
const EXTRACTIONS = [{ id: 'north', x: 600, y: 60 }, { id: 'south', x: 600, y: 700 }];
const SPAWNS = [{ x: 112, y: 112 }, { x: 1080, y: 112 }, { x: 110, y: 660 }, { x: 1085, y: 660 }, { x: 600, y: 390 }];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function lineClear(a, b) {
  const steps = Math.ceil(distance(a, b) / 8);
  for (let i = 1; i < steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, y = a.y + (b.y - a.y) * i / steps;
    if (WALLS.some(w => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h)) return false;
  }
  return true;
}
function canSee(a, b, max = 290) { return distance(a, b) <= max && lineClear(a, b); }
function intersectsWall(x, y, radius = 13) {
  return WALLS.some(w => x + radius > w.x && x - radius < w.x + w.w && y + radius > w.y && y - radius < w.y + w.h);
}
function move(position, dx, dy, speed, seconds) {
  const mag = Math.hypot(dx, dy) || 1;
  const mx = dx / mag * speed * seconds, my = dy / mag * speed * seconds;
  let x = Math.max(35, Math.min(CONFIG.width - 35, position.x + mx));
  let y = Math.max(35, Math.min(CONFIG.height - 35, position.y + my));
  if (intersectsWall(x, position.y)) x = position.x;
  if (intersectsWall(x, y)) y = position.y;
  return { x, y };
}
function winner(match, now) {
  if (match.result) return match.result;
  const runners = Object.values(match.players).filter(p => p.role === 'runner' && p.presence !== 'left' && p.presence !== 'disconnected');
  if (runners.some(p => p.presence === 'escaped')) return { winner: 'runners', reason: 'A runner reached extraction.' };
  if (runners.length && runners.every(p => p.presence === 'captured')) return { winner: 'hunter', reason: 'Every runner was captured.' };
  if (now >= match.endsAt) return { winner: 'hunter', reason: 'The hunt clock ran out.' };
  return null;
}
module.exports = { CONFIG, WALLS, OBJECTIVES, EXTRACTIONS, SPAWNS, distance, lineClear, canSee, intersectsWall, move, winner };

