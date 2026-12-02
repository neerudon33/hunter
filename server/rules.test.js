const test = require('node:test');
const assert = require('node:assert/strict');
const { CONFIG, WALLS, distance, lineClear, canSee, intersectsWall, move, winner } = require('./rules');

test('movement clamps the player inside the arena', () => {
  assert.deepEqual(move({ x: 40, y: 40 }, -1, -1, 10000, 1), { x: 35, y: 35 });
});

test('movement cannot cross a solid obstacle', () => {
  const wall = WALLS.find(w => w.x === 500 && w.y === 80);
  const from = { x: 480, y: 150 };
  const moved = move(from, 1, 0, 180, 0.05);
  assert.equal(intersectsWall(moved.x, moved.y), false);
  assert.ok(moved.x <= wall.x - 13);
});

test('line of sight is blocked by solid walls and bounded by view distance', () => {
  assert.equal(lineClear({ x: 450, y: 150 }, { x: 570, y: 150 }), false);
  assert.equal(canSee({ x: 100, y: 100 }, { x: 1000, y: 100 }), false);
  assert.ok(distance({ x: 0, y: 0 }, { x: 3, y: 4 }) === 5);
});

test('the match ends once a runner escapes, all runners are captured, or time expires', () => {
  const m = { players: { a: { role: 'runner', presence: 'escaped' }, b: { role: 'runner', presence: 'active' } }, endsAt: 5000, result: null };
  assert.equal(winner(m, 1000).winner, 'runners');
  m.players.a.presence = 'captured'; m.players.b.presence = 'captured';
  assert.equal(winner(m, 1000).winner, 'hunter');
  m.players.b.presence = 'active';
  assert.equal(winner(m, 5000).winner, 'hunter');
});

test('a committed result stays immutable', () => {
  const result = { winner: 'runners', reason: 'A runner reached extraction.' };
  assert.equal(winner({ players: {}, endsAt: 1, result }, 99), result);
  assert.equal(CONFIG.runnerSpeed, 180);
});

