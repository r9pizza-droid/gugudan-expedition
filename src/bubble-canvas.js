// Canvas engine adapted from the supplied bubble_pop_demo.html preview.
// The caller owns the real question, timer, records, and screen transition.
export function createBubbleStage({ canvas, field, values, answer, mode, onHit, onChoice, onSound }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const PX = 4;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, DPR = 1, raf = 0, nextTimer = null;
  let bubbles = [], ruptures = [], shockwaves = [], droplets = [], pixelCracks = [], badges = [];
  let locked = false, disposed = false;
  const snap = (val, step = PX) => Math.round(val / step) * step;
  const playSound = type => onSound?.(type === 'pop');
  function getBubbleRadius() {
    const base = Math.max(31, Math.min(44, Math.min(W / 4.6, H / 2.7)));
    return mode === 'adventure' ? snap(base, PX) : base;
  }
  function resize() {
    if (disposed) return;
    const rect = canvas.getBoundingClientRect();
    W = Math.max(1, rect.width);
    H = Math.max(1, rect.height);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = mode !== 'adventure';
    const r = getBubbleRadius();
    for (const b of bubbles) {
      b.r = r;
      b.x = Math.max(r + 6, Math.min(W - r - 6, b.x));
      b.y = Math.max(r + 6, Math.min(H - r - 6, b.y));
    }
  }
  function setupBubbles() {
    const r = getBubbleRadius();
    // Four cells give every choice a full circle and 14 px of separation.
    const spots = [[.25,.26],[.75,.26],[.25,.74],[.75,.74]];
    bubbles = values.map((val, i) => {
      const angle = Math.random() * Math.PI * 2;
      const speed = mode === 'adventure' ? 28 + Math.random() * 18 : 22 + Math.random() * 16;
      return { x: W * spots[i][0], y: H * spots[i][1],
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        r, val, isCorrect: val === answer, phase: Math.random() * Math.PI * 2,
        wobble: 0, shake: 0, popping: false, popT: 0, gone: false };
    });
  }
    function triggerPop(b, hitAngle) {
      locked = true;
      b.popping = true;
      b.popT = 0;
      b.gone = true;
      playSound('pop');
      if (reduced) {
        badges.push({ x: b.x, y: b.y, t: 0, dur: 0.55,
          text: '정답',
          isPixel: mode === 'adventure' });
        nextTimer = setTimeout(() => { nextTimer = null; if (!disposed) onChoice(true); }, 500);
        return;
      }

      if (mode === 'adventure') {
        // 8비트 픽셀 크랙 링
        const blocks = [];
        for (let i = 0; i < 16; i++) {
          blocks.push({
            ang: (Math.PI * 2 * i) / 16,
            offset: (Math.random() - 0.5) * 10
          });
        }
        pixelCracks.push({ x: b.x, y: b.y, r: b.r, t: 0, dur: 0.38, blocks });

        // 28개 사각 픽셀 물방울 파편
        const palette = ['#38bdf8', '#7dd3fc', '#f472b6', '#ffffff', '#facc15'];
        for (let i = 0; i < 28; i++) {
          const ang = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.3;
          const spd = 110 + Math.random() * 170;
          droplets.push({
            x: b.x + Math.cos(ang) * (b.r * 0.6),
            y: b.y + Math.sin(ang) * (b.r * 0.6),
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 30,
            size: Math.random() > 0.45 ? 7 : 5,
            t: 0,
            dur: 0.45 + Math.random() * 0.2,
            color: palette[Math.floor(Math.random() * palette.length)],
            isPixel: true
          });
        }

        // 8비트 도트 배지
        badges.push({
          x: b.x,
          y: b.y,
          t: 0,
          dur: 0.72,
          text: '정답',
          isPixel: true
        });
      } else {
        // 일반 모드: 누른 지점(hitAngle)부터 반대쪽으로 말려 벗겨지는 비대칭 막 찢어짐
        ruptures.push({
          x: b.x,
          y: b.y,
          r: b.r,
          hitAngle,
          t: 0,
          dur: 0.14
        });

        // 얇은 확산 충격파 링
        shockwaves.push({
          x: b.x,
          y: b.y,
          r: b.r * 0.92,
          t: 0,
          dur: 0.48
        });

        // ~65개 파스텔/화이트/시안 물방울 및 수분 안개 입자
        const colors = [
          'rgba(125, 211, 252, ', // sky blue
          'rgba(249, 168, 212, ', // pastel pink
          'rgba(255, 255, 255, ', // white highlight
          'rgba(52, 211, 153, ',  // soft mint
          'rgba(196, 181, 253, '  // soft lavender
        ];
        const count = 65;
        for (let i = 0; i < count; i++) {
          // 누른 방향 쪽으로 약간 더 강하게 분사되는 비대칭 분포
          const spread = (Math.random() - 0.5) * Math.PI * 2;
          const bias = Math.cos(spread - hitAngle) * 0.35 + 1;
          const ang = spread;
          const speed = (85 + Math.random() * 210) * bias;
          const startDist = b.r * (0.55 + Math.random() * 0.4);
          droplets.push({
            x: b.x + Math.cos(ang) * startDist,
            y: b.y + Math.sin(ang) * startDist,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed - 22,
            size: 1.6 + Math.random() * 4.4,
            t: 0,
            dur: 0.38 + Math.random() * 0.32,
            color: colors[Math.floor(Math.random() * colors.length)],
            isPixel: false
          });
        }

        // 일반 모드: 초록 버튼/박스 없이 깔끔한 '정답 ✓' 텍스트 + 얇은 유리/에메랄드 링
        badges.push({
          x: b.x,
          y: b.y,
          t: 0,
          dur: 0.72,
          text: '정답',
          isPixel: false
        });
      }

      nextTimer = setTimeout(() => { nextTimer = null; if (!disposed) onChoice(true); }, 760);
    }
    function drawNormalBubble(b, time) {
      if (b.gone) return;
      const wobbleScale = reduced ? 1 : 1 + Math.sin(time * 2.8 + b.phase) * 0.025 + Math.sin(time * 18) * b.wobble * 0.07;
      const wobbleY = reduced ? 1 : 1 + Math.cos(time * 2.4 + b.phase) * 0.025 - Math.sin(time * 18) * b.wobble * 0.07;
      const shakeX = b.shake > 0 ? Math.sin(time * 55) * b.shake * 7 : 0;

      ctx.save();
      ctx.translate(b.x + shakeX, b.y);
      ctx.scale(wobbleScale, wobbleY);

      // 아주 부드러운 바닥 그림자
      ctx.shadowColor = b.shake > 0 ? 'rgba(239, 68, 68, 0.25)' : 'rgba(148, 163, 184, 0.32)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;

      // 반투명 화이트 중심 + 파스텔 핑크/스카이블루 무지개빛 림
      const grad = ctx.createRadialGradient(-b.r * 0.25, -b.r * 0.28, b.r * 0.08, 0, 0, b.r);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      grad.addColorStop(0.58, 'rgba(255, 255, 255, 0.88)');
      grad.addColorStop(0.80, 'rgba(249, 168, 212, 0.48)'); // pastel pink
      grad.addColorStop(0.94, 'rgba(125, 211, 252, 0.72)'); // sky blue
      grad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');

      ctx.beginPath();
      ctx.arc(0, 0, b.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // 바깥 얇은 유리 테두리
      ctx.lineWidth = 2;
      ctx.strokeStyle = b.shake > 0 ? 'rgba(239, 68, 68, 0.75)' : 'rgba(125, 211, 252, 0.85)';
      ctx.stroke();

      // 안쪽 파스텔 핑크 반사 호
      ctx.beginPath();
      ctx.arc(0, 0, b.r - 3.5, Math.PI * 0.15, Math.PI * 0.92);
      ctx.strokeStyle = 'rgba(249, 168, 212, 0.65)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // 좌상단 흰색 스페큘러 하이라이트
      ctx.beginPath();
      ctx.ellipse(-b.r * 0.34, -b.r * 0.36, b.r * 0.22, b.r * 0.1, -0.65, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(-b.r * 0.14, -b.r * 0.56, b.r * 0.055, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.fill();

      // 진한 네이비 숫자 (흰 배경 위 높은 가독성)
      ctx.fillStyle = b.shake > 0 ? '#dc2626' : '#0f172a';
      ctx.font = `800 ${Math.round(b.r * 0.56)}px 'Inter', -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.val), 0, 1);

      ctx.restore();
    }

    /**
     * 모험 모드: 밝은 시안/스카이블루 원형 8비트 도트 비눗방울 (어두운 사각형 아님!)
     */
    function drawAdventureBubble(b, time) {
      if (b.gone) return;
      const stepTime = Math.floor(time * 7);
      const bounce = reduced ? 0 : Math.sin(stepTime * 0.9 + b.phase);
      const shakeX = b.shake > 0 ? (Math.floor(time * 36) % 2 === 0 ? -6 : 6) : 0;

      const cx = snap(b.x + shakeX, 2);
      const cy = snap(b.y, 2);
      const rx = snap(b.r * (1 + bounce * 0.025), PX);
      const ry = snap(b.r * (1 - bounce * 0.025), PX);
      const isErr = b.shake > 0 && Math.floor(time * 24) % 2 === 0;

      // 1) 밝은 하늘빛 반투명 원형 내부 채우기
      ctx.fillStyle = isErr ? 'rgba(248, 113, 113, 0.65)' : 'rgba(56, 189, 248, 0.52)';
      for (let dy = -ry + PX; dy < ry; dy += PX) {
        const ny = dy / ry;
        const halfW = Math.floor((Math.sqrt(Math.max(0, 1 - ny * ny)) * rx) / PX) * PX;
        if (halfW > 0) {
          ctx.fillRect(cx - halfW, cy + dy, halfW * 2, PX);
        }
      }

      // 2) 원형 계단식 픽셀 테두리
      const samples = 28;
      for (let i = 0; i < samples; i++) {
        const ang = (Math.PI * 2 * i) / samples;
        const px = snap(cx + Math.cos(ang) * rx, PX);
        const py = snap(cy + Math.sin(ang) * ry, PX);
        if (isErr) {
          ctx.fillStyle = '#991b1b';
        } else if (i >= 10 && i <= 18) {
          ctx.fillStyle = '#ffffff'; // 좌상단 흰 하이라이트 림
        } else if (i >= 20 && i <= 26) {
          ctx.fillStyle = '#f472b6'; // 우측 핑크 림 포인트
        } else {
          ctx.fillStyle = '#0284c7'; // 진한 스카이블루 림
        }
        ctx.fillRect(px - PX / 2, py - PX / 2, PX, PX);
      }

      // 3) 좌상단 흰색 픽셀 하이라이트
      const hx = snap(cx - rx * 0.44, PX);
      const hy = snap(cy - ry * 0.42, PX);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx, hy, PX * 2, PX);
      ctx.fillRect(hx, hy + PX, PX, PX);

      // 4) 선명한 흰색/크림 숫자 + 진한 네이비 외곽선
      ctx.font = `700 ${Math.round(b.r * 0.56)}px 'Galmuri11', 'Press Start 2P', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(String(b.val), cx, cy + 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(b.val), cx, cy + 2);
    }

    let last = performance.now();
    function loop(now) {
      if (disposed || !canvas.isConnected) { stop(); return; }
      const dt = Math.min((now - last) / 1000, 0.033);
      last = now;
      const tSec = now / 1000;


      ctx.clearRect(0, 0, W, H);

      // 1) 방울 이동 및 벽면 반사
      for (const b of bubbles) {
        if (b.gone) continue;
        if (b.shake > 0) b.shake = Math.max(0, b.shake - dt * 3.5);
        if (b.wobble > 0) b.wobble = Math.max(0, b.wobble - dt * 2.8);

        if (!reduced) { b.x += b.vx * dt; b.y += b.vy * dt; }

        const pad = 6;
        if (b.x - b.r < pad) { b.x = b.r + pad; b.vx = Math.abs(b.vx); b.wobble = 0.6; }
        if (b.x + b.r > W - pad) { b.x = W - b.r - pad; b.vx = -Math.abs(b.vx); b.wobble = 0.6; }
        if (b.y - b.r < pad) { b.y = b.r + pad; b.vy = Math.abs(b.vy); b.wobble = 0.6; }
        if (b.y + b.r > H - pad) { b.y = H - b.r - pad; b.vy = -Math.abs(b.vy); b.wobble = 0.6; }
      }

      // 2) 방울 간 겹침 방지 원형 충돌 (minD = a.r + b.r + 14)
      for (let i = 0; i < bubbles.length; i++) {
        for (let j = i + 1; j < bubbles.length; j++) {
          const a = bubbles[i];
          const b = bubbles[j];
          if (a.gone || b.gone) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const minD = a.r + b.r + 14;
          if (dist < minD) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minD - dist) * 0.5;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
            const dvx = b.vx - a.vx;
            const dvy = b.vy - a.vy;
            const rel = dvx * nx + dvy * ny;
            if (rel < 0) {
              a.vx += rel * nx;
              a.vy += rel * ny;
              b.vx -= rel * nx;
              b.vy -= rel * ny;
              a.wobble = 0.7;
              b.wobble = 0.7;
            }
          }
        }
      }

      for (const b of bubbles) {
        b.x = Math.max(b.r + 6, Math.min(W - b.r - 6, b.x));
        b.y = Math.max(b.r + 6, Math.min(H - b.r - 6, b.y));
      }
      // 3) 방울 렌더링
      for (const b of bubbles) {
        if (mode === 'adventure') {
          drawAdventureBubble(b, tSec);
        } else {
          drawNormalBubble(b, tSec);
        }
      }

      // 4) 일반 모드: 비대칭 막 찢어짐(Directional Rupture) 렌더링
      for (let i = ruptures.length - 1; i >= 0; i--) {
        const rp = ruptures[i];
        rp.t += dt;
        const p = rp.t / rp.dur;
        if (p >= 1) { ruptures.splice(i, 1); continue; }

        const openAngle = p * Math.PI * 1.15;
        const startA = rp.hitAngle + openAngle;
        const endA = rp.hitAngle + Math.PI * 2 - openAngle;
        const rad = rp.r * (1 + p * 0.16);

        ctx.save();
        ctx.translate(rp.x, rp.y);
        ctx.beginPath();
        ctx.arc(0, 0, rad, startA, endA);
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, 5.5 * (1 - p * 0.55));
        ctx.strokeStyle = `rgba(125, 211, 252, ${0.9 * (1 - p)})`;
        ctx.stroke();

        // 말려 올라간 두꺼운 핑크빛 림 엣지
        [startA, endA].forEach((edgeA) => {
          const ex = Math.cos(edgeA) * rad;
          const ey = Math.sin(edgeA) * rad;
          ctx.beginPath();
          ctx.arc(ex, ey, 4 * (1 - p * 0.4), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(249, 168, 212, ${0.95 * (1 - p)})`;
          ctx.fill();
        });
        ctx.restore();
      }

      // 5) 일반 모드: 얇은 확산 충격파 링
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.t += dt;
        const p = sw.t / sw.dur;
        if (p >= 1) { shockwaves.splice(i, 1); continue; }
        const rad = sw.r * (1 + p * 0.85);
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, rad, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(0.8, 2.6 * (1 - p));
        ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - p) * 0.35})`;
        ctx.stroke();
      }

      // 6) 모험 모드: 픽셀 크랙 링
      for (let i = pixelCracks.length - 1; i >= 0; i--) {
        const pc = pixelCracks[i];
        pc.t += dt;
        const p = pc.t / pc.dur;
        if (p >= 1) { pixelCracks.splice(i, 1); continue; }
        const rad = pc.r * (1.05 + p * 0.9);
        const sz = p < 0.5 ? 6 : 4;
        ctx.globalAlpha = 1 - p;
        for (const blk of pc.blocks) {
          const bx = Math.round(pc.x + Math.cos(blk.ang) * (rad + blk.offset * p));
          const by = Math.round(pc.y + Math.sin(blk.ang) * (rad + blk.offset * p));
          ctx.fillStyle = Math.round(p * 10) % 2 === 0 ? '#ffffff' : '#0284c7';
          ctx.fillRect(bx - sz / 2, by - sz / 2, sz, sz);
        }
        ctx.globalAlpha = 1;
      }

      // 7) 물방울 / 픽셀 파편
      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i];
        d.t += dt;
        if (d.t >= d.dur) { droplets.splice(i, 1); continue; }
        d.vx *= 0.94;
        d.vy = d.vy * 0.94 + 210 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        const a = 1 - d.t / d.dur;

        if (d.isPixel) {
          const sz = Math.max(2, Math.round(d.size * a));
          ctx.globalAlpha = Math.max(0, a);
          ctx.fillStyle = d.color;
          ctx.fillRect(Math.round(d.x - sz / 2), Math.round(d.y - sz / 2), sz, sz);
          ctx.globalAlpha = 1;
        } else {
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.size * (0.35 + 0.65 * a), 0, Math.PI * 2);
          ctx.fillStyle = `${d.color}${Math.max(0, a).toFixed(3)})`;
          ctx.fill();
        }
      }

      // 8) 정답 표시 (일반 모드: 버튼 없음 + 그라데이션 텍스트 & 유리 링 / 모험 모드: 도트 배지)
      for (let i = badges.length - 1; i >= 0; i--) {
        const bg = badges[i];
        bg.t += dt;
        if (bg.t >= bg.dur) { badges.splice(i, 1); continue; }
        const p = reduced ? 0.25 : bg.t / bg.dur;
        const alpha = p > 0.72 ? 1 - (p - 0.72) / 0.28 : 1;

        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);

        if (bg.isPixel) {
          const bx = Math.round(bg.x);
          const by = Math.round(bg.y - Math.sin(Math.min(p * 2, 1) * Math.PI * 0.5) * 20);
          const bw = bg.text.length > 6 ? 124 : 106;
          const bh = 36;
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(bx - bw / 2 + 3, by - bh / 2 + 3, bw, bh);
          ctx.fillStyle = '#16a34a';
          ctx.fillRect(bx - bw / 2, by - bh / 2, bw, bh);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3;
          ctx.strokeRect(bx - bw / 2, by - bh / 2, bw, bh);
          ctx.font = "700 17px 'Galmuri11', 'Press Start 2P', monospace";
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#0f172a';
          ctx.fillText(bg.text, bx + 2, by + 2);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(bg.text, bx, by + 1);
        } else {
          const by = bg.y - p * 18;
          const scale = p < 0.2 ? 0.8 + (p / 0.2) * 0.28 : 1.08 - (p - 0.2) * 0.08;
          ctx.translate(bg.x, by);
          ctx.scale(scale, scale);

          // 얇은 에메랄드/유리 링만 가볍게 확산 (사각 버튼 없음!)
          ctx.beginPath();
          ctx.arc(0, 0, 26 + p * 22, 0, Math.PI * 2);
          ctx.lineWidth = 1.6 * (1 - p);
          ctx.strokeStyle = `rgba(13, 148, 136, ${(1 - p) * 0.55})`;
          ctx.stroke();

          ctx.font = "800 22px 'Inter', -apple-system, sans-serif";
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          // 깔끔한 흰색 외곽선
          ctx.lineWidth = 5;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
          ctx.strokeText(bg.text, 0, 0);

          // 에메랄드-틸 그라데이션 텍스트
          const tg = ctx.createLinearGradient(-34, -10, 34, 10);
          tg.addColorStop(0, '#059669');
          tg.addColorStop(1, '#0d9488');
          ctx.fillStyle = tg;
          ctx.fillText(bg.text, 0, 0);
        }

        ctx.restore();
      }

      raf = requestAnimationFrame(loop);
    }
  function pointerdown(e) {
    if (locked || disposed) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const b = bubbles.filter(b => !b.gone && Math.hypot(x - b.x, y - b.y) <= b.r + 8)
      .sort((a,b) => Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0];
    if (!b) return;
    e.preventDefault();
    locked = true;
    onHit?.();
    if (b.isCorrect) {
      triggerPop(b, Math.atan2(y - b.y, x - b.x));
    } else {
      b.shake = 1;
      b.wobble = 0.8;
      playSound('wrong');
      nextTimer = setTimeout(() => { nextTimer = null; if (!disposed) onChoice(false); }, reduced ? 0 : 180);
    }
  }
  function stop() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    if (nextTimer !== null) clearTimeout(nextTimer);
    observer?.disconnect();
    canvas.removeEventListener('pointerdown', pointerdown);
    bubbles = []; ruptures = []; shockwaves = []; droplets = []; pixelCracks = []; badges = [];
    ctx.clearRect(0, 0, W, H);
  }
  resize();
  setupBubbles();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  observer?.observe(field);
  canvas.addEventListener('pointerdown', pointerdown);
  raf = requestAnimationFrame(loop);
  return stop;
}
