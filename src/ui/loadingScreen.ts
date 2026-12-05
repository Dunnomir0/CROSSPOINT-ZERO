export class LoadingScreen {
  private root: HTMLElement;
  private barFill: HTMLElement;
  private pctEl: HTMLElement;
  private stageEl: HTMLElement;
  private mapNameEl: HTMLElement;

  constructor(uiRoot: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'loading-overlay hidden';
    this.root.innerHTML = `
      <div class="loading-splash-bg" style="background-image:url('./assets/crosspoint-zero-splash.jpg')"></div>
      <div class="loading-card">
        <div class="loading-title">CROSSPOINT:ZERO</div>
        <div class="loading-map" id="load-map-name">Загрузка карты...</div>
        <div class="loading-track">
          <div class="loading-fill" id="load-fill"></div>
        </div>
        <div class="loading-meta">
          <span id="load-stage">Подготовка...</span>
          <span id="load-pct">0%</span>
        </div>
      </div>
    `;
    uiRoot.appendChild(this.root);

    this.barFill = this.root.querySelector('#load-fill')!;
    this.pctEl = this.root.querySelector('#load-pct')!;
    this.stageEl = this.root.querySelector('#load-stage')!;
    this.mapNameEl = this.root.querySelector('#load-map-name')!;
  }

  public show(mapName: string): void {
    this.mapNameEl.textContent = mapName;
    this.setProgress(0, 'Загрузка текстур...');
    this.root.classList.remove('hidden');
  }

  public setProgress(pct: number, stage: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    this.barFill.style.width = `${clamped}%`;
    this.pctEl.textContent = `${clamped}%`;
    this.stageEl.textContent = stage;
  }

  public hide(): void {
    this.root.classList.add('hidden');
  }
}
