(function(){
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const startBtn = document.getElementById('startBtn');
const pauseBtn = document.getElementById('pauseBtn');
const replayBtn = document.getElementById('replayBtn');
const overlay = document.getElementById('overlay');
const overlayMode = document.getElementById('overlayMode');
const overlayScore = document.getElementById('overlayScore');
const overlayTime = document.getElementById('overlayTime');
const overlayReplay = document.getElementById('overlayReplay');
const overlayMenu = document.getElementById('overlayMenu');
const easyBtn = document.getElementById('easyBtn');
const hardBtn = document.getElementById('hardBtn');
const modeLabel = document.getElementById('modeLabel');
const timeEl = document.getElementById('time');
const scoreEl = document.getElementById('score');
const comboEl = document.getElementById('combo');

const SIZE = 560;
canvas.width = SIZE; canvas.height = SIZE;

// assets
const headImg = new Image();
headImg.src = 'assets/devil.png';

// grid configuration
const GRID = 3;
const PADDING = 12;
const GAP = 18;
const cellBase = (SIZE - PADDING*2 - (GRID-1)*GAP) / GRID;
const CELL_SCALE = 1.0; // we'll render head ~70% of cell
const cellSize = cellBase * CELL_SCALE;

const cells = [];
for(let r=0;r<GRID;r++){
  for(let c=0;c<GRID;c++){
    const x = PADDING + c*(cellBase+GAP);
    const y = PADDING + r*(cellBase+GAP);
    cells.push({x,y,w:cellBase,h:cellBase, up:false, until:0, hitText:null, star:null, special:null});
  }
}

// game state
let mode = 'easy'; // easy=20s, hard=15s
let duration = 20;
let timeLeft = duration;
let timerId = null;
let running = false;
let paused = false;
let score = 0;
let combo = 1;
let comboTimer = null;
let popInterval = null;
let popTimeouts = [];
let lastIndex = -1;
let freezeUntil = 0;

// audio (simple background synth)
let audioCtx = null, bgOsc=null, bgGain=null, lfo=null;
function initAudio(){
  if(audioCtx) return;
  audioCtx = new (window.AudioContext||window.webkitAudioContext)();
  bgGain = audioCtx.createGain(); bgGain.gain.value = 0.02;
  bgOsc = audioCtx.createOscillator(); bgOsc.type='sawtooth'; bgOsc.frequency.value=48;
  const filter = audioCtx.createBiquadFilter(); filter.type='lowpass'; filter.frequency.value=700;
  lfo = audioCtx.createOscillator(); lfo.frequency.value=0.2;
  const lfoGain = audioCtx.createGain(); lfoGain.gain.value=20;
  bgOsc.connect(filter); filter.connect(bgGain); bgGain.connect(audioCtx.destination);
  lfo.connect(lfoGain); lfoGain.connect(bgOsc.frequency);
  bgOsc.start(); lfo.start();
}

function stopAudio(){ if(!audioCtx) return; try{ bgOsc.stop(); lfo.stop(); audioCtx.close(); }catch(e){} audioCtx=null; bgOsc=null; lfo=null; bgGain=null; }

function rand(min,max){ return Math.floor(Math.random()*(max-min+1))+min; }
function pickIndex(){ let i = Math.floor(Math.random()*cells.length); if(i===lastIndex) i=(i+1)%cells.length; lastIndex=i; return i; }

function schedulePops(){
  clearPops();
  const base = mode==='hard'?520:900;
  popInterval = setInterval(()=>{
    if(!running || paused) return;
    if(performance.now()<freezeUntil) return;
    const idx = pickIndex(); const cell = cells[idx];
    cell.up = true; cell.special = (Math.random() < 0.06)?'freeze':(Math.random()<0.18?'bonus':null);
    const stay = mode==='hard'? rand(420,820) : rand(620,1200);
    cell.until = performance.now() + stay;
    const t = setTimeout(()=>{ cell.up = false; cell.special = null; }, stay);
    popTimeouts.push(t);
  }, base);
}

function clearPops(){ if(popInterval) clearInterval(popInterval); popTimeouts.forEach(t=>clearTimeout(t)); popTimeouts=[]; popInterval=null; }

function draw(){
  ctx.clearRect(0,0,SIZE,SIZE);
  // draw 3x3 wells
  cells.forEach(cell => {
    // background well
    ctx.save();
    roundRect(ctx, cell.x, cell.y, cell.w, cell.h, 12, 'rgba(10,12,15,0.6)', true);
    // bottom bar
    ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(cell.x+6, cell.y + cell.h*0.64, cell.w-12, cell.h*0.22);
    // border glow when up
    if(cell.up){ ctx.strokeStyle = 'rgba(255,60,60,0.9)'; ctx.lineWidth = 6; roundRect(ctx, cell.x+2, cell.y+2, cell.w-4, cell.h-4, 12, null, false); }
    else { ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 3; roundRect(ctx, cell.x+2, cell.y+2, cell.w-4, cell.h-4, 12, null, false); }
    ctx.restore();
  });

  // draw heads / effects
  cells.forEach(cell => {
    if(cell.up){
      // head visible approx 70% of cell height
      const iw = cell.w * 0.85;
      const ih = iw * (headImg.height / headImg.width || 1);
      const dx = cell.x + (cell.w - iw)/2;
      const visibleY = cell.y + cell.h*(1 - 0.7);
      const bounce = Math.sin(performance.now()/90 + (cell.x+cell.y)) * 4;
      const dy = visibleY - ih/2 + bounce;
      ctx.drawImage(headImg, dx, dy, iw, ih);
      // special indicators
      if(cell.special === 'freeze'){ ctx.save(); ctx.strokeStyle='rgba(80,160,255,0.9)'; ctx.lineWidth=5; ctx.beginPath(); ctx.ellipse(cell.x+cell.w/2, cell.y+cell.h/2, cell.w*0.36, cell.h*0.36, 0,0,Math.PI*2); ctx.stroke(); ctx.restore(); }
      if(cell.special === 'bonus'){ ctx.save(); ctx.fillStyle='gold'; ctx.beginPath(); const sx=cell.x+cell.w*0.5, sy=cell.y+cell.h*0.28; ctx.moveTo(sx,sy-6); for(let i=0;i<5;i++){ ctx.rotate(Math.PI/5); ctx.lineTo(sx, sy-3); ctx.rotate(Math.PI/5); ctx.lineTo(sx, sy-6); } ctx.fill(); ctx.restore(); }
    }
    if(cell.hitText){
      ctx.save(); ctx.globalAlpha = cell.hitText.alpha || 1; ctx.fillStyle = '#ff2b2b'; ctx.font = 'bold 26px Impact, Arial'; ctx.textAlign='center'; ctx.fillText(cell.hitText.text, cell.x + cell.w/2, cell.y + (cell.hitText.y || -10)); ctx.restore();
      const elapsed = (performance.now() - cell.hitSince)/1000;
      cell.hitText.y = -10 - elapsed*44;
      cell.hitText.alpha = Math.max(0, 1 - elapsed*1.6);
      if(cell.hitText.alpha <= 0) cell.hitText = null;
    }
    if(cell.star){
      const s = cell.star; const e = (performance.now() - s.t) / 700;
      ctx.save(); ctx.globalAlpha = Math.max(0,1-e); ctx.fillStyle='gold'; ctx.beginPath(); ctx.moveTo(s.x, s.y-10); for(let i=0;i<5;i++){ ctx.rotate(Math.PI/5); ctx.lineTo(s.x, s.y-4); ctx.rotate(Math.PI/5); ctx.lineTo(s.x, s.y-10); } ctx.fill(); ctx.restore(); if(e>=1) cell.star=null;
    }
  });

  requestAnimationFrame(draw);
}

function roundRect(ctx,x,y,w,h,r,fillStyle,fill){
  if(typeof r==='undefined') r=6;
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
  if(fillStyle) ctx.fillStyle = fillStyle;
  if(fill) ctx.fill(); else ctx.stroke();
}

// pointer handling
canvas.addEventListener('click', function(ev){
  if(!running || paused) return;
  const rect = canvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const y = (ev.clientY - rect.top) * (canvas.height / rect.height);
  for(let i=0;i<cells.length;i++){
    const c = cells[i];
    if(x >= c.x && x <= c.x + c.w && y >= c.y + c.h*0.12 && y <= c.y + c.h){
      if(c.up){ onHit(c); } else { onMiss(); }
      break;
    }
  }
});

function onHit(cell){
  if(cell.special === 'freeze'){
    freezeUntil = performance.now() + 1800;
    playHit(); speak(); cell.up=false; cell.special=null; score+=5; scoreEl.textContent = score; return;
  }
  // combo
  if(comboTimer) clearTimeout(comboTimer);
  comboTimer = setTimeout(()=>{ combo = 1; document.getElementById('combo').textContent = combo; }, 900);
  combo++; document.getElementById('combo').textContent = combo;
  const pts = Math.round(1 * combo);
  score += pts; scoreEl.textContent = score;
  cell.hitText = {text:'(III)', y:-10, alpha:1}; cell.hitSince = performance.now();
  cell.star = {x: cell.x + cell.w/2, y: cell.y + cell.h*0.28, t: performance.now()};
  cell.up = false; cell.special = null;
  playHit(); speak();
}

function onMiss(){
  combo = 1; document.getElementById('combo').textContent = combo;
  score = Math.max(0, score - 1); scoreEl.textContent = score;
  canvas.style.boxShadow = '0 0 18px rgba(255,0,0,0.18)';
  setTimeout(()=> canvas.style.boxShadow = '', 120);
  try{ if(!audioCtx) initAudio(); const o=audioCtx.createOscillator(); const g=audioCtx.createGain(); o.type='sine'; o.frequency.value=140; g.gain.setValueAtTime(0.0001,audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.06,audioCtx.currentTime+0.01); g.gain.exponentialRampToValueAtTime(0.0001,audioCtx.currentTime+0.12); o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime+0.12);}catch(e){}
}

// speech and sound
function speak(){
  try{
    const u = new SpeechSynthesisUtterance('G-Boy');
    const voices = speechSynthesis.getVoices();
    let v = voices.find(x=>/female|zira|kendra|samantha|alloy/i.test(x.name)) || voices.find(x=>x.lang && x.lang.startsWith('en')) || voices[0];
    if(v) u.voice = v;
    u.rate = 1.25; u.pitch = 1.2; speechSynthesis.cancel(); speechSynthesis.speak(u);
  }catch(e){ playHit(); }
}

function playHit(){ try{ if(!audioCtx) initAudio(); const o=audioCtx.createOscillator(); const g=audioCtx.createGain(); o.type='square'; o.frequency.value=260; g.gain.setValueAtTime(0.0001,audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.12,audioCtx.currentTime+0.01); g.gain.exponentialRampToValueAtTime(0.0001,audioCtx.currentTime+0.18); o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime+0.18);}catch(e){} }

// controls & game lifecycle
easyBtn.addEventListener('click', ()=>{ setMode('easy'); });
hardBtn.addEventListener('click', ()=>{ setMode('hard'); });
function setMode(m){ mode = m; if(m==='easy'){ duration = 20; } else { duration = 15; } document.getElementById('modeLabel').textContent = m.toUpperCase(); timeLeft = duration; timeEl.textContent = timeLeft; easyBtn.classList.toggle('active', m==='easy'); hardBtn.classList.toggle('active', m==='hard'); }

startBtn.addEventListener('click', ()=> startGame());
pauseBtn.addEventListener('click', ()=> togglePause());
replayBtn.addEventListener('click', ()=> { if(!running) startGame(); });

overlayReplay.addEventListener('click', ()=> { overlay.classList.add('hidden'); startGame(); });
overlayMenu.addEventListener('click', ()=> { overlay.classList.add('hidden'); stopGame(); });

function startGame(){
  try{ initAudio(); }catch(e){}
  running = true; paused = false; score = 0; combo = 1;
  scoreEl.textContent = score; document.getElementById('combo').textContent = combo;
  timeLeft = duration; timeEl.textContent = timeLeft;
  overlay.classList.add('hidden');
  startBtn.disabled = true; pauseBtn.disabled = false; replayBtn.disabled = true;
  clearPops(); schedulePops();
  const startTs = performance.now();
  if(timerId) clearInterval(timerId);
  timerId = setInterval(()=>{ if(paused) return; const elapsed = Math.floor((performance.now() - startTs)/1000); const left = Math.max(0, duration - elapsed); timeLeft = left; timeEl.textContent = left; if(left<=0){ endGame(); } }, 200);
  requestAnimationFrame(draw);
}

function endGame(){
  running = false; paused = false;
  clearPops();
  if(timerId){ clearInterval(timerId); timerId = null; }
  cells.forEach(c=>{ c.up=false; c.special=null; });
  // show overlay & leaderboard save
  overlay.querySelector('#overlayTitle').textContent = 'Game Over';
  overlayMode.textContent = 'MODE: ' + (mode==='hard' ? 'HARD' : 'EASY');
  overlayScore.textContent = 'SCORE: ' + score;
  overlayTime.textContent = 'TIME: ' + duration + 's';
  saveScore(mode, score);
  renderLeaderboard();
  overlay.classList.remove('hidden'); overlay.setAttribute('aria-hidden','false');
  startBtn.disabled = false; pauseBtn.disabled = true; replayBtn.disabled = false;
}

function stopGame(){ running=false; paused=false; clearPops(); if(timerId){ clearInterval(timerId); timerId=null; } cells.forEach(c=>{ c.up=false; c.special=null; }); overlay.classList.add('hidden'); startBtn.disabled=false; pauseBtn.disabled=true; replayBtn.disabled=false; }

function togglePause(){ if(!running) return; paused = !paused; pauseBtn.textContent = paused ? 'Resume' : 'Pause'; if(paused) clearPops(); else schedulePops(); }

function saveScore(modeKey, sc){
  const key = 'hit_gboy_scores_v1';
  const data = JSON.parse(localStorage.getItem(key) || '[]');
  data.push({mode: modeKey, score: sc, time: new Date().toISOString()});
  data.sort((a,b)=> b.score - a.score);
  const top = data.slice(0,10);
  localStorage.setItem(key, JSON.stringify(top));
}

function renderLeaderboard(){
  const key = 'hit_gboy_scores_v1';
  const data = JSON.parse(localStorage.getItem(key) || '[]');
  const ol = document.getElementById('leaderboard');
  ol.innerHTML = '';
  data.slice(0,5).forEach((it, idx)=>{
    const li = document.createElement('li');
    li.innerHTML = '<span class="leader">'+ (idx+1) +'.</span> ' + it.mode.toUpperCase() + ' — ' + it.score;
    ol.appendChild(li);
  });
}

// init audio unlock on first gesture
document.addEventListener('click', function unlock(){ try{ initAudio(); }catch(e){} try{ speechSynthesis.getVoices(); }catch(e){} document.removeEventListener('click', unlock); }, {once:true});

// initial render and leaderboard show
renderLeaderboard();
requestAnimationFrame(draw);
})();