import { hasLineOfSight } from '../core/physics';
import { AABB, MatchState, PlayerState, Vec3 } from '../core/types';
import { getMapLabels } from '../maps/callouts';
import { MapConfig } from '../maps/types';
import { HudElementLayout } from './hudCustomizer';

export class Minimap {
  private radarCanvas: HTMLCanvasElement;
  private radarCtx: CanvasRenderingContext2D;
  private fullOverlay: HTMLElement;
  private fullCanvas: HTMLCanvasElement;
  private fullCtx: CanvasRenderingContext2D;

  private staticCanvas: HTMLCanvasElement;
  private map: MapConfig | null = null;
  private lastShotTimes = new Map<string, number>();
  private fullOpen = false;
  private lastDrawTime = -1;
  private onToggleFull?: (open: boolean) => void;

  constructor(uiRoot: HTMLElement, onToggleFull?: (open: boolean) => void) {
    this.onToggleFull = onToggleFull;

    this.radarCanvas = document.createElement('canvas');
    this.radarCanvas.className = 'minimap-radar hidden';
    this.radarCanvas.width = 148;
    this.radarCanvas.height = 148;
    this.radarCtx = this.radarCanvas.getContext('2d')!;
    this.radarCanvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.toggleFull();
    });

    this.fullOverlay = document.createElement('div');
    this.fullOverlay.className = 'fullmap-overlay hidden';
    this.fullOverlay.innerHTML = `
      <div class="fullmap-card">
        <div class="fullmap-title">ТАКТИЧЕСКАЯ КАРТА <span id="fullmap-name"></span> (M)</div>
        <canvas id="fullmap-canvas" width="520" height="460"></canvas>
      </div>
    `;
    this.fullCanvas = this.fullOverlay.querySelector('#fullmap-canvas')!;
    this.fullCtx = this.fullCanvas.getContext('2d')!;
    this.fullOverlay.addEventListener('pointerdown', () => this.setFullOpen(false));

    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = 360;
    this.staticCanvas.height = 360;

    uiRoot.append(this.radarCanvas, this.fullOverlay);
  }

  public setVisible(visible: boolean): void {
    this.radarCanvas.classList.toggle('hidden', !visible);
    if (!visible) this.setFullOpen(false);
  }

  public applyHudLayout(cfg: HudElementLayout | null): void {
    if (!cfg) {
      this.radarCanvas.style.left = '';
      this.radarCanvas.style.top = '';
      this.radarCanvas.style.right = '';
      this.radarCanvas.style.transform = '';
      this.radarCanvas.style.opacity = '';
      this.radarCanvas.classList.remove('hud-hidden-by-user');
      return;
    }
    this.radarCanvas.style.setProperty('left', `${cfg.xPct}%`, 'important');
    this.radarCanvas.style.setProperty('top', `${cfg.yPct}%`, 'important');
    this.radarCanvas.style.setProperty('right', 'auto', 'important');
    this.radarCanvas.style.setProperty(
      'transform',
      `translate(-50%, -50%) scale(${cfg.scale})`,
      'important'
    );
    this.radarCanvas.style.opacity = String(cfg.opacity);
    this.radarCanvas.classList.toggle('hud-hidden-by-user', !cfg.visible);
  }

  public isFullOpen(): boolean {
    return this.fullOpen;
  }

  public toggleFull(): void {
    this.setFullOpen(!this.fullOpen);
  }

  public setFullOpen(open: boolean): void {
    this.fullOpen = open;
    this.fullOverlay.classList.toggle('hidden', !open);
    this.onToggleFull?.(open);
  }

  public notifyShot(playerId: string, time: number): void {
    this.lastShotTimes.set(playerId, time);
  }

  public setMap(map: MapConfig, colliders: AABB[] = []): void {
    this.map = map;
    this.lastShotTimes.clear();
    const titleSpan = this.fullOverlay.querySelector('#fullmap-name');
    if (titleSpan) titleSpan.textContent = `— ${map.name}`;

    // Pre-render static walls/cover onto offscreen canvas
    const ctx = this.staticCanvas.getContext('2d')!;
    const W = this.staticCanvas.width;
    const H = this.staticCanvas.height;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);

    const b = map.bounds;
    const spanX = b.maxX - b.minX || 1;
    const spanZ = b.maxZ - b.minZ || 1;

    for (const c of colliders) {
      const ch = c.maxY - c.minY;
      // Skip floor slabs and high roofs
      if (c.maxY <= 0.35 || c.minY >= 3.2 || ch < 0.25) continue;
      // Skip full-map ground bounds
      if (c.maxX - c.minX > spanX * 0.85 && c.maxZ - c.minZ > spanZ * 0.85) continue;

      const x = ((c.minX - b.minX) / spanX) * W;
      const y = ((c.minZ - b.minZ) / spanZ) * H;
      const w = ((c.maxX - c.minX) / spanX) * W;
      const h = ((c.maxZ - c.minZ) / spanZ) * H;

      ctx.fillStyle =
        ch >= 3.0 ? '#475569' : ch >= 1.8 ? '#334155' : '#1e293b';
      ctx.fillRect(x, y, Math.max(1, w), Math.max(1, h));
    }

    // Draw keypoint callout labels onto static minimap canvas
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lbl of getMapLabels(map.id)) {
      const lx = ((lbl.x - b.minX) / spanX) * W;
      const ly = ((lbl.z - b.minZ) / spanZ) * H;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      const tw = ctx.measureText(lbl.text).width + 8;
      ctx.fillRect(lx - tw / 2, ly - 9, tw, 18);
      ctx.fillStyle = lbl.color ?? '#e2e8f0';
      ctx.fillText(lbl.text, lx, ly + 1);
    }
  }

  private worldToCanvas(
    pos: Vec3,
    W: number,
    H: number
  ): { x: number; y: number } {
    if (!this.map) return { x: W / 2, y: H / 2 };
    const b = this.map.bounds;
    return {
      x: ((pos.x - b.minX) / (b.maxX - b.minX)) * W,
      y: ((pos.z - b.minZ) / (b.maxZ - b.minZ)) * H,
    };
  }

  public update(
    match: MatchState,
    players: PlayerState[],
    local: PlayerState | undefined,
    colliders: AABB[],
    elapsedTime: number
  ): void {
    if (!this.map || !local) return;
    if (
      !this.fullOpen &&
      this.lastDrawTime >= 0 &&
      elapsedTime >= this.lastDrawTime &&
      elapsedTime - this.lastDrawTime < 0.08
    ) {
      return;
    }
    this.lastDrawTime = elapsedTime;

    // Draw small radar
    this.drawMapView(this.radarCtx, 148, 148, match, players, local, colliders, elapsedTime, false);

    // Draw full map if open
    if (this.fullOpen) {
      this.drawMapView(
        this.fullCtx,
        this.fullCanvas.width,
        this.fullCanvas.height,
        match,
        players,
        local,
        colliders,
        elapsedTime,
        true
      );
    }
  }

  private drawMapView(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    match: MatchState,
    players: PlayerState[],
    local: PlayerState,
    colliders: AABB[],
    elapsedTime: number,
    isFull: boolean
  ): void {
    if (!this.map) return;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.staticCanvas, 0, 0, W, H);

    // Bomb sites A / B (ONLY in Bomb mode)
    if (match.mode === 'bomb') {
      for (const site of this.map.bombSites) {
        const pt = this.worldToCanvas(site.position, W, H);
        ctx.fillStyle =
          site.id === 'A' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isFull ? 18 : 9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = site.id === 'A' ? '#fbbf24' : '#38bdf8';
        ctx.font = `bold ${isFull ? 16 : 10}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(site.id, pt.x, pt.y);
      }
    }

    // Zone labels on full map
    if (isFull) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      const drawLabel = (text: string, wx: number, wz: number) => {
        const p = this.worldToCanvas({ x: wx, y: 0, z: wz }, W, H);
        ctx.fillText(text, p.x, p.y);
      };
      const b = this.map.bounds;
      drawLabel('Спавн CT', 0, b.maxZ - 5);
      drawLabel('Спавн T', 0, b.minZ + 5);
      drawLabel('Мид', 0, 0);
      if (this.map.id === 'corridor_district' || this.map.id === 'sand_citadel') {
        drawLabel('Лонг A', b.minX + 14, -12);
        drawLabel('Апартаменты B', b.maxX - 14, -12);
      }
    }

    // C4 icon (dropped or planted)
    if (
      match.mode === 'bomb' &&
      (match.bomb.status === 'dropped' || match.bomb.status === 'planted') &&
      match.bomb.position
    ) {
      const bp = this.worldToCanvas(match.bomb.position, W, H);
      const blink =
        match.bomb.status === 'planted' && Math.floor(elapsedTime * 4) % 2 === 0;
      ctx.fillStyle = blink ? '#ffffff' : '#ef4444';
      ctx.fillRect(bp.x - 4, bp.y - 4, 8, 8);
    }

    const localEye = { x: local.position.x, y: local.position.y + 1.5, z: local.position.z };

    // Players
    for (const p of players) {
      if (!p.alive) continue;
      const isAlly = match.mode !== 'gungame' && p.team === local.team;
      const pt = this.worldToCanvas(p.position, W, H);

      if (p.id === local.id) {
        // Vision cone
        ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        const dirAngle = -p.yaw - Math.PI / 2;
        ctx.arc(pt.x, pt.y, isFull ? 36 : 20, dirAngle - 0.5, dirAngle + 0.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isFull ? 6 : 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (isAlly) {
        ctx.fillStyle = p.hasBomb ? '#f59e0b' : p.team === 'blue' ? '#38bdf8' : '#fb923c';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isFull ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Enemy spotted if visible or recently fired
        const recentlyFired =
          elapsedTime - (this.lastShotTimes.get(p.id) ?? -10) < 2.0;
        const pEye = { x: p.position.x, y: p.position.y + 1.5, z: p.position.z };
        const spotted = recentlyFired || hasLineOfSight(localEye, pEye, colliders);
        if (spotted) {
          ctx.fillStyle = p.team === 'zombie' ? '#4ade80' : '#ef4444';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, isFull ? 5 : 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}
