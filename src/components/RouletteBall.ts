/** Draws the white roulette ball with a soft shadow and specular highlight. */
export function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, cx: number, cy: number) {
  // Shadow cast away from the centre light.
  const dx = x - cx, dy = y - cy;
  const len = Math.hypot(dx, dy) || 1;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.ellipse(x + (dx / len) * r * 0.45, y + (dy / len) * r * 0.45, r * 1.05, r * 0.95, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, '#eef2f6');
  g.addColorStop(1, '#a9b4bf');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.38, r * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
