import * as THREE from 'three';
import { BotAIState, BotDebugInfo } from '../ai/botController';
import { GRAPHICS_PRESETS } from '../config/game';
import { SkinId } from '../config/skins';
import { WEAPONS } from '../config/weapons';
import {
  getLookDirection,
  getPlayerEyeHeight,
  getPlayerEyePosition,
} from '../core/physics';
import {
  BombState,
  GameSettings,
  GrenadeEntity,
  MatchPhase,
  PlayerState,
} from '../core/types';
import { MapConfig } from '../maps/types';
import { CharacterRenderer } from './characterRenderer';
import { EffectsManager } from './effects';
import { LoadedGLBMap, loadGLBMap } from './glbMapLoader';
import { WeaponViewModel } from './weaponViewModel';

const CLOUD_DUMMY = new THREE.Object3D();

export class SceneRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly characters: CharacterRenderer;
  public readonly weaponView: WeaponViewModel;
  public readonly effects: EffectsManager;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private mapGroup: THREE.Group | null = null;
  private skyDome: THREE.Mesh | null = null;
  private cloudGroup: THREE.Group | null = null;
  private bombMesh: THREE.Group;
  private bombLedMesh: THREE.Mesh;
  private bombBlinkTimer = 0;
  private shadowFrame = 0;
  private shakeIntensity = 0;
  private grenadeMeshes = new Map<number, THREE.Mesh>();
  private grenadeGeo = new THREE.BoxGeometry(0.2, 0.24, 0.2);
  private grenadeMat = new THREE.MeshLambertMaterial({ color: 0x15803d });
  private currentMap: MapConfig | null = null;
  private baseFov = 75;
  private currentFov = 75;
  private currentEyeHeight = 1.56;
  private flyoverAngle = 0;
  private aiDebugGroup = new THREE.Group();
  private aiLabelTextures = new Map<BotAIState, THREE.CanvasTexture>();
  private aiLineMaterials = new Map<BotAIState, THREE.LineBasicMaterial>();

  constructor(canvas: HTMLCanvasElement, settings: GameSettings) {
    const preset = GRAPHICS_PRESETS[settings.graphicsQuality];

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: preset.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, settings.pixelRatioCap)
    );
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x93c5fd);
    this.scene.fog = new THREE.Fog(0x93c5fd, 45, 130);

    this.baseFov = settings.fov;
    this.currentFov = settings.fov;
    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      window.innerWidth / window.innerHeight,
      0.08,
      280
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.05);
    this.sunLight.position.set(28, 46, 24);
    this.sunLight.castShadow = settings.shadows;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 130;
    const d = 50;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);

    this.weaponView = new WeaponViewModel();
    this.camera.add(this.weaponView.container);
    this.scene.add(this.aiDebugGroup);

    // Planted/dropped C4 3D model
    this.bombMesh = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.16, 0.3),
      new THREE.MeshLambertMaterial({ color: 0x78716c })
    );
    this.bombLedMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.06, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    this.bombLedMesh.position.set(0.08, 0.1, 0);
    this.bombMesh.add(body, this.bombLedMesh);
    this.bombMesh.visible = false;
    this.scene.add(this.bombMesh);

    this.characters = new CharacterRenderer(this.scene);
    this.effects = new EffectsManager(this.scene);
    this.effects.setParticleMultiplier(preset.particlesMultiplier);

    window.addEventListener('resize', this.handleResize);
  }

  private disposeMapGroup(group: THREE.Group): void {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const m of mats) {
          if (m) m.dispose();
        }
      }
    });
  }

  private applyMapLighting(map: MapConfig): void {
    const l = map.lighting;
    this.scene.background = new THREE.Color(l.skyColor);
    this.scene.fog = new THREE.Fog(l.fogColor, l.fogNear, l.fogFar);
    this.sunLight.color.setHex(l.sunColor);
    this.sunLight.intensity = l.sunIntensity;
    this.sunLight.position.set(l.sunPosition.x, l.sunPosition.y, l.sunPosition.z);
    this.hemiLight.color.setHex(l.hemiSkyColor);
    this.hemiLight.groundColor.setHex(l.hemiGroundColor);
    this.hemiLight.intensity = l.hemiIntensity;
  }

  public async loadMapAsync(
    map: MapConfig,
    onProgress?: (pct: number, stage: string) => void
  ): Promise<LoadedGLBMap> {
    this.currentMap = map;
    if (this.mapGroup) {
      this.scene.remove(this.mapGroup);
      this.disposeMapGroup(this.mapGroup);
      this.mapGroup = null;
    }

    this.applyMapLighting(map);
    const loaded = await loadGLBMap(map, onProgress);
    this.mapGroup = loaded.group;
    this.skyDome = loaded.skyDome;
    this.cloudGroup = loaded.cloudGroup;
    this.scene.add(this.mapGroup);

    onProgress?.(95, 'Компиляция шейдеров...');
    this.renderer.compile(this.scene, this.camera);
    onProgress?.(100, 'Готово!');
    return loaded;
  }

  public applySettings(settings: GameSettings): void {
    const preset = GRAPHICS_PRESETS[settings.graphicsQuality];
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, settings.pixelRatioCap)
    );
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.sunLight.castShadow = settings.shadows;
    const targetShadowSize = settings.graphicsQuality === 'high' ? 1024 : 512;
    if (this.sunLight.shadow.mapSize.x !== targetShadowSize) {
      this.sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.effects.setParticleMultiplier(preset.particlesMultiplier);
    this.baseFov = settings.fov;
    this.weaponView.setSkin(settings.selectedSkin as SkinId, settings.weaponSkins);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public triggerShake(intensity: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  public render(
    phase: MatchPhase,
    players: PlayerState[],
    localPlayer: PlayerState | undefined,
    bomb: BombState,
    grenades: GrenadeEntity[],
    dt: number,
    spectateTarget?: PlayerState,
    elapsedTime = 0
  ): void {
    if (phase === 'menu' && this.currentMap) {
      this.weaponView.container.visible = false;
      this.bombMesh.visible = false;
      this.characters.sync([], '');
      this.flyoverAngle += dt * 0.16;
      const pc = this.currentMap.previewCamera;
      const cx = pc.center.x + Math.cos(this.flyoverAngle) * pc.radius;
      const cz = pc.center.z + Math.sin(this.flyoverAngle) * pc.radius;
      this.camera.position.set(cx, pc.height, cz);
      this.camera.lookAt(pc.center.x, pc.center.y, pc.center.z);
      if (Math.abs(this.camera.fov - this.baseFov) > 0.1) {
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.characters.sync(
      players,
      localPlayer && !localPlayer.alive ? '' : (localPlayer?.id ?? ''),
      elapsedTime,
      spectateTarget?.id ?? null,
      !this.sunLight.castShadow
    );
    this.effects.update(dt);
    this.syncGrenades(grenades);

    if ((bomb.status === 'planted' || bomb.status === 'dropped') && bomb.position) {
      this.bombMesh.visible = true;
      this.bombMesh.position.set(
        bomb.position.x,
        bomb.position.y + 0.09,
        bomb.position.z
      );
      if (bomb.status === 'planted') {
        const interval =
          bomb.fuseRemaining <= 2
            ? 0.08
            : bomb.fuseRemaining <= 5
              ? 0.16
              : bomb.fuseRemaining <= 10
                ? 0.35
                : 0.9;
        this.bombBlinkTimer = (this.bombBlinkTimer + dt) % interval;
        this.bombLedMesh.visible = this.bombBlinkTimer < interval * 0.45;
      } else {
        this.bombLedMesh.visible = true;
      }
    } else {
      this.bombMesh.visible = false;
    }

    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.4);
    }

    if (localPlayer) {
      if (localPlayer.alive) {
        const targetEyeH = getPlayerEyeHeight(localPlayer.crouching);
        this.currentEyeHeight +=
          (targetEyeH - this.currentEyeHeight) * Math.min(1, dt * 14);
        const sx = (Math.random() - 0.5) * this.shakeIntensity * 0.35;
        const sy = (Math.random() - 0.5) * this.shakeIntensity * 0.35;
        this.camera.position.set(
          localPlayer.position.x + sx,
          localPlayer.position.y + this.currentEyeHeight + sy,
          localPlayer.position.z
        );
        this.camera.rotation.y = localPlayer.yaw + sx * 0.08;
        this.camera.rotation.x = Math.max(
          -Math.PI * 0.48,
          Math.min(
            Math.PI * 0.48,
            localPlayer.pitch + localPlayer.recoilPitch + sy * 0.08
          )
        );
      } else if (spectateTarget && spectateTarget.alive) {
        const eye = getPlayerEyePosition(spectateTarget);
        const dir = getLookDirection(spectateTarget.yaw, spectateTarget.pitch * 0.4);
        const targetX = eye.x - dir.x * 2.5;
        const targetY = eye.y + 0.55 - dir.y * 1.2;
        const targetZ = eye.z - dir.z * 2.5;
        const lerp = Math.min(1, dt * 10);
        this.camera.position.x += (targetX - this.camera.position.x) * lerp;
        this.camera.position.y += (targetY - this.camera.position.y) * lerp;
        this.camera.position.z += (targetZ - this.camera.position.z) * lerp;
        this.camera.lookAt(eye.x + dir.x * 4, eye.y, eye.z + dir.z * 4);
      } else {
        this.camera.position.set(
          localPlayer.position.x,
          localPlayer.position.y + 2.4,
          localPlayer.position.z
        );
        this.camera.rotation.x = -0.35;
      }

      const wCfg = WEAPONS[localPlayer.activeWeapon];
      const targetFov =
        localPlayer.aiming && wCfg.zoomFov > 0 ? wCfg.zoomFov : this.baseFov;
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 14);
      if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }

      const hideForScope = localPlayer.aiming && wCfg.hasScopeOverlay;
      this.weaponView.update(localPlayer, dt, hideForScope);
    }

    // Keep skybox centered on camera (no rotation!) and slowly drift voxel clouds
    if (this.skyDome) {
      this.skyDome.position.copy(this.camera.position);
    }
    if (this.cloudGroup) {
      const inst = this.cloudGroup.children[0] as THREE.InstancedMesh | undefined;
      const cloudData = inst?.userData?.cloudData as
        | Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }>
        | undefined;
      if (inst && cloudData) {
        const dx = dt * 1.4;
        for (let i = 0; i < cloudData.length; i++) {
          const d = cloudData[i];
          d.x += dx;
          if (d.x > 115) d.x = -115;
          CLOUD_DUMMY.position.set(d.x, d.y, d.z);
          CLOUD_DUMMY.scale.set(d.sx, d.sy, d.sz);
          CLOUD_DUMMY.updateMatrix();
          inst.setMatrixAt(i, CLOUD_DUMMY.matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
      }
    }

    if (this.renderer.shadowMap.enabled) {
      this.shadowFrame = (this.shadowFrame + 1) % 3;
      if (this.shadowFrame === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  private syncGrenades(grenades: GrenadeEntity[]): void {
    const active = new Set<number>();
    for (const g of grenades) {
      active.add(g.id);
      let mesh = this.grenadeMeshes.get(g.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.grenadeGeo, this.grenadeMat);
        this.grenadeMeshes.set(g.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(g.position.x, g.position.y, g.position.z);
      mesh.rotation.x += 0.15;
      mesh.rotation.z += 0.12;
    }
    for (const [id, mesh] of this.grenadeMeshes.entries()) {
      if (!active.has(id)) {
        this.scene.remove(mesh);
        this.grenadeMeshes.delete(id);
      }
    }
  }

  public updateAIDebug(enabled: boolean, bots: BotDebugInfo[]): void {
    while (this.aiDebugGroup.children.length > 0) {
      const child = this.aiDebugGroup.children.pop()!;
      if (child instanceof THREE.Line) {
        child.geometry.dispose();
      }
    }
    this.aiDebugGroup.visible = enabled;
    if (!enabled) return;

    const colors: Record<BotAIState, { hex: number; css: string }> = {
      PATROL: { hex: 0x22c55e, css: '#22c55e' },
      ENGAGE: { hex: 0xef4444, css: '#ef4444' },
      COVER: { hex: 0xf59e0b, css: '#f59e0b' },
    };

    const getLabelTex = (state: BotAIState): THREE.CanvasTexture => {
      let tex = this.aiLabelTextures.get(state);
      if (!tex) {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 44;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(0, 0, 160, 44);
        ctx.strokeStyle = colors[state].css;
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, 156, 40);
        ctx.fillStyle = colors[state].css;
        ctx.font = 'bold 22px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(state, 80, 23);
        tex = new THREE.CanvasTexture(canvas);
        this.aiLabelTextures.set(state, tex);
      }
      return tex;
    };

    const getLineMat = (state: BotAIState): THREE.LineBasicMaterial => {
      let mat = this.aiLineMaterials.get(state);
      if (!mat) {
        mat = new THREE.LineBasicMaterial({ color: colors[state].hex });
        this.aiLineMaterials.set(state, mat);
      }
      return mat;
    };

    for (const bot of bots) {
      const spriteMat = new THREE.SpriteMaterial({
        map: getLabelTex(bot.state),
        depthTest: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.set(bot.position.x, bot.position.y + 2.35, bot.position.z);
      sprite.scale.set(1.25, 0.35, 1);
      this.aiDebugGroup.add(sprite);

      if (bot.path.length > 0) {
        const pts: THREE.Vector3[] = [
          new THREE.Vector3(bot.position.x, bot.position.y + 0.18, bot.position.z),
        ];
        for (const p of bot.path) {
          pts.push(new THREE.Vector3(p.x, bot.position.y + 0.18, p.z));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(geo, getLineMat(bot.state));
        this.aiDebugGroup.add(line);
      }
    }
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.characters.dispose();
    this.renderer.dispose();
  }
}
