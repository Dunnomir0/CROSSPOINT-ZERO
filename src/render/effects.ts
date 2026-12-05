import * as THREE from 'three';
import { Vec3 } from '../core/types';

interface PooledTracer {
  line: THREE.Line;
  posAttr: THREE.BufferAttribute;
  active: boolean;
  life: number;
  maxLife: number;
}

interface PooledParticle {
  mesh: THREE.Mesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface PooledFireball {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
  maxScale: number;
}

/**
 * Zero-allocation object-pooled particle, tracer, shell, and explosion manager.
 */
export class EffectsManager {
  private tracers: PooledTracer[] = [];
  private particles: PooledParticle[] = [];
  private fireballs: PooledFireball[] = [];

  private particleGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private shellGeo = new THREE.BoxGeometry(0.03, 0.03, 0.07);
  private fireballGeo = new THREE.SphereGeometry(0.6, 8, 8);

  private tracerMat = new THREE.LineBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.75,
  });
  private shellMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  private dustMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  private hitMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  private smokeMat = new THREE.MeshBasicMaterial({
    color: 0x334155,
    transparent: true,
    opacity: 0.7,
  });
  private fireballMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.85,
  });

  private particleMultiplier = 0.65;

  constructor(scene: THREE.Scene) {
    // Pre-allocate 24 tracers
    for (let i = 0; i < 24; i++) {
      const arr = new Float32Array(6);
      const geom = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(arr, 3);
      geom.setAttribute('position', posAttr);
      const line = new THREE.Line(geom, this.tracerMat);
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      this.tracers.push({ line, posAttr, active: false, life: 0, maxLife: 0.075 });
    }

    // Pre-allocate 64 particles/shells
    for (let i = 0; i < 64; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, this.sparkMat);
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      scene.add(mesh);
      this.particles.push({
        mesh,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
      });
    }

    // Pre-allocate 4 fireballs
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(this.fireballGeo, this.fireballMat);
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      scene.add(mesh);
      this.fireballs.push({ mesh, active: false, life: 0, maxLife: 0.32, maxScale: 4.5 });
    }
  }

  public setParticleMultiplier(mult: number): void {
    this.particleMultiplier = mult;
  }

  private acquireParticle(): PooledParticle | null {
    for (let i = 0; i < this.particles.length; i++) {
      if (!this.particles[i].active) return this.particles[i];
    }
    return null;
  }

  public spawnTracer(start: Vec3, end: Vec3): void {
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) {
        const arr = t.posAttr.array as Float32Array;
        arr[0] = start.x;
        arr[1] = start.y;
        arr[2] = start.z;
        arr[3] = end.x;
        arr[4] = end.y;
        arr[5] = end.z;
        t.posAttr.needsUpdate = true;
        t.line.visible = true;
        t.active = true;
        t.life = 0.07;
        t.maxLife = 0.07;
        return;
      }
    }
  }

  public spawnImpact(point: Vec3, normal: Vec3, isPlayerHit: boolean): void {
    const baseCount = isPlayerHit ? 6 : 4;
    const count = Math.max(1, Math.round(baseCount * this.particleMultiplier));

    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      if (!p) break;
      p.mesh.geometry = this.particleGeo;
      p.mesh.material = isPlayerHit
        ? this.hitMat
        : i % 2 === 0
          ? this.sparkMat
          : this.dustMat;
      p.mesh.position.set(point.x, point.y, point.z);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      p.active = true;

      const speed = 2.5 + Math.random() * 4.0;
      p.vx = normal.x * speed + (Math.random() - 0.5) * 3.2;
      p.vy = normal.y * speed + Math.random() * 2.5;
      p.vz = normal.z * speed + (Math.random() - 0.5) * 3.2;
      p.life = 0.28 + Math.random() * 0.14;
      p.maxLife = 0.42;
    }
  }

  public spawnShell(origin: Vec3, rightDir: Vec3): void {
    if (this.particleMultiplier < 0.5) return;
    const p = this.acquireParticle();
    if (!p) return;

    p.mesh.geometry = this.shellGeo;
    p.mesh.material = this.shellMat;
    p.mesh.position.set(origin.x, origin.y - 0.08, origin.z);
    p.mesh.scale.setScalar(1);
    p.mesh.visible = true;
    p.active = true;

    const speed = 1.8 + Math.random() * 1.2;
    p.vx = rightDir.x * speed + (Math.random() - 0.5) * 0.5;
    p.vy = 2.2 + Math.random() * 1.0;
    p.vz = rightDir.z * speed + (Math.random() - 0.5) * 0.5;
    p.life = 0.42;
    p.maxLife = 0.42;
  }

  public spawnExplosion(point: Vec3): void {
    const count = Math.max(6, Math.round(18 * this.particleMultiplier));
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      if (!p) break;
      p.mesh.geometry = this.particleGeo;
      p.mesh.material =
        i % 3 === 0 ? this.smokeMat : i % 2 === 0 ? this.sparkMat : this.hitMat;
      p.mesh.position.set(point.x, point.y + 0.1, point.z);
      p.mesh.scale.setScalar(i % 3 === 0 ? 3.2 : 1.8);
      p.mesh.visible = true;
      p.active = true;

      const angle = Math.random() * Math.PI * 2;
      const speed = 4 + Math.random() * 8;
      p.vx = Math.cos(angle) * speed;
      p.vy = 3 + Math.random() * 7.5;
      p.vz = Math.sin(angle) * speed;
      p.life = 0.5 + Math.random() * 0.35;
      p.maxLife = 0.85;
    }

    for (let i = 0; i < this.fireballs.length; i++) {
      const f = this.fireballs[i];
      if (!f.active) {
        f.mesh.position.set(point.x, point.y + 0.3, point.z);
        f.mesh.scale.setScalar(0.5);
        f.mesh.visible = true;
        f.active = true;
        f.life = 0.32;
        f.maxLife = 0.32;
        f.maxScale = 4.5;
        break;
      }
    }
  }

  public spawnC4Explosion(point: Vec3): void {
    const count = Math.max(12, Math.round(32 * this.particleMultiplier));
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      if (!p) break;
      p.mesh.geometry = this.particleGeo;
      p.mesh.material =
        i % 2 === 0 ? this.smokeMat : i % 3 === 0 ? this.sparkMat : this.hitMat;
      p.mesh.position.set(point.x, point.y + 0.2, point.z);
      p.mesh.scale.setScalar(i % 2 === 0 ? 5.5 : 2.8);
      p.mesh.visible = true;
      p.active = true;

      const angle = Math.random() * Math.PI * 2;
      const speed = 6 + Math.random() * 14;
      p.vx = Math.cos(angle) * speed;
      p.vy = 5 + Math.random() * 12;
      p.vz = Math.sin(angle) * speed;
      p.life = 0.85 + Math.random() * 0.5;
      p.maxLife = 1.35;
    }

    for (let i = 0; i < this.fireballs.length; i++) {
      const f = this.fireballs[i];
      if (!f.active) {
        f.mesh.position.set(point.x, point.y + 0.5, point.z);
        f.mesh.scale.setScalar(1.0);
        f.mesh.visible = true;
        f.active = true;
        f.life = 0.65;
        f.maxLife = 0.65;
        f.maxScale = 9.0;
        break;
      }
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.line.visible = false;
      }
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
    }

    for (let i = 0; i < this.fireballs.length; i++) {
      const f = this.fireballs[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      const prog = 1 - f.life / f.maxLife;
      f.mesh.scale.setScalar(0.5 + prog * f.maxScale);
    }
  }
}
