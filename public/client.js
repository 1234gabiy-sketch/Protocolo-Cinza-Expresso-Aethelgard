// ============================================================
// Protocolo Cinza — Expresso Aethelgard — client.js
// ============================================================
(function () {
  'use strict';

  const socket = io();

  // ---- DOM ----
  const canvas = document.getElementById('gameCanvas');
  if (!canvas) throw new Error('Canvas #gameCanvas não encontrado');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;   // 800
  const H = canvas.height;  // 500

  // ---- Estado local ----
  let myId = null;
  let gameState = null;
  let mouseX = W / 2;
  let mouseY = H / 2;
  let insideTruck = true;
  let currentStop = null;
  let particles = [];
  let lightningFlash = 0;
  let lightningTimer = 0;
  let roadOffset = 0;
  let truckZ = 0;          // eixo Z simulado (0..1)
  let truckZDir = 1;
  let screenShake = 0;
  let lastBiome = '';
  let weatherParticles = [];
  let acidPuddles = [];
  let notifications = [];
  let enemyExplosions = [];

  // ---- Cores por bioma ----
  const BIOME_PALETTE = {
    'Gelo':      { bg: '#0a0e1a', road: '#1a2040', fog: 'rgba(180,210,255,0.04)', particle: '#d0e8ff', accent: '#6ec8ff' },
    'Floresta':  { bg: '#0a120a', road: '#1a2a1a', fog: 'rgba(100,140,80,0.03)', particle: '#8a8a6a', accent: '#5a8a3a' },
    'Ácido':     { bg: '#1a1a0a', road: '#2a2a10', fog: 'rgba(180,200,40,0.05)', particle: '#b8cc22', accent: '#ccdd00' },
    'Vulcão':    { bg: '#1a0a0a', road: '#2a1510', fog: 'rgba(200,80,20,0.05)', particle: '#ff6622', accent: '#ff4400' }
  };

  // ---- Utilitários ----
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function dist(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); }
  function rand(min, max) { return min + Math.random() * (max - min); }

  function addNotification(text, color) {
    notifications.push({ text, color: color || '#fff', life: 180, y: H / 2 - 60 - notifications.length * 24 });
  }

  // ---- Partículas climáticas ----
  function initWeatherParticles(biome) {
    weatherParticles = [];
    const count = biome === 'Vulcão' ? 120 : biome === 'Ácido' ? 100 : biome === 'Gelo' ? 150 : 60;
    for (let i = 0; i < count; i++) {
      weatherParticles.push(createWeatherParticle(biome, true));
    }
  }

  function createWeatherParticle(biome, randomY) {
    const p = {
      x: rand(0, W),
      y: randomY ? rand(0, H) : rand(-40, -5),
      vx: 0, vy: 0,
      size: 1, alpha: 1, color: '#fff',
      type: 'dot'
    };
    switch (biome) {
      case 'Gelo':
        p.vy = rand(0.8, 2.2);
        p.vx = rand(-0.5, 0.5);
        p.size = rand(1.5, 4);
        p.alpha = rand(0.4, 0.9);
        p.color = `hsl(${rand(195, 215)}, 80%, ${rand(75, 95)}%)`;
        p.type = Math.random() < 0.3 ? 'crystal' : 'dot';
        break;
      case 'Floresta':
        p.vy = rand(0.5, 1.5);
        p.vx = rand(-1.2, 0.3);
        p.size = rand(2, 5);
        p.alpha = rand(0.3, 0.6);
        p.color = `hsl(${rand(30, 60)}, ${rand(20, 40)}%, ${rand(30, 50)}%)`;
        p.type = 'ash';
        p.rot = rand(0, Math.PI * 2);
        p.rotSpeed = rand(-0.03, 0.03);
        break;
      case 'Ácido':
        p.vy = rand(3, 7);
        p.vx = rand(-0.5, 0.5);
        p.size = rand(1, 2.5);
        p.alpha = rand(0.5, 0.8);
        p.color = `hsl(${rand(60, 80)}, 90%, ${rand(50, 70)}%)`;
        p.type = 'rain';
        p.len = rand(8, 18);
        break;
      case 'Vulcão':
        p.vy = rand(-0.5, 1.5);
        p.vx = rand(-1.5, 1.5);
        p.size = rand(1.5, 4);
        p.alpha = rand(0.4, 0.9);
        p.color = Math.random() < 0.5
          ? `hsl(${rand(0, 25)}, 100%, ${rand(45, 65)}%)`
          : `hsl(0, 0%, ${rand(15, 35)}%)`;
        p.type = Math.random() < 0.4 ? 'ember' : 'ash';
        p.rot = rand(0, Math.PI * 2);
        p.rotSpeed = rand(-0.04, 0.04);
        break;
    }
    return p;
  }

  function updateWeather(biome) {
    for (let i = 0; i < weatherParticles.length; i++) {
      const p = weatherParticles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.rot !== undefined) p.rot += p.rotSpeed;

      if (p.y > H + 10 || p.x < -20 || p.x > W + 20) {
        weatherParticles[i] = createWeatherParticle(biome, false);
      }
      // Chuva ácida cria poças
      if (biome === 'Ácido' && p.type === 'rain' && p.y >= H - 5) {
        if (Math.random() < 0.02) {
          acidPuddles.push({ x: p.x, y: H - rand(2, 12), r: rand(3, 8), life: 120, alpha: 0.5 });
        }
      }
    }
    // Relâmpagos no bioma Ácido/Vulcão
    if (biome === 'Ácido' || biome === 'Vulcão') {
      lightningTimer--;
      if (lightningTimer <= 0) {
        if (Math.random() < 0.008) {
          lightningFlash = 12 + Math.random() * 8;
          lightningTimer = 120 + Math.random() * 300;
          screenShake = 8;
        }
      }
    }
    // Poças ácido
    acidPuddles = acidPuddles.filter(p => {
      p.life--;
      p.alpha = p.life / 120 * 0.5;
      return p.life > 0;
    });
  }

  // ============================================================
  // RENDER
  // ============================================================

  function render() {
    const biome = gameState ? gameState.biome : 'Gelo';
    const pal = BIOME_PALETTE[biome] || BIOME_PALETTE['Gelo'];

    // Screen shake
    let shakeX = 0, shakeY = 0;
    if (screenShake > 0) {
      shakeX = (Math.random() - 0.5) * screenShake;
      shakeY = (Math.random() - 0.5) * screenShake;
      screenShake *= 0.88;
      if (screenShake < 0.3) screenShake = 0;
    }
    ctx.save();
    ctx.translate(shakeX, shakeY);

    // ---- Fundo / céu ----
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, pal.bg);
    grad.addColorStop(1, pal.road);
    ctx.fillStyle = grad;
    ctx.fillRect(-10, -10, W + 20, H + 20);

    // ---- Estrada com perspectiva ----
    drawRoad(pal);

    // ---- Poças de ácido ----
    acidPuddles.forEach(p => {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r * 1.5, p.r * 0.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(180,220,20,${p.alpha})`;
      ctx.fill();
    });

    // ---- Paragens de loot ----
    if (gameState) drawLootStops(pal);

    // ---- Inimigos ----
    if (gameState) drawEnemies(pal);

    // ---- Camião blindado ----
    drawTruck(pal);

    // ---- Jogadores (se fora do camião) ----
    if (gameState) drawPlayers(pal);

    // ---- Cone de luz (faróis UV) ----
    drawHeadlightCone(pal);

    // ---- Partículas climáticas ----
    drawWeatherParticles(biome);

    // ---- Relâmpago ----
    if (lightningFlash > 0) {
      ctx.fillStyle = `rgba(255,255,240,${lightningFlash / 20 * 0.35})`;
      ctx.fillRect(-10, -10, W + 20, H + 20);
      // Raio
      if (lightningFlash > 10) drawLightningBolt();
      lightningFlash--;
    }

    // ---- Névoa do bioma ----
    ctx.fillStyle = pal.fog;
    ctx.fillRect(-10, -10, W + 20, H + 20);

    ctx.restore();

    // ---- HUD ----
    drawHUD(pal);

    // ---- Notificações ----
    drawNotifications();
  }

  // ---- Estrada perspectiva ----
  function drawRoad(pal) {
    roadOffset = (roadOffset + 2.5) % 60;
    const vanishX = W / 2;
    const vanishY = H * 0.22;
    const roadBottomW = 500;
    const roadTopW = 40;

    // Asfalto
    ctx.beginPath();
    ctx.moveTo(vanishX - roadTopW / 2, vanishY);
    ctx.lineTo(vanishX + roadTopW / 2, vanishY);
    ctx.lineTo(W / 2 + roadBottomW / 2, H);
    ctx.lineTo(W / 2 - roadBottomW / 2, H);
    ctx.closePath();
    const roadGrad = ctx.createLinearGradient(0, vanishY, 0, H);
    roadGrad.addColorStop(0, '#111');
    roadGrad.addColorStop(1, '#222');
    ctx.fillStyle = roadGrad;
    ctx.fill();

    // Linhas da estrada (perspectiva)
    for (let i = 0; i < 14; i++) {
      const t = (i * 60 + roadOffset) / (14 * 60);
      const y = vanishY + (H - vanishY) * (t * t);
      const halfW = lerp(roadTopW / 2, roadBottomW / 2, t * t);
      const cx = W / 2;
      const lineLen = lerp(2, 18, t * t);
      ctx.fillStyle = `rgba(200,200,100,${lerp(0.1, 0.6, t * t)})`;
      ctx.fillRect(cx - 1.5, y, 3, lineLen);
      // Bordas
      ctx.fillStyle = `rgba(150,150,100,${lerp(0.05, 0.3, t * t)})`;
      ctx.fillRect(cx - halfW - 2, y, 3, lineLen * 0.6);
      ctx.fillRect(cx + halfW - 1, y, 3, lineLen * 0.6);
    }
  }

  // ---- Camião blindado ----
  function drawTruck(pal) {
    // Z-axis breathing
    truckZ += 0.008 * truckZDir;
    if (truckZ > 1) { truckZ = 1; truckZDir = -1; }
    if (truckZ < 0) { truckZ = 0; truckZDir = 1; }
    const zScale = 0.85 + truckZ * 0.15;
    const zBob = Math.sin(Date.now() * 0.003) * 2;

    const cx = W / 2;
    const baseY = H * 0.62 + zBob;

    ctx.save();
    ctx.translate(cx, baseY);
    ctx.scale(zScale, zScale);

    // Sombra
    ctx.beginPath();
    ctx.ellipse(0, 50, 70, 12, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();

    // Corpo principal
    const bodyGrad = ctx.createLinearGradient(-60, -40, 60, 40);
    bodyGrad.addColorStop(0, '#3a3a3a');
    bodyGrad.addColorStop(0.5, '#555');
    bodyGrad.addColorStop(1, '#2a2a2a');
    ctx.fillStyle = bodyGrad;
    roundRect(ctx, -60, -35, 120, 70, 8);
    ctx.fill();
    ctx.strokeStyle = '#666';
    ctx.lineWidth = 2;
    roundRect(ctx, -60, -35, 120, 70, 8);
    ctx.stroke();

    // Blindagem / placas
    ctx.fillStyle = '#4a4a4a';
    ctx.fillRect(-55, -30, 15, 25);
    ctx.fillRect(40, -30, 15, 25);
    ctx.fillRect(-55, 10, 15, 20);
    ctx.fillRect(40, 10, 15, 20);

    // Rebites
    ctx.fillStyle = '#777';
    for (let rx = -50; rx <= 50; rx += 20) {
      for (let ry = -28; ry <= 28; ry += 18) {
        ctx.beginPath();
        ctx.arc(rx, ry, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cabine / janela
    ctx.fillStyle = '#1a2a3a';
    roundRect(ctx, -30, -28, 60, 22, 4);
    ctx.fill();
    ctx.strokeStyle = '#5a7a9a';
    ctx.lineWidth = 1;
    roundRect(ctx, -30, -28, 60, 22, 4);
    ctx.stroke();

    // Faróis (na frente do camião)
    const headlightGlow = 0.6 + Math.sin(Date.now() * 0.01) * 0.2;
    ctx.fillStyle = `rgba(200,180,255,${headlightGlow})`;
    ctx.beginPath();
    ctx.arc(-35, -32, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(35, -32, 6, 0, Math.PI * 2);
    ctx.fill();
    // Brilho UV
    ctx.shadowColor = '#a080ff';
    ctx.shadowBlur = 15;
    ctx.fillStyle = `rgba(160,128,255,${headlightGlow * 0.6})`;
    ctx.beginPath();
    ctx.arc(-35, -32, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(35, -32, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Rodas
    ctx.fillStyle = '#222';
    ctx.fillRect(-65, 15, 14, 24);
    ctx.fillRect(51, 15, 14, 24);
    ctx.fillRect(-65, -30, 14, 20);
    ctx.fillRect(51, -30, 14, 20);
    // Jantes
    ctx.fillStyle = '#555';
    ctx.fillRect(-63, 20, 10, 3);
    ctx.fillRect(53, 20, 10, 3);

    // Indicador "dentro" / "fora"
    if (!insideTruck) {
      ctx.fillStyle = 'rgba(255,100,100,0.7)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Vazio', 0, 5);
    }

    ctx.restore();
  }

  // ---- Cone de luz direcional (faróis UV) ----
  function drawHeadlightCone(pal) {
    const cx = W / 2;
    const baseY = H * 0.62;
    const angle = Math.atan2(mouseY - baseY, mouseX - cx);
    const coneLen = 320;
    const coneSpread = 0.38;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Cone principal UV
    const grad = ctx.createRadialGradient(cx, baseY, 10, cx + Math.cos(angle) * coneLen * 0.5, baseY + Math.sin(angle) * coneLen * 0.5, coneLen);
    grad.addColorStop(0, 'rgba(160,120,255,0.25)');
    grad.addColorStop(0.4, 'rgba(120,80,220,0.12)');
    grad.addColorStop(1, 'rgba(80,40,180,0)');

    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.lineTo(
      cx + Math.cos(angle - coneSpread) * coneLen,
      baseY + Math.sin(angle - coneSpread) * coneLen
    );
    ctx.lineTo(
      cx + Math.cos(angle + coneSpread) * coneLen,
      baseY + Math.sin(angle + coneSpread) * coneLen
    );
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Segundo cone mais estreito e brilhante
    const grad2 = ctx.createRadialGradient(cx, baseY, 5, cx + Math.cos(angle) * coneLen * 0.3, baseY + Math.sin(angle) * coneLen * 0.3, coneLen * 0.7);
    grad2.addColorStop(0, 'rgba(200,180,255,0.18)');
    grad2.addColorStop(0.5, 'rgba(140,100,240,0.06)');
    grad2.addColorStop(1, 'rgba(80,40,180,0)');

    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.lineTo(
      cx + Math.cos(angle - coneSpread * 0.4) * coneLen * 0.8,
      baseY + Math.sin(angle - coneSpread * 0.4) * coneLen * 0.8
    );
    ctx.lineTo(
      cx + Math.cos(angle + coneSpread * 0.4) * coneLen * 0.8,
      baseY + Math.sin(angle + coneSpread * 0.4) * coneLen * 0.8
    );
    ctx.closePath();
    ctx.fillStyle = grad2;
    ctx.fill();

    // Partículas de poeira no cone
    const time = Date.now() * 0.001;
    for (let i = 0; i < 12; i++) {
      const t = (i / 12 + time * 0.15) % 1;
      const d = t * coneLen * 0.85;
      const spread = (Math.sin(i * 7.3 + time) * 0.5) * coneSpread * t;
      const px = cx + Math.cos(angle + spread) * d;
      const py = baseY + Math.sin(angle + spread) * d;
      const sz = (1 - t) * 2.5;
      ctx.beginPath();
      ctx.arc(px, py, sz, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(180,160,255,${(1 - t) * 0.35})`;
      ctx.fill();
    }

    ctx.restore();
  }

  // ---- Inimigos ----
  function drawEnemies(pal) {
    if (!gameState || !gameState.enemies) return;
    gameState.enemies.forEach(e => {
      const relDist = e.distance - (gameState.distance || 0);
      const depthFactor = clamp(1 - relDist / 8, 0.15, 1);
      const scale = 0.3 + depthFactor * 0.7;
      const screenY = lerp(H * 0.25, H * 0.75, depthFactor);
      const screenX = lerp(W / 2, e.x, depthFactor);

      ctx.save();
      ctx.translate(screenX, screenY);
      ctx.scale(scale, scale);

      if (e.type === 'Titã de Ferro') {
        // Titã - grande e ameaçador
        ctx.fillStyle = '#4a3030';
        roundRect(ctx, -30, -25, 60, 50, 6);
        ctx.fill();
        ctx.strokeStyle = '#8a4040';
        ctx.lineWidth = 2;
        roundRect(ctx, -30, -25, 60, 50, 6);
        ctx.stroke();
        // Olhos
        ctx.fillStyle = '#ff2020';
        ctx.shadowColor = '#ff0000';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(-10, -8, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(10, -8, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        // Armadura
        ctx.strokeStyle = '#666';
        ctx.lineWidth = 1;
        ctx.strokeRect(-25, 0, 50, 15);
      } else {
        // Rastejador
        ctx.fillStyle = '#2a3a2a';
        ctx.beginPath();
        ctx.ellipse(0, 0, 20, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#4a6a4a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // Olhos
        ctx.fillStyle = '#80ff80';
        ctx.shadowColor = '#40ff40';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(-6, -3, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(6, -3, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        // Pernas
        ctx.strokeStyle = '#3a5a3a';
        for (let l = -2; l <= 2; l++) {
          ctx.beginPath();
          ctx.moveTo(l * 8, 8);
          ctx.lineTo(l * 12, 18);
          ctx.stroke();
        }
      }

      // Barra de vida
      if (e.hp < e.maxHp) {
        const barW = 40;
        const barH = 4;
        ctx.fillStyle = '#333';
        ctx.fillRect(-barW / 2, -35, barW, barH);
        ctx.fillStyle = e.hp / e.maxHp > 0.3 ? '#4a4' : '#a33';
        ctx.fillRect(-barW / 2, -35, barW * (e.hp / e.maxHp), barH);
      }

      // Efeito de cegueiro se dentro do cone de luz
      const angle = Math.atan2(mouseY - H * 0.62, mouseX - W / 2);
      const enemyAngle = Math.atan2(screenY - H * 0.62, screenX - W / 2);
      const angleDiff = Math.abs(angle - enemyAngle);
      if (angleDiff < 0.4 && depthFactor > 0.3) {
        ctx.fillStyle = `rgba(200,180,255,${0.3 * (1 - angleDiff / 0.4)})`;
        ctx.beginPath();
        ctx.arc(0, 0, 25, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    });

    // Explosões
    enemyExplosions = enemyExplosions.filter(ex => {
      ex.life--;
      ex.r += 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, ex.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,${100 + ex.life * 5},0,${ex.life / 30})`;
      ctx.fill();
      ctx.restore();
      return ex.life > 0;
    });
  }

  // ---- Paragens de loot ----
  function drawLootStops(pal) {
    if (!gameState || !gameState.lootStops) return;
    currentStop = null;

    gameState.lootStops.forEach(s => {
      if (s.claimed) return;
      const relDist = s.distance - (gameState.distance || 0);
      if (relDist < -0.5 || relDist > 6) return;

      const depthFactor = clamp(1 - relDist / 6, 0.15, 1);
      const scale = 0.3 + depthFactor * 0.7;
      const screenY = lerp(H * 0.28, H * 0.72, depthFactor);
      const screenX = lerp(W / 2, s.x, depthFactor);

      // Paragem visível?
      if (relDist < 1.5) currentStop = s;

      ctx.save();
      ctx.translate(screenX, screenY);
      ctx.scale(scale, scale);

      // Plataforma
      ctx.fillStyle = '#3a3a2a';
      ctx.fillRect(-35, -5, 70, 15);
      ctx.strokeStyle = '#8a8a4a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-35, -5, 70, 15);

      // Sinal
      ctx.fillStyle = '#aa8822';
      ctx.fillRect(-3, -35, 6, 30);
      ctx.fillStyle = '#ffcc00';
      ctx.beginPath();
      ctx.arc(0, -38, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, -38);

      // Brilho pulsante
      const pulse = 0.4 + Math.sin(Date.now() * 0.005) * 0.3;
      ctx.beginPath();
      ctx.arc(0, -38, 14, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,200,0,${pulse * 0.2})`;
      ctx.fill();

      // Texto "E" se perto
      if (relDist < 1.5 && insideTruck) {
        ctx.fillStyle = '#ffcc00';
        ctx.font = 'bold 14px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('[E] Paragem', 0, -55);
      }

      ctx.restore();
    });
  }

  // ---- Jogadores ----
  function drawPlayers(pal) {
    if (!gameState || !gameState.players) return;
    Object.values(gameState.players).forEach(p => {
      if (p.id === myId && insideTruck) return;
      const px = p.x;
      const py = p.y;

      ctx.save();
      ctx.translate(px, py);

      // Corpo
      ctx.fillStyle = p.id === myId ? '#4488ff' : '#888';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.id === myId ? '#66aaff' : '#aaa';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Capacete / viseira
      ctx.fillStyle = '#1a1a2a';
      ctx.beginPath();
      ctx.arc(0, -2, 7, Math.PI, 0);
      ctx.fill();

      // Nome
      ctx.fillStyle = '#ccc';
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(p.name, 0, -16);

      // HP
      if (p.hp < p.maxHp) {
        ctx.fillStyle = '#333';
        ctx.fillRect(-12, 12, 24, 3);
        ctx.fillStyle = p.hp > 30 ? '#4a4' : '#a33';
        ctx.fillRect(-12, 12, 24 * (p.hp / p.maxHp), 3);
      }

      ctx.restore();
    });
  }

  // ---- Partículas climáticas ----
  function drawWeatherParticles(biome) {
    weatherParticles.forEach(p => {
      ctx.save();
      ctx.globalAlpha = p.alpha;

      if (p.type === 'crystal') {
        // Floco de neve cristalino
        ctx.translate(p.x, p.y);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 0.8;
        for (let a = 0; a < 6; a++) {
          const ang = (a / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ang) * p.size, Math.sin(ang) * p.size);
          ctx.stroke();
        }
      } else if (p.type === 'rain') {
        // Chuva ácida
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * 0.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.vx * 2, p.y - p.len);
        ctx.stroke();
      } else if (p.type === 'ember') {
        // Brasa
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (p.type === 'ash') {
        // Cinza / folha
        ctx.translate(p.x, p.y);
        if (p.rot) ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else {
        // Dot genérico (neve simples)
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    });
  }

  // ---- Raio ----
  function drawLightningBolt() {
    const startX = rand(W * 0.2, W * 0.8);
    let x = startX;
    let y = 0;
    ctx.save();
    ctx.strokeStyle = 'rgba(200,200,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#aaf';
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.moveTo(x, y);
    while (y < H * 0.7) {
      x += rand(-30, 30);
      y += rand(15, 45);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    // Bifurcação
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 30);
    ctx.lineTo(x - 10 + rand(-25, 25), y - 30 + rand(20, 50));
    ctx.stroke();
    ctx.restore();
  }

  // ---- HUD ----
  function drawHUD(pal) {
    if (!gameState) return;

    ctx.save();

    // Painel superior
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, 0, W, 42);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 42);
    ctx.lineTo(W, 42);
    ctx.stroke();

    ctx.font = 'bold 12px monospace';
    ctx.textBaseline = 'middle';

    // Distância
    ctx.fillStyle = '#ddd';
    ctx.textAlign = 'left';
    ctx.fillText(`DIST: ${gameState.distance.toFixed(1)} / 60 km`, 10, 14);

    // Bioma
    ctx.fillStyle = pal.accent;
    ctx.fillText(`BIOMA: ${gameState.biome}`, 10, 30);

    // Óleo
    const oilW = 120;
    ctx.fillStyle = '#333';
    ctx.fillRect(200, 8, oilW, 10);
    ctx.fillStyle = gameState.oil > 25 ? '#cc8800' : '#cc2200';
    ctx.fillRect(200, 8, oilW * (gameState.oil / 100), 10);
    ctx.fillStyle = '#ddd';
    ctx.font = '9px monospace';
    ctx.fillText(`ÓLEO ${Math.floor(gameState.oil)}%`, 205, 14);

    // Filtros
    ctx.fillStyle = '#333';
    ctx.fillRect(200, 24, oilW, 10);
    ctx.fillStyle = gameState.filters > 25 ? '#4488aa' : '#cc2200';
    ctx.fillRect(200, 24, oilW * (gameState.filters / 100), 10);
    ctx.fillStyle = '#ddd';
    ctx.fillText(`FILTROS ${Math.floor(gameState.filters)}%`, 205, 30);

    // Jogadores
    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#aaa';
    ctx.textAlign = 'center';
    const pCount = gameState.players ? Object.keys(gameState.players).length : 0;
    ctx.fillText(`TRIPULAÇÃO: ${pCount}`, W / 2 + 80, 14);

    // Scrap do jogador
    const me = gameState.players ? gameState.players[myId] : null;
    if (me) {
      ctx.fillStyle = '#ffcc00';
      ctx.fillText(`SCRAP: ${me.scrap}`, W / 2 + 80, 30);
    }

    // Estado
    ctx.textAlign = 'right';
    if (gameState.running) {
      ctx.fillStyle = '#4a4';
      ctx.fillText('● EM MOVIMENTO', W - 10, 14);
    } else {
      ctx.fillStyle = '#a44';
      ctx.fillText('■ PARADO', W - 10, 14);
    }

    // Inimigos
    const eCount = gameState.enemies ? gameState.enemies.length : 0;
    ctx.fillStyle = eCount > 0 ? '#f44' : '#666';
    ctx.fillText(`AMEAÇAS: ${eCount}`, W - 10, 30);

    // Painel inferior
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, H - 32, W, 32);
    ctx.strokeStyle = pal.accent;
    ctx.beginPath();
    ctx.moveTo(0, H - 32);
    ctx.lineTo(W, H - 32);
    ctx.stroke();

    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#aaa';
    ctx.fillText('RATO: Mirar faróis UV | E: Sair/Entrar no camião | CLICK: Disparar', 10, H - 14);

    if (!insideTruck) {
      ctx.fillStyle = '#ffcc00';
      ctx.textAlign = 'center';
      ctx.fillText('⚠ FORA DO CAMIÃO — [E] para voltar', W / 2, H - 14);
    }

    ctx.restore();

    // Prompt de início
    if (!gameState.running && gameState.players) {
      const me2 = gameState.players[myId];
      if (me2 && !me2.ready) {
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(W / 2 - 140, H / 2 - 30, 280, 60);
        ctx.strokeStyle = '#ffcc00';
        ctx.lineWidth = 2;
        ctx.strokeRect(W / 2 - 140, H / 2 - 30, 280, 60);
        ctx.fillStyle = '#ffcc00';
        ctx.font = 'bold 16px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('PRESSIONA [ENTER] PARA PRONTIFICAR', W / 2, H / 2);
        ctx.restore();
      }
    }
  }

  // ---- Notificações ----
  function drawNotifications() {
    notifications = notifications.filter(n => {
      n.life--;
      n.y -= 0.3;
      ctx.save();
      ctx.globalAlpha = Math.min(1, n.life / 30);
      ctx.fillStyle = n.color;
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(n.text, W / 2, n.y);
      ctx.restore();
      return n.life > 0;
    });
  }

  // ---- Helper: rect arredondado ----
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // ============================================================
  // INPUT
  // ============================================================

  canvas.addEventListener('mousemove', e => {
    const rect = canvas.getBoundingClientRect();
    mouseX = (e.clientX - rect.left) * (W / rect.width);
    mouseY = (e.clientY - rect.top) * (H / rect.height);

    if (!insideTruck && gameState && gameState.running) {
      socket.emit('move', { x: mouseX, y: mouseY });
    }
  });

  canvas.addEventListener('click', e => {
    if (!gameState || !gameState.running) return;
    // Disparar para inimigo mais próximo do cursor
    if (gameState.enemies && gameState.enemies.length > 0) {
      let closest = null;
      let closestDist = Infinity;
      gameState.enemies.forEach(en => {
        const relDist = en.distance - gameState.distance;
        const df = clamp(1 - relDist / 8, 0.15, 1);
        const sx = lerp(W / 2, en.x, df);
        const sy = lerp(H * 0.25, H * 0.75, df);
        const d = dist(mouseX, mouseY, sx, sy);
        if (d < closestDist && d < 80) {
          closestDist = d;
          closest = en;
        }
      });
      if (closest) {
        const dmg = insideTruck ? 15 : 10;
        socket.emit('shoot', { targetId: closest.id, damage: dmg });
      }
    }
  });

  document.addEventListener('keydown', e => {
    const key = e.key.toLowerCase();

    // Enter para ready
    if (key === 'enter' && gameState && !gameState.running) {
      socket.emit('ready');
      return;
    }

    // E para sair/entrar do camião
    if (key === 'e') {
      if (insideTruck && currentStop) {
        // Sair do camião na paragem
        insideTruck = false;
        addNotification('Saíste do camião! Apanha recursos...', '#ffcc00');
        // Auto-claim loot após sair
        setTimeout(() => {
          if (!insideTruck && currentStop) {
            socket.emit('claimLoot', { stopId: currentStop.id });
            addNotification('Recursos apanhados!', '#44ff44');
          }
        }, 600);
      } else if (!insideTruck) {
        // Voltar para o camião
        insideTruck = true;
        addNotification('Voltaste ao camião.', '#88aaff');
      }
      return;
    }

    // R para restart
    if (key === 'r' && gameState && !gameState.running) {
      socket.emit('restart');
      insideTruck = true;
      return;
    }
  });

  // ============================================================
  // SOCKET EVENTS
  // ============================================================

  socket.on('welcome', data => {
    myId = data.id;
    gameState = data.state;
    lastBiome = gameState.biome;
    initWeatherParticles(gameState.biome);
    addNotification('Ligado ao Expresso Aethelgard.', '#6ec8ff');
  });

  socket.on('state', data => {
    const prevBiome = gameState ? gameState.biome : '';
    gameState = data;
    if (data.biome !== prevBiome && prevBiome !== '') {
      lastBiome = data.biome;
      initWeatherParticles(data.biome);
      addNotification(`BIOMA: ${data.biome}`, BIOME_PALETTE[data.biome]?.accent || '#fff');
    }
  });

  socket.on('gameStart', data => {
    gameState = Object.assign(gameState || {}, data.state);
    gameState.running = true;
    insideTruck = true;
    addNotification('O Expresso arrancou!', '#44ff44');
  });

  socket.on('gameReset', data => {
    gameState = Object.assign(gameState || {}, data.state);
    gameState.running = false;
    insideTruck = true;
    currentStop = null;
    addNotification('Nova viagem iniciada.', '#ffcc00');
  });

  socket.on('biomeChange', data => {
    if (gameState) {
      gameState.biome = data.biome;
      lastBiome = data.biome;
      initWeatherParticles(data.biome);
      addNotification(`Entraste no bioma: ${data.biome}`, BIOME_PALETTE[data.biome]?.accent || '#fff');
      screenShake = 5;
    }
  });

  socket.on('enemySpawn', enemy => {
    addNotification(`⚠ ${enemy.type} aproximando-se!`, '#ff4444');
  });

  socket.on('enemyHit', data => {
    // Efeito visual no inimigo atingido
    if (gameState && gameState.enemies) {
      const en = gameState.enemies.find(e => e.id === data.id);
      if (en) {
        const relDist = en.distance - gameState.distance;
        const df = clamp(1 - relDist / 8, 0.15, 1);
        enemyExplosions.push({
          x: lerp(W / 2, en.x, df),
          y: lerp(H * 0.25, H * 0.75, df),
          r: 5, life: 15
        });
      }
    }
  });

  socket.on('enemyKilled', data => {
    addNotification(`${data.type} destruído!`, '#44ff44');
    screenShake = 6;
  });

  socket.on('enemyPassed', data => {
    addNotification(`${data.type} passou! Casco danificado.`, '#ff8844');
    screenShake = 10;
  });

  socket.on('lootSpawn', stop => {
    addNotification('Paragem de abastecimento ahead!', '#ffcc00');
  });

  socket.on('lootClaimed', data => {
    addNotification(`+${data.loot.oil} Óleo  +${data.loot.filters} Filtros  +${data.loot.scrap} Scrap`, '#44ff44');
  });

  socket.on('playerUpdate', data => {
    if (gameState && gameState.players && gameState.players[myId]) {
      gameState.players[myId] = data;
    }
  });

  socket.on('playerJoined', player => {
    addNotification(`${player.name} entrou no Expresso.`, '#6ec8ff');
  });

  socket.on('playerLeft', id => {
    addNotification('Um membro da tripulação saiu.', '#aa6666');
  });

  socket.on('victory', data => {
    addNotification('✦ AETHELGRARD ALCANÇADA! ✦', '#ffdd00');
    addNotification(`Distância: ${data.distance.toFixed(1)} km`, '#fff');
  });

  socket.on('gameOver', data => {
    addNotification(`FIM DE LINHA: ${data.reason}`, '#ff2222');
    addNotification(`Distância percorrida: ${data.distance.toFixed(1)} km`, '#aaa');
  });

  socket.on('roomFull', () => {
    addNotification('Expresso lotado. Tenta mais tarde.', '#ff4444');
  });

  // ============================================================
  // GAME LOOP
  // ============================================================

  function gameLoop() {
    const biome = gameState ? gameState.biome : 'Gelo';
    updateWeather(biome);
    render();
    requestAnimationFrame(gameLoop);
  }

  requestAnimationFrame(gameLoop);

})();
