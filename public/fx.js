import * as THREE from 'three';

// 먼지·별·색종이를 한 번의 그리기 요청으로 처리하는 작은 조각 묶음입니다.
const PRESETS = {
  dust: { count: 6, colors: ['#e5ddc7', '#cfc4a3'], speed: [1.2, 2.8], up: [.6, 1.8], size: .2, life: [.3, .5], gravity: 3, flat: true },
  puff: { count: 1, colors: ['#e5ddc7', '#d6ccb0'], speed: [.2, .8], up: [.5, 1.2], size: .17, life: [.25, .4], gravity: 1, flat: true },
  stars: { count: 12, colors: ['#ffcf54', '#fff3c4', '#ff9b51'], speed: [4, 8.5], up: [2, 6], size: .22, life: [.35, .6], gravity: 14 },
  ring: { count: 12, colors: ['#61dfba', '#eafff7'], speed: [4.5, 6], up: [.8, 1.6], size: .18, life: [.3, .45], gravity: 4, flat: true },
  flag: { count: 20, colors: ['#ffcf54', '#61dfba', '#ff718b', '#598dff'], speed: [1.5, 4.5], up: [6, 10], size: .2, life: [.7, 1.1], gravity: 16 },
  pop: { count: 22, colors: ['#ffffff'], speed: [3, 8], up: [1, 8], size: .26, life: [.45, .8], gravity: 15 },
  spark: { count: 1, colors: ['#fff3c4', '#ffcf54'], speed: [.3, 1.2], up: [.2, 1], size: .15, life: [.2, .35], gravity: 0 },
};
const between = ([lo, hi]) => lo + Math.random() * (hi - lo);

export class Particles {
  constructor(geometry, material, max = 240) {
    this.max = max; this.items = [];
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = false;
    this.mesh.count = 0;
    this.dummy = new THREE.Object3D(); this.color = new THREE.Color();
    this.mesh.setColorAt(0, this.color.set('#ffffff'));
  }

  // scale은 조각 수 배율입니다. 낮은 그래픽 품질이나 먼 상대에게는 줄여서 부릅니다.
  emit(kind, x, y, z, { scale = 1, power = 1, color = null, drift = null } = {}) {
    const preset = PRESETS[kind];
    if (!preset) return;
    const count = Math.max(1, Math.round(preset.count * scale * (.6 + power * .4)));
    for (let i = 0; i < count; i++) {
      if (this.items.length >= this.max) this.items.shift();
      const angle = Math.random() * Math.PI * 2, speed = between(preset.speed) * (.7 + power * .5), life = between(preset.life);
      this.items.push({
        x, y: y + (preset.flat ? .12 : .9), z,
        vx: Math.cos(angle) * speed + (drift?.x || 0), vy: between(preset.up), vz: Math.sin(angle) * speed + (drift?.z || 0),
        life, age: 0, size: preset.size * (.7 + Math.random() * .6), gravity: preset.gravity,
        spin: Math.random() * 6, color: color || preset.colors[Math.floor(Math.random() * preset.colors.length)],
      });
    }
  }

  update(dt) {
    const { items, dummy, mesh } = this;
    let alive = 0;
    for (const item of items) {
      item.age += dt;
      if (item.age >= item.life) continue;
      item.vy -= item.gravity * dt;
      item.x += item.vx * dt; item.y += item.vy * dt; item.z += item.vz * dt;
      const left = 1 - item.age / item.life;
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(item.spin + item.age * 7, item.spin * 2 + item.age * 5, 0);
      dummy.scale.setScalar(item.size * Math.min(1, left * 1.8));
      dummy.updateMatrix();
      mesh.setMatrixAt(alive, dummy.matrix);
      mesh.setColorAt(alive, this.color.set(item.color));
      items[alive++] = item;
    }
    items.length = alive;
    mesh.count = alive;
    if (alive) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
  }
}
