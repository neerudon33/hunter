const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { CONFIG, WALLS, OBJECTIVES, EXTRACTIONS, SPAWNS, distance, canSee, move, winner } = require('./rules');
const ROOT = path.join(__dirname, '..', 'public');
const rooms = new Map(), sessions = new Map(), names = new Set();
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const code = () => crypto.randomBytes(3).toString('hex').toUpperCase();
const id = () => crypto.randomUUID();
const send = (res, status, payload) => { const body = JSON.stringify(payload); res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' }); res.end(body); };
function read(req) { return new Promise((resolve, reject) => { let data = ''; req.on('data', c => { data += c; if (data.length > 8192) req.destroy(); }); req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } }); req.on('error', reject); }); }
function getSession(req) { const token = req.headers['x-session']; return sessions.get(token); }
function roomFor(session) { return session && rooms.get(session.roomCode); }
function emit(room, type, payload = {}) { room.sequence++; room.events.push({ id: id(), matchId: room.match?.id || null, sequence: room.sequence, at: Date.now(), type, ...payload }); if (room.events.length > 30) room.events.shift(); }
function publicPlayer(p) { return { id: p.id, name: p.name, role: p.role, presence: p.presence, ready: p.ready }; }
function lobby(room) { return { code: room.code, host: room.host, phase: room.match?.phase || 'lobby', players: [...room.players.values()].map(publicPlayer), canStart: room.players.size >= 2 && room.players.size <= 5 }; }
function visible(room, viewer) {
  const m = room.match, now = Date.now();
  if (!m) return null;
  const vp = m.players[viewer.id];
  const players = Object.values(m.players).map(p => {
    const self = p.id === viewer.id;
    let shown = self || (vp.role === 'hunter' ? p.role === 'runner' && p.presence === 'active' && canSee(vp, p) : p.role === 'hunter' ? canSee(vp, p) : p.role === 'runner' && ['active', 'captured'].includes(p.presence) && canSee(vp, p));
    return { id: p.id, name: p.name, role: self || shown ? p.role : null, presence: p.presence, x: shown ? p.x : null, y: shown ? p.y : null, protected: p.protectedUntil > now, capturedUntil: self && p.capturedUntil ? p.capturedUntil : null, abilityReadyAt: self ? p.abilityReadyAt : null, burstUntil: p.burstUntil > now && shown ? p.burstUntil : 0 };
  });
  const objectives = m.objectives.map(o => ({ id: o.id, x: o.x, y: o.y, completed: o.completed, progress: vp.role === 'runner' && o.worker ? o.progress : 0 }));
  const own = m.players[viewer.id];
  const targets = own.role === 'runner' ? [...OBJECTIVES, ...(m.objectives.every(x => x.completed) ? EXTRACTIONS : [])] : [];
  const nowLeft = Math.max(0, Math.ceil((m.endsAt - now) / 1000));
  const focusClue = own.role === 'hunter' && own.focusUntil > now ? room.clue : null;
  return { phase: m.phase, phaseEndsAt: m.phaseEndsAt, endsAt: m.endsAt, remaining: nowLeft, players, objectives, extractions: m.objectives.every(x => x.completed) ? EXTRACTIONS : [], walls: WALLS, targets, result: m.result, focusClue, decoys: own.role === 'hunter' ? room.decoys.filter(d => d.expiresAt > now).map(d => ({ x: d.x, y: d.y, expiresAt: d.expiresAt })) : [], events: room.events.slice(-6).map(e => ({ type: e.type, text: e.text, at: e.at })) };
}
function start(room) {
  const list = [...room.players.values()];
  if (room.match || list.length < 2 || list.length > 5 || list.some(p => !p.ready)) return false;
  const hunterId = room.hunterChoice && room.players.has(room.hunterChoice) ? room.hunterChoice : list[Math.floor(Math.random() * list.length)].id;
  const match = { id: id(), phase: 'countdown', phaseEndsAt: Date.now() + CONFIG.countdownSeconds * 1000, endsAt: 0, result: null,
    objectives: OBJECTIVES.map(o => ({ ...o, completed: false, progress: 0, worker: null })), players: {} };
  let n = 0;
  for (const p of list) match.players[p.id] = { id: p.id, name: p.name, role: p.id === hunterId ? 'hunter' : 'runner', presence: 'active', x: SPAWNS[n++].x, y: SPAWNS[n - 1].y, abilityReadyAt: 0, protectedUntil: 0, capturedUntil: 0, burstUntil: 0, tagTarget: null, tagSince: 0, rescueTarget: null, extractSince: 0, keys: { x: 0, y: 0 }, seq: -1 };
  room.match = match; emit(room, 'RolesAssigned'); return true;
}
function end(room, outcome) { const m = room.match; if (!m || m.result) return; m.result = { ...outcome, endedAt: Date.now() }; m.phase = 'results'; emit(room, 'RoundEnded', { text: outcome.reason }); }
function tick(room, dt) {
  const m = room.match; if (!m || m.phase === 'results') return;
  const now = Date.now();
  if (m.phase === 'countdown' && now >= m.phaseEndsAt) { m.phase = 'grace'; m.phaseEndsAt = now + CONFIG.graceSeconds * 1000; }
  if (m.phase === 'grace' && now >= m.phaseEndsAt) { m.phase = 'active'; m.endsAt = now + CONFIG.roundSeconds * 1000; emit(room, 'RoundStarted'); }
  if (m.phase !== 'active') return;
  for (const p of Object.values(m.players)) {
    if (p.presence === 'captured' && now >= p.capturedUntil) { p.presence = 'active'; p.x = 600; p.y = p.role === 'runner' ? 680 : 390; p.protectedUntil = now + CONFIG.protectionSeconds * 1000; p.capturedUntil = 0; emit(room, 'RunnerReleased', { text: `${p.name} was released.` }); }
    if (p.presence !== 'active') continue;
    const speed = p.burstUntil > now ? CONFIG.burstSpeed : p.role === 'hunter' ? CONFIG.hunterSpeed : CONFIG.runnerSpeed;
    p.x = move(p, p.keys.x, 0, speed, dt).x; p.y = move(p, 0, p.keys.y, speed, dt).y;
  }
  for (const p of Object.values(m.players).filter(p => p.role === 'runner' && p.presence === 'active')) {
    const obj = m.objectives.find(o => !o.completed && distance(o, p) < CONFIG.interactRadius);
    if (p.keys.interact && obj) { if (!obj.worker) { obj.worker = p.id; obj.progress = now; } if (obj.worker === p.id && now - obj.progress >= CONFIG.objectiveSeconds * 1000) { obj.completed = true; obj.worker = null; emit(room, 'ObjectiveCompleted', { text: `${obj.id} relay secured.` }); } }
    else { const prev = m.objectives.find(o => o.worker === p.id); if (prev) { prev.worker = null; prev.progress = 0; } }
    const captured = Object.values(m.players).find(q => q.presence === 'captured' && distance(q, p) < CONFIG.rescueRadius);
    if (p.keys.interact && captured) {
      if (!captured.rescueTarget || captured.rescueTarget.id !== p.id) captured.rescueTarget = { id: p.id, progress: 0, updatedAt: now };
      const contested = Object.values(m.players).some(q => q.role === 'hunter' && q.presence === 'active' && distance(q, captured) < CONFIG.rescueRadius + 22);
      if (!contested) captured.rescueTarget.progress += Math.min(100, now - captured.rescueTarget.updatedAt);
      captured.rescueTarget.updatedAt = now;
      if (captured.rescueTarget.progress >= CONFIG.rescueSeconds * 1000) { captured.presence = 'active'; captured.x = p.x + 24; captured.y = p.y; captured.protectedUntil = now + CONFIG.protectionSeconds * 1000; captured.capturedUntil = 0; captured.rescueTarget = null; emit(room, 'RunnerRescued', { text: `${captured.name} was rescued.` }); }
    }
    const extraction = m.objectives.every(o => o.completed) && EXTRACTIONS.find(e => distance(e, p) < CONFIG.interactRadius);
    if (p.keys.interact && extraction) { if (!p.extractSince) p.extractSince = now; if (now - p.extractSince >= CONFIG.extractionSeconds * 1000) { p.presence = 'escaped'; p.keys = { x: 0, y: 0 }; emit(room, 'RunnerEscaped', { text: `${p.name} escaped.` }); } } else p.extractSince = 0;
  }
  for (const captured of Object.values(m.players).filter(p => p.presence === 'captured' && p.rescueTarget)) {
    const rescuer = m.players[captured.rescueTarget.id];
    if (!rescuer || rescuer.presence !== 'active' || !rescuer.keys.interact || distance(rescuer, captured) >= CONFIG.rescueRadius) captured.rescueTarget = null;
  }
  for (const h of Object.values(m.players).filter(p => p.role === 'hunter' && p.presence === 'active')) {
    const target = Object.values(m.players).find(p => p.role === 'runner' && p.presence === 'active' && p.protectedUntil <= now && distance(h, p) < CONFIG.tagRadius && canSee(h, p, CONFIG.tagRadius));
    if (h.keys.tag && target) { if (h.tagTarget !== target.id) { h.tagTarget = target.id; h.tagSince = now; } else if (now - h.tagSince >= CONFIG.tagSeconds * 1000) { target.presence = 'captured'; target.capturedUntil = now + CONFIG.captureSeconds * 1000; target.keys = { x: 0, y: 0 }; target.extractSince = 0; target.rescueTarget = null; for(const o of m.objectives)if(o.worker===target.id){o.worker=null;o.progress=0;} h.tagTarget = null; emit(room, 'RunnerCaptured', { text: `${target.name} was captured.` }); } } else { h.tagTarget = null; h.tagSince = 0; }
  }
  const outcome = winner(m, now); if (outcome) end(room, outcome);
}
function action(room, player, body) {
  const m = room.match, now = Date.now(), p = m?.players[player.id]; if (!p || m.phase !== 'active' || p.presence !== 'active') return { error: 'That action is unavailable right now.' };
  if (body.type === 'ability') {
    if (p.abilityReadyAt > now) return { error: 'Ability is recharging.' };
    if (p.role === 'hunter' && body.ability === 'focus') { const q = Object.values(m.players).filter(x => x.role === 'runner' && x.presence === 'active').sort((a,b) => distance(p,a)-distance(p,b))[0]; p.abilityReadyAt = now + CONFIG.focusCooldown * 1000; p.focusUntil = now + 4000; room.clue = q && distance(p,q) < 480 ? { angle: Math.atan2(q.y-p.y,q.x-p.x), expiresAt: now+4000 } : null; emit(room,'AbilityActivated',{text:room.clue?'Focus found a signal.':'Focus found no signal.'}); }
    else if (p.role === 'runner' && body.ability === 'burst') { p.abilityReadyAt = now + CONFIG.burstCooldown * 1000; p.burstUntil = now + CONFIG.burstDuration * 1000; emit(room,'AbilityActivated',{text:`${p.name} surged forward.`}); }
    else if (p.role === 'runner' && body.ability === 'decoy') { p.abilityReadyAt = now + CONFIG.decoyCooldown * 1000; room.decoys.push({ x:p.x, y:p.y, expiresAt:now+3000 }); emit(room,'NoiseClueCreated',{text:'A noise echoed through the arena.'}); }
    else return { error: 'Unknown ability.' };
  }
  return { ok: true };
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) { const file = path.join(ROOT, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)); if (!file.startsWith(ROOT)) return send(res,404,{error:'Not found'}); fs.readFile(file,(err,buf)=>{if(err)return send(res,404,{error:'Not found'});res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream'});res.end(buf);}); return; }
  if (!url.pathname.startsWith('/api/')) return send(res,404,{error:'Not found'});
  try {
    const body = await read(req), session = getSession(req); let room = roomFor(session);
    if (url.pathname === '/api/create' && req.method === 'POST') { const name = String(body.name||'').trim().slice(0,18); if(!name)return send(res,400,{error:'Choose a callsign.'}); let c;do{c=code()}while(rooms.has(c)); const token=id(), player={id:id(),name,ready:true}; room={code:c,host:player.id,players:new Map([[player.id,player]]),sequence:0,events:[],match:null,decoys:[],hunterChoice:null}; rooms.set(c,room); sessions.set(token,{id:player.id,roomCode:c}); emit(room,'RoomCreated'); return send(res,200,{token,playerId:player.id,lobby:lobby(room)}); }
    if (url.pathname === '/api/join' && req.method === 'POST') { const c=String(body.code||'').toUpperCase().replace(/[^A-Z0-9]/g,''); room=rooms.get(c); const name=String(body.name||'').trim().slice(0,18); if(!room||room.match?.phase!=='lobby'&&room.match)return send(res,404,{error:'Room not found or already in session.'}); if(!name)return send(res,400,{error:'Choose a callsign.'}); if(room.players.size>=5)return send(res,409,{error:'That room is full.'}); const token=id(),player={id:id(),name,ready:false}; room.players.set(player.id,player); sessions.set(token,{id:player.id,roomCode:c}); emit(room,'PlayerJoined'); return send(res,200,{token,playerId:player.id,lobby:lobby(room)}); }
    if(!session||!room)return send(res,401,{error:'Your room session expired.'}); const player=room.players.get(session.id); if(!player)return send(res,401,{error:'Player is no longer in this room.'});
    if(url.pathname==='/api/state'&&req.method==='GET') return send(res,200,{lobby:lobby(room),match:visible(room,player),selfId:player.id});
    if(url.pathname==='/api/ready'&&req.method==='POST'){if(room.match)return send(res,409,{error:'Round already started.'});player.ready=!!body.ready;emit(room,'ReadyChanged');return send(res,200,{lobby:lobby(room)});}
    if(url.pathname==='/api/start'&&req.method==='POST'){if(player.id!==room.host)return send(res,403,{error:'Only the host can start.'});if(!start(room))return send(res,409,{error:'Need 2–5 players and everyone ready.'});return send(res,200,{ok:true});}
    if(url.pathname==='/api/choice'&&req.method==='POST'){if(player.id!==room.host||room.match)return send(res,403,{error:'Unavailable.'});room.hunterChoice=body.playerId==='random'?null:room.players.has(body.playerId)?body.playerId:null;return send(res,200,{ok:true});}
    if(url.pathname==='/api/input'&&req.method==='POST'){const p=room.match?.players[player.id];if(!p||room.match.phase==='results')return send(res,409,{error:'Gameplay has ended.'});if(!Number.isInteger(body.seq)||body.seq<=p.seq)return send(res,409,{error:'Stale input.'});p.seq=body.seq;p.keys={x:Math.max(-1,Math.min(1,Number(body.x)||0)),y:Math.max(-1,Math.min(1,Number(body.y)||0)),interact:!!body.interact,tag:!!body.tag};return send(res,200,{ok:true});}
    if(url.pathname==='/api/action'&&req.method==='POST')return send(res,200,action(room,player,body));
    if(url.pathname==='/api/leave'&&req.method==='POST'){room.players.delete(player.id);sessions.delete(req.headers['x-session']);if(room.host===player.id){const next=room.players.keys().next().value;if(next)room.host=next;else rooms.delete(room.code);}return send(res,200,{ok:true});}
    if(url.pathname==='/api/rematch'&&req.method==='POST'){if(room.match?.phase!=='results')return send(res,409,{error:'The round is still running.'});room.match=null;room.players.forEach(p=>p.ready=p.id===room.host);emit(room,'RematchStarted');return send(res,200,{ok:true});}
    return send(res,404,{error:'Unknown route.'});
  } catch { return send(res,400,{error:'Malformed request.'}); }
});
setInterval(()=>{for(const room of rooms.values()){tick(room,CONFIG.tickMs/1000);if(!room.match?.result)room.decoys=room.decoys.filter(d=>d.expiresAt>Date.now());}},CONFIG.tickMs).unref();
const port=Number(process.env.PORT)||3000;server.listen(port,'0.0.0.0',()=>console.log(`HUNTER running at http://localhost:${port}`));

