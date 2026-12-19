const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

const BIOMES = ['Gelo', 'Floresta', 'Ácido', 'Vulcão'];
const MAX_DISTANCE = 60;
const BIOME_INTERVAL = 15;
const MAX_PLAYERS = 8;

const state = {
  players: {},
  distance: 0,
  biome: BIOMES[0],
  oil: 100,
  filters: 100,
  enemies: [],
  lootStops: [],
  nextEnemySpawn: 10,
  nextLootSpawn: 20,
  running: false,
  tickInterval: null
};

function getBiome(distance) {
  const index = Math.min(Math.floor(distance / BIOME_INTERVAL), BIOMES.length - 1);
  return BIOMES[index];
}

function generateId() {
  return Math.random().toString(36).substring(2, 10);
}

function spawnEnemy(type, distance) {
  const id = generateId();
  const enemy = {
    id,
    type,
    distance: distance + 2 + Math.random() * 4,
    hp: type === 'Titã de Ferro' ? 120 : 40,
    maxHp: type === 'Titã de Ferro' ? 120 : 40,
    speed: type === 'Titã de Ferro' ? 0.5 : 1.8,
    damage: type === 'Titã de Ferro' ? 18 : 7,
    x: 100 + Math.random() * 600,
    y: 100 + Math.random() * 300
  };
  state.enemies.push(enemy);
  return enemy;
}

function spawnLootStop(distance) {
  const id = generateId();
  const stop = {
    id,
    distance,
    x: 100 + Math.random() * 600,
    y: 100 + Math.random() * 300,
    loot: {
      oil: 15 + Math.floor(Math.random() * 25),
      filters: 10 + Math.floor(Math.random() * 20),
      scrap: 5 + Math.floor(Math.random() * 15)
    },
    claimed: false
  };
  state.lootStops.push(stop);
  return stop;
}

function broadcastState() {
  io.emit('state', {
    players: state.players,
    distance: state.distance,
    biome: state.biome,
    oil: state.oil,
    filters: state.filters,
    enemies: state.enemies,
    lootStops: state.lootStops,
    running: state.running
  });
}

function gameTick() {
  if (!state.running) return;

  const playerCount = Object.keys(state.players).length;
  if (playerCount === 0) {
    state.running = false;
    clearInterval(state.tickInterval);
    state.tickInterval = null;
    return;
  }

  state.distance += 0.08 * (0.6 + playerCount * 0.05);
  if (state.distance >= MAX_DISTANCE) {
    state.distance = MAX_DISTANCE;
    state.running = false;
    io.emit('victory', { distance: state.distance, players: state.players });
    clearInterval(state.tickInterval);
    state.tickInterval = null;
    return;
  }

  const newBiome = getBiome(state.distance);
  if (newBiome !== state.biome) {
    state.biome = newBiome;
    io.emit('biomeChange', { biome: state.biome, distance: state.distance });
  }

  const consumption = 0.06 * playerCount;
  state.oil = Math.max(0, state.oil - consumption);
  state.filters = Math.max(0, state.filters - consumption * 0.8);

  if (state.oil <= 0 || state.filters <= 0) {
    state.running = false;
    io.emit('gameOver', { reason: state.oil <= 0 ? 'Óleo Pesado esgotado' : 'Filtros de Ar esgotados', distance: state.distance });
    clearInterval(state.tickInterval);
    state.tickInterval = null;
    broadcastState();
    return;
  }

  if (state.distance >= state.nextEnemySpawn) {
    const type = Math.random() < 0.35 ? 'Titã de Ferro' : 'Rastejador';
    const enemy = spawnEnemy(type, state.distance);
    io.emit('enemySpawn', enemy);
    state.nextEnemySpawn += 6 + Math.random() * 8;
  }

  if (state.distance >= state.nextLootSpawn && state.lootStops.length < 4) {
    const stop = spawnLootStop(state.distance + 1 + Math.random() * 2);
    io.emit('lootSpawn', stop);
    state.nextLootSpawn += 12 + Math.random() * 10;
  }

  state.enemies.forEach(e => {
    e.distance -= e.speed * 0.016;
  });
  state.enemies = state.enemies.filter(e => {
    if (e.distance <= state.distance - 2) {
      io.emit('enemyPassed', { id: e.id, type: e.type });
      return false;
    }
    return true;
  });

  state.lootStops = state.lootStops.filter(s => {
    if (s.claimed && s.distance < state.distance - 1) return false;
    return s.distance >= state.distance - 2;
  });

  broadcastState();
}

io.on('connection', (socket) => {
  if (Object.keys(state.players).length >= MAX_PLAYERS) {
    socket.emit('roomFull');
    socket.disconnect(true);
    return;
  }

  const player = {
    id: socket.id,
    name: `Jogador ${Object.keys(state.players).length + 1}`,
    x: 100 + Math.random() * 600,
    y: 100 + Math.random() * 300,
    hp: 100,
    maxHp: 100,
    scrap: 0,
    ready: false
  };

  state.players[socket.id] = player;
  socket.emit('welcome', { id: socket.id, player, state: {
    distance: state.distance,
    biome: state.biome,
    oil: state.oil,
    filters: state.filters,
    running: state.running,
    players: state.players,
    enemies: state.enemies,
    lootStops: state.lootStops
  }});

  io.emit('playerJoined', player);

  socket.on('ready', () => {
    if (state.players[socket.id]) {
      state.players[socket.id].ready = true;
      const allReady = Object.values(state.players).every(p => p.ready);
      if (allReady && Object.keys(state.players).length >= 1 && !state.running) {
        state.running = true;
        state.distance = 0;
        state.biome = BIOMES[0];
        state.oil = 100;
        state.filters = 100;
        state.enemies = [];
        state.lootStops = [];
        state.nextEnemySpawn = 10;
        state.nextLootSpawn = 20;
        if (state.tickInterval) clearInterval(state.tickInterval);
        state.tickInterval = setInterval(gameTick, 1000 / 60);
        io.emit('gameStart', { state: {
          distance: state.distance,
          biome: state.biome,
          oil: state.oil,
          filters: state.filters,
          players: state.players
        }});
      }
      broadcastState();
    }
  });

  socket.on('move', (data) => {
    if (state.players[socket.id] && state.running) {
      state.players[socket.id].x = Math.max(0, Math.min(800, data.x));
      state.players[socket.id].y = Math.max(0, Math.min(500, data.y));
    }
  });

  socket.on('shoot', (data) => {
    if (state.players[socket.id] && state.running) {
      const enemy = state.enemies.find(e => e.id === data.targetId);
      if (enemy) {
        const dmg = data.damage || 10;
        enemy.hp -= dmg;
        io.emit('enemyHit', { id: enemy.id, hp: enemy.hp, maxHp: enemy.maxHp, damage: dmg });
        if (enemy.hp <= 0) {
          state.enemies = state.enemies.filter(e => e.id !== enemy.id);
          io.emit('enemyKilled', { id: enemy.id, type: enemy.type });
          const scrapGain = enemy.type === 'Titã de Ferro' ? 15 : 5;
          state.players[socket.id].scrap += scrapGain;
          io.emit('playerUpdate', state.players[socket.id]);
        }
      }
    }
  });

  socket.on('claimLoot', (data) => {
    const stop = state.lootStops.find(s => s.id === data.stopId && !s.claimed);
    if (stop && state.running) {
      stop.claimed = true;
      state.oil = Math.min(100, state.oil + stop.loot.oil);
      state.filters = Math.min(100, state.filters + stop.loot.filters);
      if (state.players[socket.id]) {
        state.players[socket.id].scrap += stop.loot.scrap;
      }
      io.emit('lootClaimed', { stopId: stop.id, loot: stop.loot, playerId: socket.id });
      broadcastState();
    }
  });

  socket.on('restart', () => {
    if (!state.running) {
      state.distance = 0;
      state.biome = BIOMES[0];
      state.oil = 100;
      state.filters = 100;
      state.enemies = [];
      state.lootStops = [];
      state.nextEnemySpawn = 10;
      state.nextLootSpawn = 20;
      Object.values(state.players).forEach(p => { p.ready = false; p.hp = p.maxHp; p.scrap = 0; });
      io.emit('gameReset', { state: {
        distance: state.distance,
        biome: state.biome,
        oil: state.oil,
        filters: state.filters,
        players: state.players
      }});
      broadcastState();
    }
  });

  socket.on('disconnect', () => {
    delete state.players[socket.id];
    io.emit('playerLeft', socket.id);
    if (Object.keys(state.players).length === 0 && state.running) {
      state.running = false;
      if (state.tickInterval) clearInterval(state.tickInterval);
      state.tickInterval = null;
    }
    broadcastState();
  });
});

server.listen(PORT, () => {
  console.log(`Protocolo Cinza server running on port ${PORT}`);
});
