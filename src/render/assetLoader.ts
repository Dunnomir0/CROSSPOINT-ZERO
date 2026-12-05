import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

class AssetLoader {
  private loadingManager = new THREE.LoadingManager();
  private gltfLoader = new GLTFLoader(this.loadingManager);
  private texLoader = new THREE.TextureLoader(this.loadingManager);
  private gltfCache = new Map<string, Promise<THREE.Group>>();
  private texCache = new Map<string, THREE.Texture>();

  public loadGLTF(url: string): Promise<THREE.Group> {
    let cached = this.gltfCache.get(url);
    if (!cached) {
      cached = new Promise<THREE.Group>((resolve, reject) => {
        this.gltfLoader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          (err) => reject(err)
        );
      });
      this.gltfCache.set(url, cached);
    }
    return cached;
  }

  public loadTexture(
    url: string,
    isColor: boolean,
    anisotropy = 4
  ): THREE.Texture {
    const key = `${url}:${isColor}:${anisotropy}`;
    let tex = this.texCache.get(key);
    if (!tex) {
      tex = this.texLoader.load(url, (loaded) => {
        loaded.needsUpdate = true;
      });
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = anisotropy;
      if (isColor) {
        tex.colorSpace = THREE.SRGBColorSpace;
      }
      this.texCache.set(key, tex);
    }
    return tex;
  }

  public clearCache(): void {
    for (const tex of this.texCache.values()) {
      tex.dispose();
    }
    this.texCache.clear();
    this.gltfCache.clear();
  }
}

export const assets = new AssetLoader();
