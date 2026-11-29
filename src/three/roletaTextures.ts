import * as THREE from 'three';
import { WheelSlice } from '../types/roleta';

export function createWheelFaceTexture(
  slices: WheelSlice[],
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 2048;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.49;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  const count = Math.max(1, slices.length);
  const arc = (Math.PI * 2) / count;
  // Start slice 0 at top (-PI/2) so slice angle math aligns cleanly with 12 o'clock pointer
  const startOffset = -Math.PI / 2;

  for (let i = 0; i < count; i++) {
    const slice = slices[i];
    const a0 = startOffset + i * arc;
    const a1 = a0 + arc;
    const mid = (a0 + a1) / 2;

    // Wedge fill with satin radial depth gradient
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, a0, a1);
    ctx.closePath();

    const grad = ctx.createRadialGradient(cx, cy, radius * 0.18, cx, cy, radius);
    grad.addColorStop(0, shadeHex(slice.color, -8));
    grad.addColorStop(0.42, shadeHex(slice.color, 10));
    grad.addColorStop(0.82, slice.color);
    grad.addColorStop(1, shadeHex(slice.color, -24));
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle inner filigree highlight arc inside each wedge
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.905, a0 + arc * 0.1, a1 - arc * 0.1);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(255, 244, 196, 0.34)';
    ctx.stroke();

    // Crisp gold divider stroke
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, a0, a1);
    ctx.closePath();
    ctx.lineWidth = 6.5;
    ctx.strokeStyle = '#dfb84a';
    ctx.stroke();
    ctx.restore();

    // Radial label text along the slice centerline (multi-line auto-fit for maximum legibility)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(mid);

    const isRightHalf = Math.cos(mid) >= 0;
    const textAngleFlip = isRightHalf ? 0 : Math.PI;
    ctx.rotate(textAngleFlip);

    const rInner = radius * 0.325;
    const rOuter = radius * 0.89;
    const maxRadialW = rOuter - rInner;
    const rCenter = (rInner + rOuter) * 0.5;
    const textCenterX = isRightHalf ? rCenter : -rCenter;

    const layout = fitSliceLabel(ctx, slice.label, maxRadialW, rCenter, rInner, arc, count);

    ctx.font = `700 ${layout.fontSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    const isLightBg = isLightColor(slice.color);
    const fillCol = isLightBg ? '#18100c' : '#ffffff';
    const strokeCol = isLightBg ? 'rgba(255, 250, 240, 0.85)' : 'rgba(12, 8, 6, 0.9)';

    const lineStep = layout.fontSize * 1.12;
    const startY = -((layout.lines.length - 1) * lineStep) / 2;

    for (let li = 0; li < layout.lines.length; li++) {
      const line = layout.lines[li];
      const ly = startY + li * lineStep;

      // Draw soft shadow + crisp outer outline BEFORE fill so letter stems stay thick and sharp
      ctx.save();
      ctx.shadowColor = isLightBg ? 'rgba(255, 255, 255, 0.45)' : 'rgba(0, 0, 0, 0.78)';
      ctx.shadowBlur = isLightBg ? 4 : 10;
      ctx.shadowOffsetY = isLightBg ? 1 : 3;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(4, layout.fontSize * (isLightBg ? 0.1 : 0.16));
      ctx.strokeText(line, textCenterX, ly);
      ctx.restore();

      ctx.fillStyle = fillCol;
      ctx.fillText(line, textCenterX, ly);
    }

    ctx.restore();
  }

  // Outer double gold pinstripes + delicate gold diamond ticks at slice boundaries
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.968, 0, Math.PI * 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#e7c55a';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.938, 0, Math.PI * 2);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(243, 214, 120, 0.82)';
  ctx.stroke();

  // Inner hub collar ring around center medallion
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.252, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#e5c158';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.272, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(245, 224, 150, 0.65)';
  ctx.stroke();

  // Gold diamond studs along outer border track at slice midpoints & dividers
  for (let i = 0; i < count; i++) {
    const aMid = startOffset + (i + 0.5) * arc;
    const dx = cx + Math.cos(aMid) * (radius * 0.953);
    const dy = cy + Math.sin(aMid) * (radius * 0.953);
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(aMid + Math.PI / 4);
    ctx.fillStyle = '#fff3c4';
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
  }
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createHubButtonTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Deep royal ruby enamel with convex 3D dome gloss
  const bg = ctx.createRadialGradient(cx, cy - 42, 24, cx, cy, 252);
  bg.addColorStop(0, '#f87171');
  bg.addColorStop(0.24, '#ef4444');
  bg.addColorStop(0.58, '#b91c1c');
  bg.addColorStop(0.85, '#881337');
  bg.addColorStop(1, '#4c0519');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 250, 0, Math.PI * 2);
  ctx.fill();

  // Concentric double gold rim & beaded filigree ring
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(cx, cy, 230, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 212, 0, Math.PI * 2);
  ctx.stroke();

  // 28 fine golden pearls around the outer bezel track
  ctx.fillStyle = '#fef08a';
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 221, cy + Math.sin(a) * 221, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft upper curved gloss reflection for a polished crystal dome appearance
  const gloss = ctx.createRadialGradient(cx, cy - 85, 12, cx, cy - 70, 160);
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  gloss.addColorStop(0.45, 'rgba(255, 255, 255, 0.15)');
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = gloss;
  ctx.beginPath();
  ctx.ellipse(cx, cy - 70, 140, 75, 0, 0, Math.PI * 2);
  ctx.fill();

  // Centered Christmas Golden Star / Present Motif in upper half
  ctx.save();
  ctx.translate(cx, cy - 46);

  // Present box body
  ctx.fillStyle = '#fef3c7';
  ctx.fillRect(-36, -22, 72, 52);
  // Gold lid
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(-40, -32, 80, 14);
  // Festive red ribbon cross
  ctx.fillStyle = '#be123c';
  ctx.fillRect(-6.5, -32, 13, 62);
  ctx.fillRect(-36, -2, 72, 11);
  // Gold bow loops
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.ellipse(-15, -40, 14, 9, -0.28, 0, Math.PI * 2);
  ctx.ellipse(15, -40, 14, 9, 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Flanking sparkling 8-point stars
  const drawSparkle = (sx: number, sy: number, r: number) => {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawSparkle(cx - 96, cy - 44, 15);
  drawSparkle(cx + 96, cy - 44, 15);
  drawSparkle(cx - 142, cy + 62, 8);
  drawSparkle(cx + 142, cy + 62, 8);

  // Horizontal gold divider ribbon under the icon
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 72, cy + 18);
  ctx.lineTo(cx + 72, cy + 18);
  ctx.stroke();

  // Perfectly horizontal, upright, high-contrast GIRAR typography
  ctx.save();
  ctx.font = '700 66px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.strokeStyle = '#450a0a';
  ctx.lineWidth = 8;
  ctx.strokeText('GIRAR', cx, cy + 76);
  ctx.restore();

  ctx.fillStyle = '#fffdf0';
  ctx.fillText('GIRAR', cx, cy + 76);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createWoodTexture(
  baseHex: string,
  grainHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 140; i++) {
    const y = (i / 140) * 512;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.globalAlpha = 0.14 + Math.random() * 0.22;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      170,
      y + (Math.random() - 0.5) * 18,
      340,
      y + (Math.random() - 0.5) * 18,
      512,
      y
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createStumpTopTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#9c6e3e';
  ctx.fillRect(0, 0, 512, 512);

  for (let r = 240; r > 12; r -= 14) {
    ctx.beginPath();
    ctx.arc(256, 256, r + (Math.random() - 0.5) * 5, 0, Math.PI * 2);
    ctx.strokeStyle = r % 28 === 0 ? '#694422' : '#85582e';
    ctx.lineWidth = 3.5;
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createCandyStripeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich glossy peppermint cream-white base
  ctx.fillStyle = '#f5efe6';
  ctx.fillRect(0, 0, size, size);

  // Seamless 1:1 diagonal stripe helper wrapping across all edges cleanly
  const drawDiagonalBand = (offsetPx: number, widthPx: number, color: string) => {
    ctx.fillStyle = color;
    for (let shift = -size; shift <= size; shift += size) {
      const x0 = offsetPx + shift;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + widthPx, 0);
      ctx.lineTo(x0 + widthPx + size, size);
      ctx.lineTo(x0 + size, size);
      ctx.closePath();
      ctx.fill();
    }
  };

  // Classic bold peppermint crimson band + crisp delicate mint-green accent pinstripe
  drawDiagonalBand(0, 112, '#c8141e');
  drawDiagonalBand(134, 18, '#15803d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  // 1 seamless wrap around circumference (U) x 7 spiral turns along cane length (V)
  texture.repeat.set(1, 7);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createSignpostTexture(
  label: string,
  maxAnisotropy: number,
  arrow: 'left' | 'right' | 'none' = 'none'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  // Weathered rustic cedar plank base
  const bg = ctx.createLinearGradient(0, 0, 0, 160);
  bg.addColorStop(0, '#532f1a');
  bg.addColorStop(0.5, '#3e2213');
  bg.addColorStop(1, '#2c160b');
  ctx.fillStyle = bg;

  // Draw arrow signboard shape
  ctx.beginPath();
  if (arrow === 'right') {
    ctx.moveTo(14, 14);
    ctx.lineTo(440, 14);
    ctx.lineTo(498, 80);
    ctx.lineTo(440, 146);
    ctx.lineTo(14, 146);
  } else if (arrow === 'left') {
    ctx.moveTo(72, 14);
    ctx.lineTo(498, 14);
    ctx.lineTo(498, 146);
    ctx.lineTo(72, 146);
    ctx.lineTo(14, 80);
  } else {
    ctx.roundRect(14, 14, 484, 132, 10);
  }
  ctx.closePath();
  ctx.fill();

  // Fine realistic wood grain striations
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(25, 12, 5, 0.42)';
  for (let y = 8; y < 155; y += 7) {
    ctx.lineWidth = 1 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      160,
      y + (Math.random() - 0.5) * 8,
      340,
      y + (Math.random() - 0.5) * 8,
      512,
      y
    );
    ctx.stroke();
  }

  // Inner gold filigree border following the arrow contour
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 5;
  ctx.beginPath();
  if (arrow === 'right') {
    ctx.moveTo(22, 22);
    ctx.lineTo(434, 22);
    ctx.lineTo(486, 80);
    ctx.lineTo(434, 138);
    ctx.lineTo(22, 138);
  } else if (arrow === 'left') {
    ctx.moveTo(78, 22);
    ctx.lineTo(490, 22);
    ctx.lineTo(490, 138);
    ctx.lineTo(78, 138);
    ctx.lineTo(26, 80);
  } else {
    ctx.roundRect(22, 22, 468, 116, 8);
  }
  ctx.closePath();
  ctx.stroke();

  // Subtle inner pinstripe
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Crisp, embossed festive typography with drop shadow
  ctx.save();
  const textX = arrow === 'right' ? 236 : arrow === 'left' ? 276 : 256;
  let signFont = 44;
  ctx.font = `700 ${signFont}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
  while (ctx.measureText(label).width > 395 && signFont > 28) {
    signFont -= 2;
    ctx.font = `700 ${signFont}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // Deep shadow + dark outline BEFORE fill for outdoor wood plaque legibility
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  ctx.strokeStyle = '#1f0e06';
  ctx.lineWidth = 5;
  ctx.strokeText(label, textX, 82);
  ctx.restore();

  ctx.fillStyle = '#fffdf0';
  ctx.fillText(label, textX, 82);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createSnowflakeSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(232, 244, 255, 0.72)');
  grad.addColorStop(1, 'rgba(232, 244, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createMistSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(182, 214, 232, 0.42)');
  grad.addColorStop(0.45, 'rgba(130, 174, 200, 0.20)');
  grad.addColorStop(1, 'rgba(130, 174, 200, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createAlpineStoneTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm stone mortar base
  ctx.fillStyle = '#3d454f';
  ctx.fillRect(0, 0, size, size);

  const stonePalette = ['#5e6773', '#6b727d', '#545b66', '#756e65', '#646c76'];
  const rows = 8;
  const rowH = size / rows;
  let idx = 0;

  for (let r = 0; r < rows; r++) {
    const cols = 5 + (r % 2);
    const colW = size / cols;
    const xOff = (r % 2) * (colW * 0.48);

    for (let c = -1; c <= cols; c++) {
      idx++;
      const jitterW = ((idx * 17) % 14) - 7;
      const sx = c * colW + xOff + 4;
      const sy = r * rowH + 4;
      const sw = colW - 8 + jitterW * 0.25;
      const sh = rowH - 8;

      ctx.fillStyle = stonePalette[(r * 7 + c * 3 + 20) % stonePalette.length];
      ctx.beginPath();
      ctx.roundRect(sx, sy, Math.max(20, sw), sh, 12);
      ctx.fill();

      // Subtle top stone highlight
      ctx.strokeStyle = 'rgba(220, 232, 244, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx + 8, sy + 4);
      ctx.lineTo(sx + Math.max(20, sw) - 8, sy + 4);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 1.5);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createPathBrickTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Bright neutral-warm clay base so InstancedMesh per-brick tints stay rich & accurate
  ctx.fillStyle = '#ece3dc';
  ctx.fillRect(0, 0, size, size);

  // Subtle kiln-baked clay mottled bands
  for (let i = 0; i < 48; i++) {
    const h1 = Math.sin(i * 19.31) * 43758.5453;
    const h2 = Math.sin(i * 47.17) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const r2 = h2 - Math.floor(h2);
    const cx = r1 * size;
    const cy = r2 * size;
    const rad = 18 + (i % 5) * 9;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(255, 250, 245, 0.22)' : 'rgba(182, 164, 152, 0.16)');
    g.addColorStop(1, 'rgba(236, 227, 220, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // Fine mineral grain & clay pores
  for (let i = 0; i < 650; i++) {
    const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const ry = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
    const x = rx * size;
    const y = ry * size;
    const w = 1.2 + (i % 3) * 0.9;
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(255, 252, 248, 0.32)'
        : i % 3 === 0
          ? 'rgba(145, 126, 115, 0.22)'
          : 'rgba(176, 158, 146, 0.18)';
    ctx.fillRect(x, y, w, w);
  }

  // Subtle weathered frost/chisel rim darkening around edges
  const edgeGrad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.28,
    size * 0.5,
    size * 0.5,
    size * 0.72
  );
  edgeGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  edgeGrad.addColorStop(1, 'rgba(164, 148, 138, 0.28)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createRoofShingleTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b141b';
  ctx.fillRect(0, 0, size, size);

  const rows = 10;
  const rowH = size / rows;
  const shinglePalette = ['#a61820', '#96141c', '#b41d26', '#8d131a'];

  for (let r = 0; r < rows; r++) {
    const cols = 8;
    const colW = size / cols;
    const xShift = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + xShift;
      const y = r * rowH;
      ctx.fillStyle = shinglePalette[(r * 5 + c * 3 + 16) % shinglePalette.length];
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 1, colW - 4, rowH + 6, [4, 4, 14, 14]);
      ctx.fill();

      ctx.strokeStyle = 'rgba(35, 4, 8, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.5, 2.5);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

function isLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

function splitBalancedWords(
  ctx: CanvasRenderingContext2D,
  words: string[],
  maxLines: number
): string[] {
  if (words.length <= 1 || maxLines <= 1) {
    return [words.join(' ')];
  }

  if (maxLines === 2) {
    let bestSplit = 1;
    let bestMaxW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const w = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width);
      if (w < bestMaxW) {
        bestMaxW = w;
        bestSplit = i;
      }
    }
    return [words.slice(0, bestSplit).join(' '), words.slice(bestSplit).join(' ')];
  }

  // 3-line balanced split
  let bestI = 1;
  let bestJ = 2;
  let bestMaxW = Infinity;
  for (let i = 1; i < words.length - 1; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i, j).join(' ');
      const l3 = words.slice(j).join(' ');
      const w = Math.max(
        ctx.measureText(l1).width,
        ctx.measureText(l2).width,
        ctx.measureText(l3).width
      );
      if (w < bestMaxW) {
        bestMaxW = w;
        bestI = i;
        bestJ = j;
      }
    }
  }
  return [
    words.slice(0, bestI).join(' '),
    words.slice(bestI, bestJ).join(' '),
    words.slice(bestJ).join(' '),
  ];
}

function fitSliceLabel(
  ctx: CanvasRenderingContext2D,
  rawLabel: string,
  maxRadialW: number,
  rCenter: number,
  rInner: number,
  arc: number,
  sliceCount: number
): { fontSize: number; lines: string[] } {
  const cleaned = rawLabel.trim() || 'Item';
  const words = cleaned.split(/\s+/);
  const maxAllowedSize = sliceCount <= 6 ? 88 : sliceCount <= 9 ? 78 : 62;

  let best: { fontSize: number; lines: string[] } | null = null;
  const lineOptions = words.length >= 4 ? [1, 2, 3] : words.length >= 2 ? [1, 2] : [1];

  for (const numLines of lineOptions) {
    for (let fontSize = maxAllowedSize; fontSize >= 26; fontSize -= 2) {
      ctx.font = `700 ${fontSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
      const lines = splitBalancedWords(ctx, words, numLines);
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if (maxW > maxRadialW) continue;

      const blockH = lines.length * fontSize * 1.12;
      const rAtInnerEdge = Math.max(rInner, rCenter - maxW * 0.5);
      const chordH = 2 * rAtInnerEdge * Math.sin(arc * 0.43);
      if (blockH > chordH) continue;

      if (!best || fontSize > best.fontSize) {
        best = { fontSize, lines };
      }
      break;
    }
  }

  if (best) return best;

  // Fallback for exceptionally long single words or huge strings
  let fallbackSize = 32;
  let fallbackLines = splitBalancedWords(ctx, words, Math.min(3, words.length));
  while (fallbackSize > 18) {
    ctx.font = `700 ${fallbackSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
    const maxW = Math.max(...fallbackLines.map((l) => ctx.measureText(l).width));
    if (maxW <= maxRadialW) break;
    fallbackSize -= 2;
  }
  ctx.font = `700 ${fallbackSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
  fallbackLines = fallbackLines.map((l) => {
    let s = l;
    while (s.length > 4 && ctx.measureText(s + '…').width > maxRadialW) {
      s = s.slice(0, -1);
    }
    return s === l ? s : s.trimEnd() + '…';
  });
  return { fontSize: fallbackSize, lines: fallbackLines };
}

function shadeHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 0xff) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amount));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function fitCouponLabel(
  ctx: CanvasRenderingContext2D,
  rawLabel: string,
  maxWidth: number,
  maxHeight: number
): { fontSize: number; lines: string[] } {
  const cleaned = rawLabel.trim() || 'Prêmio Especial';
  const words = cleaned.split(/\s+/);
  const lineOptions = words.length >= 4 ? [1, 2, 3] : words.length >= 2 ? [1, 2] : [1];

  let best: { fontSize: number; lines: string[] } | null = null;
  for (const numLines of lineOptions) {
    for (let fontSize = 78; fontSize >= 28; fontSize -= 2) {
      ctx.font = `700 ${fontSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
      const lines = splitBalancedWords(ctx, words, numLines);
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const totalH = lines.length * fontSize * 1.18;
      if (widest <= maxWidth && totalH <= maxHeight) {
        if (!best || fontSize > best.fontSize) {
          best = { fontSize, lines };
        }
        break;
      }
    }
  }

  if (best) return best;

  let fallbackSize = 34;
  let lines = splitBalancedWords(ctx, words, Math.min(3, words.length));
  while (fallbackSize > 20) {
    ctx.font = `700 ${fallbackSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest <= maxWidth) break;
    fallbackSize -= 2;
  }
  ctx.font = `700 ${fallbackSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
  lines = lines.map((l) => {
    let s = l;
    while (s.length > 4 && ctx.measureText(s + '…').width > maxWidth) {
      s = s.slice(0, -1);
    }
    return s === l ? s : s.trimEnd() + '…';
  });
  return { fontSize: fallbackSize, lines };
}

export function createGoldenCouponTexture(
  slice: WheelSlice,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 1280;
  const h = 640;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich brushed-gold bullion background gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#f5c542');
  bg.addColorStop(0.28, '#fff2a6');
  bg.addColorStop(0.55, '#eab308');
  bg.addColorStop(0.8, '#fde047');
  bg.addColorStop(1, '#ca8a04');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal metallic sheen streaks
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = '#ffffff';
  for (let i = -h; i < w + h; i += 92) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 34, 0);
    ctx.lineTo(i - 180 + 34, h);
    ctx.lineTo(i - 180, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Warm central radial spotlight on the coupon face
  const centerGlow = ctx.createRadialGradient(w * 0.5, h * 0.52, 40, w * 0.5, h * 0.52, w * 0.48);
  centerGlow.addColorStop(0, 'rgba(255, 252, 232, 0.72)');
  centerGlow.addColorStop(0.6, 'rgba(254, 240, 138, 0.25)');
  centerGlow.addColorStop(1, 'rgba(161, 98, 7, 0.18)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, w, h);

  // Outer ornate festive frame + dashed gold-ticket perforation line
  ctx.save();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(28, 28, w - 56, h - 56, 28);
  ctx.stroke();

  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.roundRect(46, 46, w - 92, h - 92, 20);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Festive holly berries & stars in the 4 corners
  const drawCornerOrnament = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.ellipse(-14, 4, 14, 7, -0.4, 0, Math.PI * 2);
    ctx.ellipse(14, 4, 14, 7, 0.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(-5, -3, 6, 0, Math.PI * 2);
    ctx.arc(6, -3, 6, 0, Math.PI * 2);
    ctx.arc(0, 5, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawCornerOrnament(96, 92);
  drawCornerOrnament(w - 96, 92);
  drawCornerOrnament(96, h - 92);
  drawCornerOrnament(w - 96, h - 92);

  // Top festive ribbon header banner
  ctx.save();
  const bannerW = 640;
  const bannerH = 62;
  const bannerX = (w - bannerW) / 2;
  const bannerY = 66;
  const bannerGrad = ctx.createLinearGradient(bannerX, bannerY, bannerX + bannerW, bannerY);
  bannerGrad.addColorStop(0, '#7f1d1d');
  bannerGrad.addColorStop(0.5, '#b91c1c');
  bannerGrad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = bannerGrad;
  ctx.beginPath();
  ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 14);
  ctx.fill();

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.font = '700 28px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fef9c3';
  ctx.fillText('★  CUPOM NATALINO DOURADO  ★', w / 2, bannerY + bannerH / 2 + 1);
  ctx.restore();

  // Embossed creamy-gold center plaque for effortless contrast & reading
  ctx.save();
  ctx.fillStyle = 'rgba(255, 251, 235, 0.78)';
  ctx.beginPath();
  ctx.roundRect(108, 158, w - 216, 336, 24);
  ctx.fill();
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // Slice color jewel badge at top of inner plaque
  ctx.save();
  ctx.fillStyle = slice.color || '#dc2626';
  ctx.beginPath();
  ctx.arc(w / 2 - 145, 198, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.font = '700 24px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#92400e';
  ctx.fillText('DESAFIO SORTEADO', w / 2 + 12, 199);
  ctx.restore();

  // Main Winner Challenge Text — huge, sharp, dark-espresso with subtle gold rim
  ctx.save();
  const fitted = fitCouponLabel(ctx, slice.label, w - 280, 232);
  ctx.font = `700 ${fitted.fontSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const lineStep = fitted.fontSize * 1.16;
  const centerY = 344;
  const startY = centerY - ((fitted.lines.length - 1) * lineStep) / 2;

  for (let i = 0; i < fitted.lines.length; i++) {
    const ly = startY + i * lineStep;
    ctx.save();
    ctx.shadowColor = 'rgba(255, 255, 255, 0.75)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.9)';
    ctx.lineWidth = Math.max(4, fitted.fontSize * 0.08);
    ctx.strokeText(fitted.lines[i], w / 2, ly);
    ctx.restore();

    ctx.fillStyle = '#1c0d04';
    ctx.fillText(fitted.lines[i], w / 2, ly);
  }
  ctx.restore();

  // Bottom engraved ticket stamp
  ctx.save();
  ctx.font = '700 22px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#78350f';
  ctx.fillText('✦  VALE-PRÊMIO ESPECIAL DE NATAL  ✦', w / 2, 540);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createEnergyGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.22, 'rgba(254, 240, 138, 0.92)');
  grad.addColorStop(0.52, 'rgba(250, 204, 21, 0.36)');
  grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createGiftWrapTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#9f121b');
  grad.addColorStop(0.5, '#c81d25');
  grad.addColorStop(1, '#881018');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle woven satin sheen lines
  ctx.strokeStyle = 'rgba(255, 220, 210, 0.05)';
  ctx.lineWidth = 1.5;
  for (let i = -size; i < size * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  // Delicate gold micro-snowflake & diamond filigree repeat
  const step = 64;
  for (let y = step / 2; y < size; y += step) {
    for (let x = step / 2; x < size; x += step) {
      const ox = ((y / step) | 0) % 2 === 1 ? step * 0.5 : 0;
      const cx = (x + ox) % size;
      ctx.save();
      ctx.translate(cx, y);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.24)';
      ctx.lineWidth = 1.6;
      for (let a = 0; a < 4; a++) {
        const ang = (a / 4) * Math.PI;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * -10, Math.sin(ang) * -10);
        ctx.lineTo(Math.cos(ang) * 10, Math.sin(ang) * 10);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(254, 240, 138, 0.32)';
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createSnowOwlPlumageTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Soft snowy plumage base (slightly warmer ivory lower chest, pure frost-white upper mantle)
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, '#eef3f9');
  bg.addColorStop(0.55, '#e5ebf2');
  bg.addColorStop(1, '#dce3ec');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Delicate feather-barbule vertical grain
  for (let i = 0; i < 420; i++) {
    const h1 = Math.sin(i * 17.31) * 43758.5453;
    const h2 = Math.sin(i * 53.17) * 43758.5453;
    const x = (h1 - Math.floor(h1)) * size;
    const y = (h2 - Math.floor(h2)) * size;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(155,168,185,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (i % 3 - 1) * 2, y + 8);
    ctx.stroke();
  }

  // Authentic Snowy Owl slate-brown crescent barring along flanks & back (u around 0.18..0.82)
  //Note: LatheGeometry has u=0/1 at front (+Z) and u=0.5 at back (-Z)
  const rows = 13;
  const cols = 16;
  for (let r = 2; r < rows - 2; r++) {
    const v = 1 - r / rows; // top = 1, bottom = 0 in canvas y
    const cy = (r / rows) * size;
    const rowShift = (r % 2) * (size / cols) * 0.5;
    for (let c = 0; c < cols; c++) {
      const cx = (c / cols) * size + rowShift;
      const u = cx / size;
      // Keep front chest (+Z, u near 0 or 1) clean snowy white; bar the flanks & back
      const distFromFront = Math.min(u, 1 - u);
      if (distFromFront < 0.14 || v > 0.86 || v < 0.14) continue;
      const hash = Math.sin((r * 23 + c * 41) * 12.9898) * 43758.5453;
      const rnd = hash - Math.floor(hash);
      if (rnd < 0.24) continue;

      const barW = 7 + rnd * 6;
      const alpha = 0.42 + (distFromFront - 0.14) * 0.72;
      ctx.strokeStyle = `rgba(66, 75, 90, ${Math.min(0.75, alpha).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy - 2, barW * 0.65, 0.25 * Math.PI, 0.75 * Math.PI);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createCarvedWheelBackTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const rMax = size * 0.49;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich walnut timber base
  ctx.fillStyle = '#3b1e0f';
  ctx.fillRect(0, 0, size, size);

  // 24 radial marquetry / parquetry wood staves
  const staves = 24;
  const stavePalette = ['#5e341c', '#4c2814', '#693c21', '#532c17'];
  for (let i = 0; i < staves; i++) {
    const a0 = (i / staves) * Math.PI * 2;
    const a1 = ((i + 1) / staves) * Math.PI * 2;
    const mid = (a0 + a1) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, rMax, a0, a1);
    ctx.closePath();
    ctx.fillStyle = stavePalette[i % stavePalette.length];
    ctx.fill();

    // Subtle wood grain lines following each stave direction
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(mid);
    for (let g = -6; g <= 6; g++) {
      const yOff = g * 11;
      ctx.strokeStyle = g % 2 === 0 ? 'rgba(28, 12, 5, 0.24)' : 'rgba(148, 92, 52, 0.14)';
      ctx.lineWidth = 1.6 + (Math.abs(g) % 3) * 0.6;
      ctx.beginPath();
      ctx.moveTo(40, yOff);
      ctx.bezierCurveTo(180, yOff + 4, 340, yOff - 4, rMax, yOff);
      ctx.stroke();
    }
    ctx.restore();

    // Dark recessed plank joinery seam
    ctx.strokeStyle = 'rgba(18, 7, 3, 0.72)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * rMax, cy + Math.sin(a0) * rMax);
    ctx.stroke();
  }

  // Concentric wood-carved groove rings & subtle darker stained bands
  const grooveRadii = [
    { r: rMax * 0.94, w: 12, col: 'rgba(18, 7, 3, 0.65)' },
    { r: rMax * 0.64, w: 10, col: 'rgba(22, 9, 4, 0.58)' },
    { r: rMax * 0.61, w: 4, col: 'rgba(165, 106, 62, 0.22)' },
    { r: rMax * 0.26, w: 14, col: 'rgba(18, 7, 3, 0.68)' },
  ];
  for (const gr of grooveRadii) {
    ctx.beginPath();
    ctx.arc(cx, cy, gr.r, 0, Math.PI * 2);
    ctx.lineWidth = gr.w;
    ctx.strokeStyle = gr.col;
    ctx.stroke();
  }

  // Subtle carved wood-burnt rosette notches around the mid ring
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(24, 10, 4, 0.45)';
    ctx.beginPath();
    ctx.moveTo(rMax * 0.64 - 14, 0);
    ctx.lineTo(rMax * 0.64, -7);
    ctx.lineTo(rMax * 0.64 + 14, 0);
    ctx.lineTo(rMax * 0.64, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Warm radial shading for depth beneath the carved 3D ribs & hub
  const vig = ctx.createRadialGradient(cx, cy, rMax * 0.14, cx, cy, rMax);
  vig.addColorStop(0, 'rgba(16, 7, 3, 0.48)');
  vig.addColorStop(0.28, 'rgba(120, 72, 38, 0.08)');
  vig.addColorStop(0.85, 'rgba(24, 11, 5, 0.12)');
  vig.addColorStop(1, 'rgba(12, 5, 2, 0.48)');
  ctx.fillStyle = vig;
  ctx.beginPath();
  ctx.arc(cx, cy, rMax, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createPlazaFloorTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const rMax = size * 0.49;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Dark warm stone mortar base
  ctx.fillStyle = '#3a2d24';
  ctx.fillRect(0, 0, size, size);

  const hash01 = (seed: number) => {
    const h = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return h - Math.floor(h);
  };

  // Concentric radial cobblestone rings matching the terracotta & sandstone pathway palette
  const stonePalette = ['#b8956d', '#a9845e', '#9b7b63', '#b8624b', '#c47b59', '#947864'];
  const rings = [
    { rIn: 0.85, rOut: 0.985, count: 44, palette: ['#c9a57b', '#bc966d', '#b8956d'] },
    { rIn: 0.7, rOut: 0.84, count: 38, palette: stonePalette },
    { rIn: 0.55, rOut: 0.69, count: 30, palette: stonePalette },
    { rIn: 0.4, rOut: 0.54, count: 24, palette: ['#a34f3e', '#b8624b', '#c47b59', '#b8956d'] },
    { rIn: 0.25, rOut: 0.39, count: 16, palette: ['#bc966d', '#c9a57b', '#a9845e'] },
  ];

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    const r0 = ring.rIn * rMax;
    const r1 = ring.rOut * rMax;
    const phase = (rIdx % 2) * 0.5;
    const step = (Math.PI * 2) / ring.count;

    for (let i = 0; i < ring.count; i++) {
      const rnd = hash01(rIdx * 97 + i * 31);
      const rnd2 = hash01(rIdx * 53 + i * 71);
      const a0 = (i + phase) * step + 0.012;
      const a1 = (i + 1 + phase) * step - 0.012;

      ctx.beginPath();
      ctx.arc(cx, cy, r1 - 2, a0, a1);
      ctx.arc(cx, cy, r0 + 2, a1, a0, true);
      ctx.closePath();

      const col = ring.palette[Math.floor(rnd * ring.palette.length) % ring.palette.length];
      ctx.fillStyle = col;
      ctx.fill();

      // Subtle inner stone bevel highlight & shade
      ctx.strokeStyle =
        rnd2 > 0.5 ? 'rgba(255, 240, 220, 0.14)' : 'rgba(30, 18, 10, 0.18)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }

  // Center compass stone medallion
  ctx.beginPath();
  ctx.arc(cx, cy, rMax * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = '#9c7e67';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#3a2d24';
  ctx.stroke();

  // Subtle weathered stone speckles across the entire courtyard
  for (let i = 0; i < 1600; i++) {
    const u = hash01(i * 19.3) * size;
    const v = hash01(i * 43.7) * size;
    const r = 1 + hash01(i * 11.1) * 2.4;
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255, 245, 232, 0.07)' : 'rgba(28, 16, 10, 0.09)';
    ctx.fillRect(u, v, r, r);
  }

  // Soft radial grounding shade near the center stage footprint
  const ao = ctx.createRadialGradient(cx, cy, rMax * 0.08, cx, cy, rMax * 0.98);
  ao.addColorStop(0, 'rgba(18, 10, 5, 0.34)');
  ao.addColorStop(0.55, 'rgba(18, 10, 5, 0.10)');
  ao.addColorStop(0.92, 'rgba(18, 10, 5, 0.04)');
  ao.addColorStop(1, 'rgba(18, 10, 5, 0.28)');
  ctx.fillStyle = ao;
  ctx.beginPath();
  ctx.arc(cx, cy, rMax, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createCobblePathTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Dark warm stone mortar base matching createPlazaFloorTexture
  ctx.fillStyle = '#3a2d24';
  ctx.fillRect(0, 0, size, size);

  const hash01 = (seed: number) => {
    const h = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return h - Math.floor(h);
  };

  const stonePalette = [
    '#b8956d',
    '#a9845e',
    '#9b7b63',
    '#b8624b',
    '#c47b59',
    '#947864',
    '#bc966d',
    '#c9a57b',
  ];

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const pad = 4;

  const drawRoundedStone = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    col: string,
    shadeSeed: number
  ) => {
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

    ctx.fillStyle = col;
    ctx.fill();

    ctx.strokeStyle =
      shadeSeed > 0.5 ? 'rgba(255, 240, 220, 0.14)' : 'rgba(30, 18, 10, 0.2)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  };

  for (let row = 0; row < rows; row++) {
    const stagger = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const wrapCol = ((col % cols) + cols) % cols;
      const rnd = hash01(row * 97 + wrapCol * 31 + 17);
      const rnd2 = hash01(row * 53 + wrapCol * 71 + 41);
      const jitterW = (rnd2 - 0.5) * 4;
      const sx = col * colW + stagger + pad;
      const sy = row * rowH + pad;
      const sw = colW - pad * 2 + jitterW;
      const sh = rowH - pad * 2;
      const stoneCol = stonePalette[Math.floor(rnd * stonePalette.length) % stonePalette.length];
      drawRoundedStone(sx, sy, sw, sh, 8, stoneCol, rnd2);
    }
  }

  // Subtle weathered stone speckles across the entire tile (seamlessly wrapped)
  for (let i = 0; i < 1200; i++) {
    const u = hash01(i * 19.3) * size;
    const v = hash01(i * 43.7) * size;
    const r = 1 + hash01(i * 11.1) * 2.1;
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255, 245, 232, 0.075)' : 'rgba(28, 16, 10, 0.095)';
    ctx.fillRect(u, v, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}



