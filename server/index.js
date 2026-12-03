const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'database.json');

// ===== БД =====
let db = { players: {}, auction: [], clans: {} };
function loadDB() {
  if (fs.existsSync(DB_FILE)) {
    try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch(e) {}
  }
  if (!db.players) db.players = {};
  if (!db.auction) db.auction = [];
  if (!db.clans) db.clans = {};
}
function saveDB() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch(e) {}
}
loadDB();
setInterval(saveDB, 5000);

// ===== HTTP =====
const server = http.createServer((req, res) => {
  const url = req.url === '/' ? '/index.html' : req.url;
  const filePath = path.join(__dirname, '..', 'client', url);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json' }[ext] || 'text/plain';
    res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' });
    res.end(data);
  });
});

// ===== WebSocket =====
const wss = new WebSocket.Server({ server });
const clients = new Map();

function send(ws, type, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, data }));
}
function broadcast(type, data) {
  clients.forEach((_, ws) => send(ws, type, data));
}

// ===== Генерация =====
const letters = 'АВЕКМНОРСТУХ';
const regions = ['77','99','97','177','199','777','50','150','750','78','98','178','116','716','52','152','702','31','32','33'];
const eliteSeries = [
  { prefix:'АМР', regions:['77','97','177'], minPrice:1500000, maxPrice:45000000, chance:0.0005, type:'amr' },
  { prefix:'ЕКХ', regions:['77','97','99'], minPrice:800000, maxPrice:5000000, chance:0.001, type:'ekh' },
  { prefix:'ООО', regions:['77','97','99'], minPrice:500000, maxPrice:3000000, chance:0.002, type:'ooo' },
  { prefix:'ААА', regions:['77','97','99','177'], minPrice:700000, maxPrice:4000000, chance:0.002, type:'aaa' },
  { prefix:'ССС', regions:['77','97','99'], minPrice:400000, maxPrice:2000000, chance:0.003, type:'sss' },
  { prefix:'МММ', regions:['77','99'], minPrice:350000, maxPrice:1500000, chance:0.004, type:'mmm' },
  { prefix:'ККК', regions:['99'], minPrice:250000, maxPrice:900000, chance:0.005, type:'kkk' },
  { prefix:'ВОР', regions:['77','97','177'], minPrice:300000, maxPrice:1500000, chance:0.005, type:'vor' },
  { prefix:'ХКХ', regions:['77'], minPrice:500000, maxPrice:2500000, chance:0.002, type:'hkh' },
  { prefix:'ЕРЕ', regions:['177'], minPrice:0, maxPrice:0, chance:0.0001, type:'ere' },
  { prefix:'АОО', regions:['77'], minPrice:600000, maxPrice:3000000, chance:0.003, type:'aoo' }
];
function rand(a){return a[Math.floor(Math.random()*a.length)];}
function rnd(min,max){return Math.floor(Math.random()*(max-min+1))+min;}

function checkSpecial(main, region) {
  let b = { isPalindrome:false, isRegionMatch:false, multiplier:1 };
  const d = main.replace(/[^0-9]/g,'');
  if (d.length > 1 && d === d.split('').reverse().join('')) { b.isPalindrome = true; b.multiplier *= 2.5; }
  if (d.includes(region)) { b.isRegionMatch = true; b.multiplier *= 1.5; }
  return b;
}

function createNumber(luck = 0) {
  if (Math.random()*100 < 0.0000001 * (1+luck)) {
    return { id:Date.now()+Math.random(), main:'О'+rnd(100,999)+'ОО', region:'77', type:'gold', price:rnd(100000000,1000000000) };
  }
  const boost = 1 + (luck/500);
  for (let el of eliteSeries) {
    if (Math.random()*100 < el.chance*boost) {
      const reg = rand(el.regions);
      return { id:Date.now()+Math.random(), main: el.prefix+' '+rnd(100,999), region:reg, type:el.type, price: el.type==='ere'?0:rnd(el.minPrice, el.maxPrice) };
    }
  }
  const roll = Math.random()*100;
  let main, type, base;
  if (roll < 95) { main = rand(letters)+rnd(100,999)+rand(letters)+rand(letters); type='standart'; base=350; }
  else if (roll < 98.5) { main='АА '+rnd(100,999); type='taxi'; base=2000; }
  else if (roll < 99.5) { main=rand(letters)+' '+rnd(1000,9999); type='police'; base=8000; }
  else if (roll < 99.995) { main=rnd(1000,9999)+rand(letters)+rand(letters); type='military'; base=25000; }
  else { main=rnd(100,999)+'D'+rnd(100,999); type='diplomat'; base=60000; }
  const reg = rand(regions);
  let beauty = 1;
  if (main.includes('777')||main.includes('001')||main.includes('999')) beauty = 2;
  if (main.includes('777')&&main.includes('01')) beauty = 3;
  const sp = checkSpecial(main, reg);
  const price = Math.floor(base * beauty * sp.multiplier * (0.8+Math.random()*0.4));
  return { id:Date.now()+Math.random(), main, region:reg, type, price: Math.max(300, price), isPalindrome:sp.isPalindrome, isRegionMatch:sp.isRegionMatch };
}

function getOrCreate(playerId, name) {
  if (!db.players[playerId]) {
    db.players[playerId] = {
      id: playerId, username: name || 'Игрок', balance: 1000,
      inventory: [], safe: [], safeCapacity: 5,
      upgrades: { gen2:false, gen3:false, discount:false },
      gift: { lastClaim:0, streak:0 }, luck: 0, clan: null,
      totalEarned: 0, totalGenerated: 0, createdAt: Date.now()
    };
  }
  return db.players[playerId];
}

function buildLeaderboard() {
  return Object.values(db.players)
    .sort((a,b) => b.balance - a.balance)
    .slice(0,50)
    .map(p => ({ id:p.id, name:p.username, balance:p.balance, totalEarned:p.totalEarned }));
}

function findWs(playerId) {
  for (const [ws, m] of clients) if (m.playerId === playerId) return ws;
  return null;
}

// ===== Хендлеры =====
const handlers = {
  auth(ws, meta, d) {
    if (!d.playerId) return send(ws, 'error', { msg:'No playerId' });
    const p = getOrCreate(d.playerId, d.name);
    meta.playerId = d.playerId; meta.name = p.username;
    send(ws, 'authOk', { player: p });
    send(ws, 'leaderboardUpdate', buildLeaderboard());
    send(ws, 'auctionList', db.auction);
    broadcast('online', { count: clients.size });
  },
  generate(ws, meta) {
    const p = db.players[meta.playerId]; if (!p) return;
    const count = p.upgrades.gen3?3:(p.upgrades.gen2?2:1);
    const cost = (p.upgrades.discount?240:300)*count;
    if (p.balance < cost) return send(ws,'error',{msg:'Мало денег'});
    p.balance -= cost; p.totalGenerated += count;
    const nums = [];
    for (let i=0;i<count;i++){ const n = createNumber(p.luck); p.inventory.unshift(n); nums.push(n); }
    send(ws, 'generateOk', { newNums: nums, balance: p.balance });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  sellNumber(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const i = p.inventory.findIndex(n => n.id === d.id);
    if (i === -1) return send(ws,'error',{msg:'Не найден'});
    const it = p.inventory[i];
    if (it.price <= 0) return send(ws,'error',{msg:'Нельзя'});
    p.balance += it.price; p.totalEarned += it.price;
    p.inventory.splice(i,1);
    send(ws, 'sellOk', { balance:p.balance, removedId:it.id, earned:it.price });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  sellAll(ws, meta) {
    const p = db.players[meta.playerId]; if (!p) return;
    const total = p.inventory.filter(i=>i.price>0).reduce((s,i)=>s+i.price,0);
    p.balance += total; p.totalEarned += total;
    p.inventory = p.inventory.filter(i=>i.price<=0);
    send(ws, 'sellAllOk', { balance:p.balance, total });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  buyUpgrade(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const prices = { gen2:15000, gen3:50000, discount:30000 };
    if (!prices[d.type]) return;
    if (p.upgrades[d.type]) return send(ws,'error',{msg:'Уже'});
    if (p.balance < prices[d.type]) return send(ws,'error',{msg:'Мало'});
    p.balance -= prices[d.type]; p.upgrades[d.type] = true;
    send(ws, 'upgradeOk', { type:d.type, balance:p.balance });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  addToSafe(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    if (p.safe.length >= p.safeCapacity) return send(ws,'error',{msg:'Сейф полон'});
    const i = p.inventory.findIndex(n=>n.id===d.id);
    if (i===-1) return;
    p.safe.push(p.inventory.splice(i,1)[0]);
    send(ws, 'safeUpdate', { inventory:p.inventory, safe:p.safe, safeCapacity:p.safeCapacity, balance:p.balance });
  },
  takeFromSafe(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const i = p.safe.findIndex(n=>n.id===d.id);
    if (i===-1) return;
    p.inventory.unshift(p.safe.splice(i,1)[0]);
    send(ws, 'safeUpdate', { inventory:p.inventory, safe:p.safe, safeCapacity:p.safeCapacity, balance:p.balance });
  },
  expandSafe(ws, meta) {
    const p = db.players[meta.playerId]; if (!p) return;
    if (p.balance < 10000) return send(ws,'error',{msg:'Мало'});
    p.balance -= 10000; p.safeCapacity += 5;
    send(ws, 'safeUpdate', { inventory:p.inventory, safe:p.safe, safeCapacity:p.safeCapacity, balance:p.balance });
  },
  claimGift(ws, meta) {
    const p = db.players[meta.playerId]; if (!p) return;
    const now = Date.now(); const CD = 24*60*60*1000;
    if (p.gift.lastClaim && now - p.gift.lastClaim < CD) return send(ws,'error',{msg:'Уже'});
    const day = (p.gift.streak % 7) + 1;
    let reward, num = null;
    if (day===7) { reward = rnd(10000,25000); num = createNumber(p.luck); p.inventory.unshift(num); }
    else reward = rnd(500,1500)*day;
    p.balance += reward; p.gift.streak++; p.gift.lastClaim = now;
    send(ws, 'giftOk', { balance:p.balance, reward, rewardNumber:num, streak:p.gift.streak, lastClaim:p.gift.lastClaim });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  setName(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const name = (d.name||'').trim().slice(0,15);
    if (!name) return send(ws,'error',{msg:'Пусто'});
    p.username = name; meta.name = name;
    send(ws, 'nameOk', { name });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  createClan(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    if (p.clan) return send(ws,'error',{msg:'Уже'});
    if (p.balance < 2000000) return send(ws,'error',{msg:'Нужно 2м'});
    const name = (d.name||'').trim().slice(0,15);
    if (!name || db.clans[name]) return send(ws,'error',{msg:'Имя'});
    p.balance -= 2000000;
    db.clans[name] = { name, owner:meta.playerId, members:[meta.playerId], treasury:0, createdAt:Date.now() };
    p.clan = name;
    send(ws, 'clanCreated', { clan:db.clans[name], balance:p.balance });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  clanDeposit(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p||!p.clan) return;
    const c = db.clans[p.clan]; if (!c) return;
    const a = Math.floor(d.amount);
    if (!a||a<=0||p.balance<a) return send(ws,'error',{msg:'Ошибка'});
    p.balance -= a; c.treasury += a;
    send(ws, 'clanTreasuryUpdate', { treasury:c.treasury, balance:p.balance });
  },
  clanWithdraw(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p||!p.clan) return;
    const c = db.clans[p.clan]; if (!c) return;
    const a = Math.floor(d.amount);
    if (!a||a<=0||c.treasury<a) return send(ws,'error',{msg:'Мало'});
    c.treasury -= a; p.balance += a;
    send(ws, 'clanTreasuryUpdate', { treasury:c.treasury, balance:p.balance });
  },
  auctionSell(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const i = p.inventory.findIndex(n=>n.id===d.id);
    if (i===-1) return send(ws,'error',{msg:'Не найден'});
    const price = Math.floor(d.price);
    if (!price||price<=0) return send(ws,'error',{msg:'Цена'});
    const item = p.inventory.splice(i,1)[0];
    const lot = { lotId:crypto.randomUUID(), sellerId:meta.playerId, sellerName:p.username, item, price, createdAt:Date.now() };
    db.auction.push(lot);
    send(ws, 'auctionSellOk', { lot });
    broadcast('auctionList', db.auction);
  },
  auctionBuy(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const i = db.auction.findIndex(l=>l.lotId===d.lotId);
    if (i===-1) return send(ws,'error',{msg:'Нет лота'});
    const lot = db.auction[i];
    if (lot.sellerId===meta.playerId) return send(ws,'error',{msg:'Свой'});
    if (p.balance < lot.price) return send(ws,'error',{msg:'Мало'});
    const seller = db.players[lot.sellerId];
    p.balance -= lot.price;
    if (seller) { seller.balance += lot.price; seller.totalEarned += lot.price; }
    p.inventory.unshift(lot.item);
    db.auction.splice(i,1);
    send(ws, 'auctionBuyOk', { balance:p.balance, item:lot.item });
    broadcast('auctionList', db.auction);
    broadcast('leaderboardUpdate', buildLeaderboard());
    const sw = findWs(lot.sellerId);
    if (sw && seller) send(sw, 'balanceUpdate', { balance:seller.balance });
  },
  auctionCancel(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    const i = db.auction.findIndex(l=>l.lotId===d.lotId && l.sellerId===meta.playerId);
    if (i===-1) return send(ws,'error',{msg:'Нет'});
    const lot = db.auction.splice(i,1)[0];
    p.inventory.unshift(lot.item);
    send(ws, 'auctionCancelOk', { item:lot.item });
    broadcast('auctionList', db.auction);
  },
  adminSelfMoney(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    p.balance += Math.floor(d.amount);
    if (p.balance < 0) p.balance = 0;
    send(ws, 'balanceUpdate', { balance:p.balance });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  adminGiveMoney(ws, meta, d) {
    const t = db.players[d.targetId];
    if (!t) return send(ws,'error',{msg:'Нет игрока'});
    t.balance += Math.floor(d.amount);
    const tw = findWs(d.targetId);
    if (tw) send(tw, 'balanceUpdate', { balance:t.balance });
    send(ws, 'adminOk', { msg:`Выдано ${d.amount} игроку ${d.targetId}` });
    broadcast('leaderboardUpdate', buildLeaderboard());
  },
  adminSetLuck(ws, meta, d) {
    const p = db.players[meta.playerId]; if (!p) return;
    p.luck = Math.max(0, Math.min(1000, Math.floor(d.luck)));
    send(ws, 'luckUpdate', { luck:p.luck });
  }
};

// ===== Connection =====
wss.on('connection', (ws) => {
  const meta = { playerId:null, name:null };
  clients.set(ws, meta);
  send(ws, 'online', { count: clients.size });

  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch(e) { return; }
    const h = handlers[msg.type];
    if (h) {
      try { h(ws, meta, msg.data||{}); } catch(e) { console.error(msg.type, e); send(ws,'error',{msg:'Ошибка'}); }
    } else send(ws,'error',{msg:'Unknown: '+msg.type});
  });

  ws.on('close', () => { clients.delete(ws); broadcast('online',{count:clients.size}); });
  ws.on('error', () => clients.delete(ws));
});

server.listen(PORT, () => {
  console.log('🚀 Порт ' + PORT);
});
