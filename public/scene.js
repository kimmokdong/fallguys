import * as THREE from 'three';
import {
  createCourse, MAPS, SIGNALS, fanGust, obstaclePose, platformTiming, platformPose, platformTurn, overHole, supportAt, conveyorVelocity,
  beltReversal, BELT_COOLDOWN, floodLevel, jellyBallState, ballInYard, turnDoorState, DOOR_LOCKOUT,
  sprinklerReach, SPRINKLER_LEAD, raftState, logWavePose, logWaveTilt,
} from './world.js';
import { CHARACTERS, COLORS, TEAMS } from './catalog.js';
import { AutoGraphics, GRAPHICS_LEVELS, renderPixelRatio } from './graphics.js';
import { Particles } from './fx.js';
import { playerEvents, rushFactor, Shake } from './juice.js';
import { mutatorScale } from './mutators.js';

const WHITE = '#d9d2bc', INK = '#293b32', GOLD = '#c5a15a';
const CAMP = { floor: '#638364', wood: '#785b40', edge: '#344839', trim: '#bba477', hazard: '#b85c37', helper: '#c5a15a', trees: '#3c654e' };

export const layerFaded=(mapId,layerY,playerY)=>mapId==='triple-drop' && playerY!=null && layerY>playerY+2;

const BALL_PREDICTION = .25, BALL_BLEND = .16;

function ballPositionAt(sample, time) {
  const age = THREE.MathUtils.clamp(time - sample.time, 0, BALL_PREDICTION);
  const correction = 1 - THREE.MathUtils.smoothstep(age, 0, BALL_BLEND);
  return {
    x: sample.x + sample.vx * age + sample.correctionX * correction,
    z: sample.z + sample.vz * age + sample.correctionZ * correction,
  };
}

// 동일한 형태와 재질을 공유하여 30명이 함께 있어도 모델 비용을 줄인다.
export class GameScene {
  constructor(canvas) {
    this.canvas = canvas;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
    } catch (error) {
      throw new Error('3D 화면을 시작할 수 없습니다. 브라우저의 하드웨어 가속을 켜거나 최신 Chrome / Edge에서 열어 주세요.', { cause: error });
    }
    this.graphics = new AutoGraphics();
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 280);
    this.materials = new Map(); this.fadedMaterials = new Map();
    this.portraits = new Map();
    this.geometries = {
      sphere: new THREE.SphereGeometry(1, 16, 12),
      capsule: new THREE.CapsuleGeometry(0.63, 0.72, 4, 12),
      box: new THREE.BoxGeometry(1, 1, 1),
      cylinder: new THREE.CylinderGeometry(1, 1, 1, 24),
      cone: new THREE.ConeGeometry(1, 1, 12),
      torus: new THREE.TorusGeometry(1, 0.1, 6, 36),
    };
    this.lowGeometries = {
      sphere: new THREE.SphereGeometry(1, 8, 6), capsule: new THREE.CapsuleGeometry(.63, .72, 2, 8),
      cylinder: new THREE.CylinderGeometry(1, 1, 1, 12), cone: new THREE.ConeGeometry(1, 1, 8),
      torus: new THREE.TorusGeometry(1, .1, 4, 16),
    };
    this.geometries.shadow = new THREE.CircleGeometry(.76, 20);
    this.geometries.teamRing = new THREE.RingGeometry(1.15, 1.55, 32).rotateX(-Math.PI / 2);
    this.teamMaterials = TEAMS.map(t => new THREE.MeshBasicMaterial({ color: t.hex, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    const arrow = new THREE.Shape();
    arrow.moveTo(0, -.85); arrow.lineTo(.6, -.15); arrow.lineTo(.22, -.15); arrow.lineTo(.22, .7);
    arrow.lineTo(-.22, .7); arrow.lineTo(-.22, -.15); arrow.lineTo(-.6, -.15); arrow.closePath();
    this.geometries.arrow = new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2);
    this.beltMatrix = new THREE.Object3D();
    this.contactMaterial = new THREE.MeshBasicMaterial({color: INK, transparent: true, opacity: .24, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1});
    this.desiredCamera = new THREE.Vector3();
    // 타격감 연출: 흔들림은 따라가는 위치(cameraBase)에 더하기만 해서 누적되지 않습니다.
    this.cameraBase = new THREE.Vector3();
    this.shake = new Shake();
    this.fxMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.rush = 0; this.hitStopUntil = 0; this.calm = false;
    this.scene.add(new THREE.HemisphereLight('#dce5da', '#55605b', 1.6));
    this.sun = new THREE.DirectionalLight('#f0dfc3', 2.25);
    this.sun.position.set(-12, 24, 13);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -25, right: 25, top: 30, bottom: -25, near: 1, far: 85 });
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    const fill = new THREE.DirectionalLight('#abc5cc', 0.55);
    fill.position.set(10, 8, -8);
    this.scene.add(fill);
    this.content = new THREE.Group();
    this.scene.add(this.content);
    this.roster = [];
    this.players = new Map();
    this.characterId = CHARACTERS[0].id;
    this.colorId = COLORS[0].id;
    this.lastFrame = performance.now();
    this.stateTime = 0;
    this.stateReceived = performance.now();
    this.previewCharacters = [];
    this.decorations = [];
    this.active = true;
    this.inView = true;
    this.animate = this.animate.bind(this);
    this.onVisibility = () => this.syncAnimation();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.intersectionObserver = new IntersectionObserver(([entry]) => { this.inView = entry.isIntersecting; this.syncAnimation(); });
    this.intersectionObserver.observe(canvas);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.setMode('preview');
    this.syncAnimation();
  }

  material(color, options = {}) {
    if (color === '#ecf4fc') color = '#cbd0c5';
    if (this.paintingCourse && typeof color === 'string') {
      const rgb = new THREE.Color(color);
      if (Math.min(rgb.r, rgb.g, rgb.b) > 0.67) color = CAMP.trim;
    }
    const key = color + JSON.stringify(options);
    if (!this.materials.has(key)) this.materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...options }));
    return this.materials.get(key);
  }

  // 위층에 남은 발판과 사람은 보이되 아래층을 가리지 않도록, 공유 재질 대신 반투명 복제본을 끼웁니다.
  fadeLayer(group, faded) {
    group.userData.faded = faded;
    group.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (faded) {
        const solid = mesh.material;
        if (!this.fadedMaterials.has(solid)) this.fadedMaterials.set(solid, Object.assign(solid.clone(), { transparent: true, opacity: .25, depthWrite: false }));
        mesh.userData.solid = { material: solid, castShadow: mesh.castShadow };
        mesh.material = this.fadedMaterials.get(solid); mesh.castShadow = false;
      } else if (mesh.userData.solid) {
        mesh.material = mesh.userData.solid.material; mesh.castShadow = mesh.userData.solid.castShadow; mesh.userData.solid = null;
      }
    });
  }

  mesh(parent, shape, color, position, scale, options = {}) {
    const mesh = new THREE.Mesh(this.geometries[shape], this.material(color, options));
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    mesh.castShadow = Math.min(...scale) >= .16 && !options.transparent;
    mesh.userData.shape = shape;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  sphere(parent, color, position, scale) { return this.mesh(parent, 'sphere', color, position, scale); }
  box(parent, color, position, scale) { return this.mesh(parent, 'box', color, position, scale); }

  ring(parent, color, position, scale, horizontal = false) {
    const ring = this.mesh(parent, 'torus', color, position, scale);
    if (horizontal) ring.rotation.x = Math.PI / 2;
    return ring;
  }

  // 팔·다리처럼 움직이는 부품은 남기고 같은 부모 안의 고정 부품만 묶습니다.
  batchLocalMeshes(parent, moving = []) {
    const buckets = new Map();
    for (const mesh of parent.children) {
      if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material.transparent || moving.includes(mesh)) continue;
      const key = [mesh.geometry.uuid, mesh.material.uuid, mesh.castShadow, mesh.receiveShadow].join(':');
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(mesh);
    }
    for (const meshes of buckets.values()) {
      if (meshes.length < 2) continue;
      const first = meshes[0], batch = new THREE.InstancedMesh(first.geometry, first.material, meshes.length);
      batch.castShadow = first.castShadow; batch.receiveShadow = first.receiveShadow;
      batch.userData.shape = first.userData.shape;
      meshes.forEach((mesh, i) => { mesh.updateMatrix(); batch.setMatrixAt(i, mesh.matrix); mesh.removeFromParent(); });
      batch.computeBoundingSphere(); parent.add(batch);
    }
  }

  avatar(characterId, colorId) {
    const kind = CHARACTERS.find(c => c.id === characterId)?.kind || 'bean';
    const color = COLORS.find(c => c.id === colorId)?.hex || COLORS[0].hex;
    const dark = '#' + new THREE.Color(color).multiplyScalar(0.62).getHexString();
    const group = new THREE.Group();
    const body = new THREE.Group();
    group.add(body);
    this.mesh(body, 'capsule', color, [0, 1.17, 0], [1, 1, 0.88]);
    const leftFoot = this.sphere(body, dark, [-0.31, 0.19, 0.12], [0.24, 0.19, 0.34]);
    const rightFoot = this.sphere(body, dark, [0.31, 0.19, 0.12], [0.24, 0.19, 0.34]);
    const leftArm = this.sphere(body, color, [-0.68, 1.05, 0.02], [0.2, 0.39, 0.2]);
    const rightArm = this.sphere(body, color, [0.68, 1.05, 0.02], [0.2, 0.39, 0.2]);
    leftArm.rotation.z = -0.25;
    rightArm.rotation.z = 0.25;
    const faceColor = kind === 'robot' ? '#c9f9fa' : WHITE;
    this.sphere(body, faceColor, [0, 1.31, 0.49], [0.47, 0.45, 0.16]);
    for (const x of [-0.155, 0.155]) {
      this.sphere(body, INK, [x, 1.36, 0.638], [0.058, 0.115, 0.037]);
      this.sphere(body, '#ffffff', [x - 0.012, 1.404, 0.671], [0.014, 0.023, 0.009]);
    }
    this.sphere(body, '#ffd1d4', [-0.3, 1.18, 0.604], [0.067, 0.036, 0.026]);
    this.sphere(body, '#ffd1d4', [0.3, 1.18, 0.604], [0.067, 0.036, 0.026]);
    const cone = (c, p, s, tilt = 0) => {
      const m = this.mesh(body, 'cone', c, p, s);
      m.rotation.z = tilt;
      return m;
    };
    const roundEars = (c = color, inner = '#ffc3c9') => {
      for (const side of [-1, 1]) {
        this.sphere(body, c, [side * 0.47, 2.02, 0], [0.27, 0.3, 0.19]);
        this.sphere(body, inner, [side * 0.47, 2.03, 0.16], [0.145, 0.165, 0.045]);
      }
    };
    const pointedEars = (height = 0.58, c = color) => {
      for (const side of [-1, 1]) {
        cone(c, [side * 0.42, 2.1, 0], [0.24, height, 0.23], -side * 0.2);
        cone('#ffc3c9', [side * 0.42, 2.11, 0.17], [0.115, height * 0.56, 0.055], -side * 0.2);
      }
    };
    const wing = (c, side, size = 1) => {
      const w = this.sphere(body, c, [side * 0.79, 1.45, -0.25], [0.5 * size, 0.7 * size, 0.12]);
      w.rotation.z = -side * 0.52;
    };
    const belt = (c = INK, y = 0.81) => this.mesh(body, 'cylinder', c, [0, y, 0], [0.63, 0.13, 0.56]);
    switch (kind) {
      case 'cat':
        pointedEars();
        this.sphere(body, color, [0.27, 0.7, -0.7], [0.16, 0.48, 0.15]).rotation.x = 0.6;
        for (const side of [-1, 1]) for (let i = 0; i < 2; i++) this.box(body, dark, [side * 0.37, 1.19 + i * 0.09, 0.63], [0.2, 0.025, 0.025]).rotation.z = side * (i ? 0.18 : -0.18);
        break;
      case 'bunny':
        for (const side of [-1, 1]) {
          const ear = this.sphere(body, color, [side * 0.31, 2.35, 0], [0.18, 0.66, 0.17]);
          ear.rotation.z = -side * 0.17;
          this.sphere(body, '#ffc9d7', [side * 0.32, 2.36, 0.145], [0.087, 0.46, 0.046]).rotation.z = -side * 0.17;
        }
        this.sphere(body, WHITE, [0, 0.71, -0.59], [0.26, 0.26, 0.26]);
        break;
      case 'bear':
        roundEars(color, dark);
        this.sphere(body, '#ffe6c8', [0, 1.15, 0.655], [0.24, 0.15, 0.085]);
        this.sphere(body, INK, [0, 1.21, 0.723], [0.075, 0.054, 0.04]);
        break;
      case 'fox':
        pointedEars(0.75);
        this.sphere(body, color, [0.25, 0.83, -0.76], [0.3, 0.62, 0.34]).rotation.x = -0.7;
        this.sphere(body, WHITE, [0.25, 1.21, -1.04], [0.23, 0.28, 0.26]);
        this.sphere(body, INK, [0, 1.15, 0.681], [0.055, 0.045, 0.032]);
        break;
      case 'panda':
        roundEars(INK, '#636b81');
        for (const side of [-1, 1]) {
          this.sphere(body, INK, [side * 0.17, 1.38, 0.631], [0.14, 0.17, 0.034]).rotation.z = side * 0.3;
          this.sphere(body, WHITE, [side * 0.16, 1.4, 0.669], [0.031, 0.049, 0.016]);
        }
        belt(INK, 0.69);
        break;
      case 'frog':
        for (const side of [-1, 1]) {
          this.sphere(body, color, [side * 0.37, 1.98, 0.16], [0.27, 0.25, 0.26]);
          this.sphere(body, WHITE, [side * 0.37, 2.03, 0.355], [0.145, 0.13, 0.072]);
          this.sphere(body, INK, [side * 0.37, 2.03, 0.416], [0.065, 0.08, 0.03]);
        }
        break;
      case 'penguin':
        this.sphere(body, WHITE, [0, 0.88, 0.41], [0.43, 0.48, 0.18]);
        cone(GOLD, [0, 1.15, 0.72], [0.15, 0.25, 0.13]).rotation.x = Math.PI / 2;
        leftArm.scale.set(0.14, 0.5, 0.23);
        rightArm.scale.set(0.14, 0.5, 0.23);
        break;
      case 'chick':
        cone('#ffab43', [0, 1.17, 0.72], [0.16, 0.26, 0.12]).rotation.x = Math.PI / 2;
        for (let i = -1; i <= 1; i++) this.sphere(body, color, [i * 0.14, 2.12 + (1 - Math.abs(i)) * 0.1, 0], [0.095, 0.22, 0.12]).rotation.z = -i * 0.3;
        break;
      case 'dino':
        for (let i = 0; i < 5; i++) cone(GOLD, [0, 2.16 - i * 0.26, -0.22 - i * 0.08], [0.19, 0.32, 0.15]).rotation.x = -i * 0.25;
        cone(color, [0, 0.68, -0.91], [0.29, 1.1, 0.3]).rotation.x = -Math.PI / 2 - 0.2;
        this.sphere(body, '#e5fac9', [0, 0.78, 0.43], [0.36, 0.38, 0.14]);
        break;
      case 'shark':
        cone(color, [0, 1.53, -0.68], [0.4, 0.8, 0.22]).rotation.x = -Math.PI / 3;
        this.ring(body, WHITE, [0, 1.32, 0.61], [0.52, 0.49, 0.5]);
        for (let i = -2; i <= 2; i++) cone(WHITE, [i * 0.15, 1.67, 0.64], [0.065, 0.15, 0.045]).rotation.z = Math.PI;
        break;
      case 'unicorn':
        pointedEars(0.42);
        cone(GOLD, [0, 2.28, 0.24], [0.14, 0.77, 0.14], -0.07);
        ['#aa85f5', '#ff9ed0', '#61dfba'].forEach((c, i) => this.sphere(body, c, [0, 1.83 - i * 0.32, -0.49], [0.22, 0.31, 0.24]));
        break;
      case 'robot':
        for (const side of [-1, 1]) this.box(body, '#b5c5e0', [side * 0.63, 1.65, 0], [0.18, 0.34, 0.35]);
        this.box(body, INK, [0, 2.17, 0], [0.055, 0.39, 0.055]);
        this.sphere(body, GOLD, [0, 2.39, 0], [0.115, 0.115, 0.115]);
        this.box(body, '#d9e6f1', [0, 0.86, 0.5], [0.48, 0.22, 0.05]);
        for (let i = -1; i <= 1; i++) this.sphere(body, [GOLD, '#ff718b', '#61dfba'][i + 1], [i * 0.13, 0.86, 0.54], [0.04, 0.04, 0.02]);
        break;
      case 'astronaut':
        this.ring(body, '#e9f1ff', [0, 1.43, 0.36], [0.69, 0.7, 0.7]);
        this.mesh(body, 'sphere', '#b7eaff', [0, 1.44, 0.05], [0.73, 0.74, 0.69], { transparent: true, opacity: 0.2, roughness: 0.15, depthWrite: false });
        this.box(body, '#e5edff', [0, 1.18, -0.56], [0.77, 0.87, 0.34]);
        this.box(body, INK, [0, 0.77, 0.49], [0.36, 0.23, 0.08]);
        this.sphere(body, '#61dfba', [0.1, 0.78, 0.55], [0.052, 0.045, 0.022]);
        break;
      case 'alien':
        for (const side of [-1, 1]) {
          this.box(body, dark, [side * 0.32, 2.12, 0], [0.045, 0.5, 0.045]).rotation.z = -side * 0.38;
          this.sphere(body, '#d0ffac', [side * 0.41, 2.37, 0], [0.14, 0.14, 0.14]);
        }
        this.ring(body, '#cbd5f3', [0, 0.81, 0], [0.87, 0.65, 0.87], true);
        break;
      case 'ninja':
        this.mesh(body, 'cylinder', INK, [0, 1.78, 0], [0.605, 0.18, 0.56]);
        this.box(body, GOLD, [0, 1.78, 0.565], [0.19, 0.14, 0.04]);
        this.box(body, INK, [0.52, 1.52, -0.43], [0.18, 0.7, 0.05]).rotation.z = 0.7;
        belt();
        break;
      case 'pirate':
        this.box(body, INK, [0, 2, 0], [1.34, 0.15, 0.83]);
        this.sphere(body, INK, [0, 2.14, 0], [0.53, 0.29, 0.37]);
        this.sphere(body, WHITE, [0, 2.14, 0.36], [0.1, 0.12, 0.035]);
        this.sphere(body, INK, [-0.17, 1.37, 0.688], [0.13, 0.13, 0.035]);
        this.ring(body, GOLD, [0.66, 1.24, 0.09], [0.16, 0.2, 0.16]);
        belt('#f6ecd4');
        break;
      case 'wizard':
        this.mesh(body, 'cylinder', '#6659b5', [0, 1.94, 0], [0.79, 0.11, 0.71]);
        cone('#6659b5', [-0.05, 2.44, 0], [0.51, 1.04, 0.49], 0.13);
        this.sphere(body, GOLD, [-0.14, 2.96, 0], [0.12, 0.12, 0.12]);
        for (let i = 0; i < 3; i++) this.sphere(body, GOLD, [-0.2 + i * 0.2, 2.19 + (i % 2) * 0.27, 0.36 - (i % 2) * 0.07], [0.065, 0.065, 0.025]);
        break;
      case 'king':
        this.mesh(body, 'cylinder', GOLD, [0, 2.04, 0], [0.55, 0.19, 0.5]);
        for (let i = 0; i < 6; i++) {
          const a = i / 6 * Math.PI * 2;
          cone(GOLD, [Math.sin(a) * 0.43, 2.25, Math.cos(a) * 0.4], [0.13, 0.39, 0.13]);
          this.sphere(body, '#ff718b', [Math.sin(a) * 0.43, 2.43, Math.cos(a) * 0.4], [0.065, 0.065, 0.065]);
        }
        this.box(body, '#a77be1', [0, 1.09, -0.55], [0.82, 1.05, 0.09]);
        break;
      case 'knight':
        this.mesh(body, 'cylinder', '#aabed5', [0, 1.94, 0], [0.65, 0.16, 0.58]);
        this.box(body, '#c6d6e9', [0, 1.9, 0.23], [0.16, 0.51, 0.8]);
        this.sphere(body, '#ff718b', [0, 2.26, -0.04], [0.12, 0.29, 0.32]);
        this.sphere(body, '#c6d6e9', [-0.76, 0.93, 0.28], [0.32, 0.39, 0.08]);
        this.box(body, GOLD, [-0.76, 0.94, 0.37], [0.08, 0.43, 0.025]);
        break;
      case 'chef':
        this.mesh(body, 'cylinder', WHITE, [0, 2.02, 0], [0.51, 0.31, 0.47]);
        for (const [x, y] of [[-0.33, 2.27], [0, 2.4], [0.33, 2.27]]) this.sphere(body, WHITE, [x, y, 0], [0.34, 0.29, 0.33]);
        this.box(body, WHITE, [0, 0.82, 0.49], [0.56, 0.46, 0.045]);
        this.sphere(body, '#ff718b', [0, 1.03, 0.55], [0.19, 0.07, 0.06]);
        break;
      case 'mushroom':
        this.sphere(body, color, [0, 2.06, 0], [0.91, 0.43, 0.77]);
        this.mesh(body, 'cylinder', '#ffe6d6', [0, 1.99, 0], [0.89, 0.065, 0.75]);
        for (const [x, y, z, r] of [[-0.43, 2.26, 0.38, 0.18], [0.24, 2.36, 0.24, 0.2], [0.55, 2.2, -0.2, 0.14], [-0.21, 2.39, -0.33, 0.17]]) this.sphere(body, WHITE, [x, y, z], [r, 0.045, r]);
        break;
      case 'cactus':
        for (const side of [-1, 1]) {
          this.sphere(body, color, [side * 0.85, 1.15, 0], [0.3, 0.18, 0.22]);
          this.sphere(body, color, [side * 1.02, 1.44, 0], [0.18, 0.4, 0.19]);
        }
        for (let i = 0; i < 7; i++) this.box(body, '#e5ffd4', [(i % 3 - 1) * 0.36, 0.64 + Math.floor(i / 3) * 0.56, 0.5], [0.025, 0.12, 0.035]);
        for (let i = 0; i < 5; i++) this.sphere(body, '#ffacd9', [0.16 + Math.sin(i * 1.257) * 0.14, 2.07, Math.cos(i * 1.257) * 0.14], [0.14, 0.085, 0.14]);
        this.sphere(body, GOLD, [0.16, 2.12, 0], [0.09, 0.055, 0.09]);
        break;
      case 'strawberry':
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 0.4;
          this.sphere(body, '#63c48c', [Math.sin(a) * 0.23, 2.04, Math.cos(a) * 0.23], [0.16, 0.08, 0.37]).rotation.y = a;
        }
        for (let i = 0; i < 8; i++) this.sphere(body, '#ffe6ac', [(i % 3 - 1) * 0.3, 0.59 + Math.floor(i / 3) * 0.22, 0.49], [0.034, 0.06, 0.018]);
        break;
      case 'pineapple':
        for (let i = 0; i < 7; i++) {
          const a = i / 7 * Math.PI * 2;
          cone('#63c48c', [Math.sin(a) * 0.18, 2.28 + (i % 2) * 0.16, Math.cos(a) * 0.18], [0.17, 0.85, 0.14], Math.sin(a) * -0.4).rotation.x = Math.cos(a) * 0.4;
        }
        for (let i = 0; i < 3; i++) this.ring(body, dark, [0, 0.57 + i * 0.17, 0], [0.57, 0.5, 0.6], true);
        break;
      case 'bee':
        belt(INK, 0.58); belt(INK, 0.88);
        wing('#e5faff', -1, 0.7); wing('#e5faff', 1, 0.7);
        for (const side of [-1, 1]) {
          this.box(body, INK, [side * 0.24, 2.09, 0], [0.04, 0.33, 0.04]).rotation.z = -side * 0.3;
          this.sphere(body, GOLD, [side * 0.29, 2.25, 0], [0.1, 0.1, 0.1]);
        }
        break;
      case 'butterfly':
        for (const side of [-1, 1]) {
          wing('#b298ff', side, 1.2);
          this.sphere(body, '#ffb6d3', [side * 0.87, 0.9, -0.23], [0.46, 0.4, 0.13]);
          this.sphere(body, GOLD, [side * 1.03, 1.57, -0.11], [0.22, 0.28, 0.036]);
          this.box(body, INK, [side * 0.2, 2.11, 0], [0.035, 0.4, 0.035]).rotation.z = -side * 0.3;
        }
        break;
      case 'devil':
        cone('#ffbc75', [-0.39, 2.14, 0], [0.15, 0.59, 0.15], 0.3);
        cone('#ffbc75', [0.39, 2.14, 0], [0.15, 0.59, 0.15], -0.3);
        wing(dark, -1, 0.7); wing(dark, 1, 0.7);
        cone(dark, [0.4, 0.9, -0.82], [0.14, 0.4, 0.14], -0.45);
        break;
      case 'angel':
        wing(WHITE, -1); wing(WHITE, 1);
        this.ring(body, GOLD, [0, 2.45, 0], [0.44, 0.44, 0.44], true);
        break;
      case 'snowman':
        this.mesh(body, 'cylinder', INK, [0, 2, 0], [0.72, 0.1, 0.62]);
        this.mesh(body, 'cylinder', INK, [0, 2.28, 0], [0.44, 0.55, 0.4]);
        this.mesh(body, 'cylinder', '#ff718b', [0, 2.1, 0], [0.445, 0.11, 0.405]);
        this.mesh(body, 'cylinder', '#ff718b', [0, 1.02, 0], [0.63, 0.15, 0.55]);
        this.box(body, '#ff718b', [0.31, 0.76, 0.53], [0.17, 0.51, 0.09]);
        for (const y of [0.56, 0.8]) this.sphere(body, INK, [0, y, 0.52], [0.047, 0.047, 0.025]);
        cone('#ff9b51', [0, 1.2, 0.79], [0.08, 0.35, 0.08]).rotation.x = Math.PI / 2;
        break;
    }
    this.batchLocalMeshes(body, [leftArm, rightArm, leftFoot, rightFoot]);
    const meshes = [];
    body.traverse(object => {
      if (!object.isMesh) return;
      meshes.push(object);
      if (![leftArm, rightArm, leftFoot, rightFoot].includes(object)) { object.updateMatrix(); object.matrixAutoUpdate = false; }
    });
    group.userData = { body, leftArm, rightArm, leftFoot, rightFoot, characterId, colorId, meshes };
    return group;
  }

  clearContent() {
    this.content.traverse(object => {
      if (object.isInstancedMesh) object.dispose();
      if (object.isSprite) {
        object.material.map?.dispose();
        object.material.dispose();
      }
    });
    this.content.clear();
    this.players.clear();
    this.previewCharacters = [];
    this.decorations = [];
    this.obstacles = [];
    this.platforms = [];
    this.jellyBall = null;
    this.logWave = null;
    this.flood = null;
    this.springEffects = new Map();
    this.iceTrail = null;
    this.particles = null;
    this.course = null;
  }

  portrait(characterId, colorId) {
    const key = `${characterId}:${colorId}`;
    if (this.portraits.has(key)) return this.portraits.get(key);
    // 게임에서 사용하는 모델을 같은 렌더러의 작은 렌더 타깃에 촬영합니다.
    const portrait = new THREE.Scene();
    portrait.add(new THREE.HemisphereLight('#dce5da', '#55605b', 1.6));
    const light = new THREE.DirectionalLight('#f0dfc3', 2.25);
    light.position.set(-3, 5, 6); portrait.add(light);
    const avatar = this.avatar(characterId, colorId);
    avatar.traverse(object => { if (object.isMesh) { object.castShadow = false; object.receiveShadow = false; } });
    avatar.rotation.y = 0.12;
    avatar.userData.leftArm.rotation.z = -0.45;
    avatar.userData.rightArm.rotation.z = 0.7;
    portrait.add(avatar);
    const bounds = new THREE.Box3().setFromObject(avatar);
    const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(center.x, center.y + 0.2, center.z + Math.max(size.x, size.y) / (2 * Math.tan(Math.PI * 32 / 360)) * 1.18 + size.z / 2);
    camera.lookAt(center);
    const target = new THREE.WebGLRenderTarget(256, 256);
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const previous = this.renderer.getRenderTarget();
    const clearColor = this.renderer.getClearColor(new THREE.Color()), clearAlpha = this.renderer.getClearAlpha();
    const pixels = new Uint8Array(256 * 256 * 4);
    try {
      this.renderer.setRenderTarget(target);
      this.renderer.setClearColor(0, 0);
      this.renderer.clear();
      this.renderer.render(portrait, camera);
      this.renderer.readRenderTargetPixels(target, 0, 0, 256, 256, pixels);
    } finally {
      this.renderer.setRenderTarget(previous);
      this.renderer.setClearColor(clearColor, clearAlpha);
      target.dispose();
      avatar.traverse(object => { if (object.isInstancedMesh) object.dispose(); });
    }
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d'), image = context.createImageData(256, 256);
    for (let row = 0; row < 256; row++) image.data.set(pixels.subarray((255 - row) * 1024, (256 - row) * 1024), row * 1024);
    context.putImageData(image, 0, 0);
    const url = canvas.toDataURL('image/png');
    if (this.portraits.size >= 120) this.portraits.delete(this.portraits.keys().next().value);
    this.portraits.set(key, url);
    return url;
  }

  setMode(mode, options = {}) {
    if (this.mode === mode && mode === 'race' && this.mapId === options.mapId && this.rule === options.rule && this.mutator === options.mutator && !options.reset) {
      this.playerId = options.playerId ?? this.playerId;
      return;
    }
    if (this.mode === mode && mode === 'preview' && !options.reset) return;
    this.graphics.reset();
    this.clearContent();
    this.mode = mode;
    this.playerId = options.playerId;
    this.mapId = options.mapId; this.rule = options.rule;
    // 거대·꼬마 젤리 판에서는 서버의 몸 크기에 맞춰 캐릭터 크기를 바꿉니다.
    this.mutator = options.mutator; this.avatarScale = mode === 'race' ? mutatorScale(options.mutator) : 1;
    this.cameraReady = false;
    this.camera.fov = mode === 'race' ? 48 : 40;
    this.camera.updateProjectionMatrix();
    this.resetFx();
    if (mode === 'race') {
      this.course = createCourse(options.mapId || MAPS[0].id, options.rule, options.seed);
      const sky = this.course.colors?.sky || '#bec9fa';
      this.scene.background = new THREE.Color(sky);
      // 추적 카메라의 위치와 각도를 감안해 캐릭터 앞 약 24에서 안개가 가장 짙어지게 합니다.
      this.scene.fog = options.mutator === 'fog' ? new THREE.Fog(sky, 24, 40) : new THREE.Fog(sky, 62, 170);
      this.buildCourse();
      this.setPlayers(this.roster);
      this.camera.position.set(0, 11, -13);
      this.camera.lookAt(0, 1, 8);
    } else {
      this.scene.background = null;
      this.scene.fog = null;
      this.sun.position.set(-12, 24, 13);
      this.sun.target.position.set(0, 0, 0);
      this.buildPreview();
    }
    this.resize();
  }

  setCharacter(characterId, colorId) {
    const changed = (characterId && characterId !== this.characterId) || (colorId && colorId !== this.colorId);
    this.characterId = characterId || this.characterId;
    this.colorId = colorId || this.colorId;
    if (!changed) return;
    if (this.mode === 'preview') {
      this.clearContent();
      this.buildPreview();
    }
  }

  buildPreview() {
    this.mesh(this.content, 'cylinder', CAMP.wood, [0, -0.55, 0], [5.1, 0.85, 3.8]);
    this.mesh(this.content, 'cylinder', CAMP.floor, [0, -0.06, 0], [5.05, 0.14, 3.76]);
    this.ring(this.content, CAMP.trim, [0, 0.025, 0], [4.65, 3.45, 0.8], true);
    const lead = this.avatar(this.characterId, this.colorId);
    lead.position.set(0, 0, 0.8); lead.scale.setScalar(1.48);
    this.content.add(lead);
    this.previewCharacters.push({ model: lead, y: 0, phase: 0, lead: true });
    for (const [id, color, x] of [['dino', 'mint', -2.65], ['cat', 'orange', 2.5]]) {
      const model = this.avatar(id === this.characterId ? 'bunny' : id, color);
      model.position.set(x, 0, -0.2); model.scale.setScalar(1.1);
      this.content.add(model);
      this.previewCharacters.push({ model, y: 0, phase: x });
    }
    for (const x of [-3.8, 3.8]) this.box(this.content, CAMP.hazard, [x, 1, -1.9], [0.5, 2, 0.5]);
    this.box(this.content, CAMP.hazard, [0, 2.1, -1.9], [8.1, 0.45, 0.6]);
    for (let i = 0; i < 9; i++) this.box(this.content, i % 2 ? CAMP.trim : CAMP.edge, [-3.2 + i * 0.8, 2.1, -1.57], [0.55, 0.38, 0.035]);
    for (const x of [-4.3, 4.3]) this.tree(x, -0.5, -3.6, 0.8);
    this.previewCamera();
  }

  tree(x, y, z, scale = 1) {
    const group = new THREE.Group();
    this.mesh(group, 'cylinder', CAMP.wood, [0, 1.5, 0], [0.3, 3, 0.3]);
    for (let i = 0; i < 3; i++) this.mesh(group, 'cone', CAMP.trees, [0, 2 + i * 1.1, 0], [2 - i * 0.4, 2.7, 2 - i * 0.4]);
    group.position.set(x, y, z); group.scale.setScalar(scale); group.userData.batchStatic = true; this.content.add(group);
  }

  previewCamera() {
    const narrow = this.camera.aspect < 0.95;
    this.camera.position.set(6.2, 5.5, narrow ? 15.8 : 12.8);
    this.camera.lookAt(0, 1.1, 0);
  }

  cloud(x, y, z, scale = 1) {
    this.tree(x, y - 1.5, z, scale * 0.7);
  }

  label(text, background = 'rgba(40, 63, 49, .9)', color = '#eee5cf', width = 3.1, existing = null) {
    const canvas = existing?.material.map.image || document.createElement('canvas');
    if (!existing) { canvas.width = 512; canvas.height = 100; }
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, 512, 100);
    context.fillStyle = background;
    context.beginPath();
    context.roundRect(4, 4, 504, 92, 42);
    context.fill();
    context.fillStyle = color;
    context.font = '700 43px "Noto Sans KR", "Malgun Gothic", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 256, 52, 450);
    if (existing) { existing.material.map.needsUpdate = true; return existing; }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    sprite.scale.set(width, width * 100 / 512, 1);
    return sprite;
  }

  playerLabel(text, own, team) {
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
    const font = '800 46px "Noto Sans KR", "Malgun Gothic", sans-serif';
    context.font = font;
    canvas.width = Math.ceil(Math.min(950, Math.max(230, context.measureText(text).width + 56)));
    canvas.height = 86;
    context.fillStyle = own ? '#244e32' : '#23382b';
    context.beginPath(); context.roundRect(3, 3, canvas.width - 6, 80, 22); context.fill();
    context.strokeStyle = team?.hex || (own ? '#ead9a4' : '#7d9275'); context.lineWidth = team ? 7 : own ? 6 : 3; context.stroke();
    context.font = font; context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillStyle = '#fff4d7'; context.fillText(text, canvas.width / 2, 44, canvas.width - 32);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false }));
    sprite.renderOrder = own ? 12 : 11;
    sprite.userData.aspect = canvas.width / canvas.height;
    return sprite;
  }

  beginRound(startsAt) {
    this.followId = null; this.cameraReady = false;
    this.introStart = startsAt - 6000; this.introEnd = startsAt - 3000;
    // 첫 상태 패킷 전에 이전 판의 시각으로 장치를 그리지 않게 모든 맵에서 0부터 시작합니다.
    this.stateTime = 0; this.stateReceived = performance.now();
    this.resetFx();
  }

  // 동작 줄이기 설정에서는 흔들림·멈칫·시야 확대를 끄고 조각 효과만 남깁니다.
  resetFx() {
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.shake.amount = 0; this.hitStopUntil = 0; this.rush = 0; this.fxEpoch = undefined;
    this.setRush(0);
  }

  setRush(value) {
    const step = Math.round(value * 20) / 20;
    if (step === this.rushShown) return;
    this.rushShown = step; this.onRush?.(step);
  }

  // 서버 상태가 바뀐 순간을 화면 효과로 옮깁니다. 판정은 건드리지 않습니다.
  playEvents(rendered, previous, next) {
    if (!this.particles || !rendered.current) return;
    const own = rendered.id === (this.followId || this.playerId);
    const near = own || Math.hypot(next.x - this.camera.position.x, next.z - this.camera.position.z) < 60;
    const scale = (own ? 1 : .6) * (this.graphics.level ? 1 : .5);
    for (const { type, power } of playerEvents(previous, next)) {
      if (own && !this.calm) {
        if (type === 'hit') { this.shake.add(.15 + power * .85); if (power >= .7) this.hitStopUntil = performance.now() + 70; }
        else if (type === 'spring') this.shake.add(.25);
        else if (type === 'land' && power > .55) this.shake.add(power * .35);
        else if (type === 'out') this.shake.add(.8);
      }
      if (!near) continue;
      const options = { scale, power };
      if (type === 'hit') this.particles.emit('stars', next.x, next.y, next.z, options);
      else if (type === 'land') this.particles.emit('dust', next.x, next.y, next.z, options);
      else if (type === 'dive') this.particles.emit('dust', next.x, next.y, next.z, { ...options, drift: { x: -(next.vx || 0) * .15, z: -(next.vz || 0) * .15 } });
      else if (type === 'spring' || type === 'respawn') this.particles.emit('ring', next.x, next.y, next.z, options);
      else if (type === 'checkpoint' || type === 'finish') this.particles.emit('flag', next.x, next.y, next.z, { ...options, power: type === 'finish' ? 1 : .6 });
      else if (type === 'out') this.particles.emit('pop', rendered.current.x, rendered.current.y, rendered.current.z, { ...options, color: COLORS.find(color => color.id === rendered.color)?.hex });
    }
  }

  // 달리는 친구의 머리 위 감정표현입니다. 이름표처럼 거리와 관계없이 같은 크기로 보입니다.
  showEmote(id, icon) {
    const player = this.players.get(id);
    if (!player) return;
    this.emoteTextures ??= new Map();
    if (!this.emoteTextures.has(icon)) {
      const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
      canvas.width = canvas.height = 128;
      context.fillStyle = '#fff4d7'; context.beginPath(); context.arc(64, 64, 60, 0, Math.PI * 2); context.fill();
      context.font = '76px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(icon, 64, 70);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      this.emoteTextures.set(icon, texture);
    }
    if (!player.emote) {
      player.emote = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.emoteTextures.get(icon), transparent: true, depthWrite: false, depthTest: false }));
      player.emote.renderOrder = 13; player.group.add(player.emote);
    }
    player.emote.material.map = this.emoteTextures.get(icon);
    player.emoteUntil = performance.now() + 2200;
  }

  followPlayer(id) {
    if (this.followId === id) return;
    this.followId = id; this.cameraReady = false;
  }

  arch(z, text, color, width = 10, y = 0, x = 0, rotation = 0) {
    const group = new THREE.Group();
    group.position.set(x, y, z); group.rotation.y = rotation; group.userData.batchStatic = true;
    for (const x of [-width / 2, width / 2]) {
      this.mesh(group, 'cylinder', color, [x, 2.2, 0], [0.2, 4.4, 0.2]);
      this.sphere(group, color, [x, 4.4, 0], [0.31, 0.31, 0.31]);
    }
    this.box(group, color, [0, 4.35, 0], [width, 0.26, 0.26]);
    const label = this.label(text, color, '#ffffff', 4.8);
    label.position.set(0, 4.58, 0);
    group.add(label);
    this.content.add(group);
  }

  buildJellyBall() {
    const { home, radius } = this.course.ball;
    if (!this.geometries.jellyBall) {
      const geometry = this.geometries.sphere.clone(), points = geometry.attributes.position;
      const jelly = new THREE.Color('#8158e0'), stripe = new THREE.Color('#d0baff');
      const colors = [];
      // 무늬가 있는 구 하나로 굴러가는 방향을 보여줍니다.
      for (let i = 0; i < points.count; i++) {
        const y = Math.abs(points.getY(i)), angle = Math.atan2(points.getZ(i), points.getX(i));
        const color = y > .68 || (y < .28 && Math.cos(angle * 3) > .25) ? stripe : jelly;
        colors.push(color.r, color.g, color.b);
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      this.geometries.jellyBall = geometry;
    }
    const mesh = this.mesh(this.content, 'jellyBall', '#d1baff', [home.x, radius, home.z], [radius, radius, radius],
      { vertexColors: true, transparent: true, opacity: .78, roughness: .24, depthWrite: false });
    const shadow = new THREE.Mesh(this.geometries.shadow, this.contactMaterial);
    shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = -2;
    shadow.scale.setScalar(radius / .76 * .9); shadow.position.set(home.x, .04, home.z);
    const warning = new THREE.Group();
    warning.position.set(home.x, 0, home.z);
    this.ring(warning, '#f4ad44', [0,.07,0], [radius + .23,radius + .23,.48], true).castShadow = false;
    const label = this.label('공 복귀', '#58378c', '#fff4dc', 3.2);
    label.position.y = 1.25; warning.add(label); warning.visible = false;
    this.content.add(shadow, warning);
    this.jellyBall = { mesh, shadow, warning, axis: new THREE.Vector3(), sample: null };
  }

  animateJellyBall(time) {
    const { mesh, shadow, warning, axis, sample } = this.jellyBall;
    if (!sample) return;
    const device = this.course.ball, returning = sample.returnAt >= 0;
    warning.visible = returning;
    mesh.visible = shadow.visible = !returning || ballInYard(device, sample.x, sample.z);
    const { x, z } = ballPositionAt(sample, time);
    const dx = x - mesh.position.x, dz = z - mesh.position.z, distance = Math.hypot(dx, dz);
    if (distance > 0 && mesh.visible) mesh.rotateOnWorldAxis(axis.set(dz / distance, 0, -dx / distance), distance / device.radius);
    mesh.position.set(x, device.radius, z);
    shadow.position.set(x, .04, z);
  }

  animateSprinkler(data, { water, guide, line, arrow, drops }, rotation, time) {
    const ahead = obstaclePose(data, time + SPRINKLER_LEAD).rotation;
    guide.rotation.y = ahead - rotation;
    const lengthAt = angle => sprinklerReach(data, angle);
    const length = lengthAt(rotation);
    let forecast = lengthAt(ahead);
    const onFloor = distance => supportAt(this.course, data.x + distance * Math.cos(ahead), data.z - distance * Math.sin(ahead), time, data.y + .12);
    if (!onFloor(forecast)) {
      let low = 0, high = forecast;
      for (let i = 0; i < 4; i++) {
        const middle = (low + high) / 2;
        if (onFloor(middle)) low = middle;
        else high = middle;
      }
      forecast = low;
    }
    water.scale.x = length; water.position.x = length / 2;
    line.scale.x = forecast; line.position.x = forecast / 2;
    arrow.position.x = forecast * .68;
    drops.forEach((drop, i) => {
      drop.visible = !this.calm && this.graphics.level > 0;
      drop.position.x = (time * 8 + i * 2.9) % length;
    });
  }

  buildLogWave() {
    const { halfSpan } = this.course.logWave;
    const root = new THREE.Group(), log = new THREE.Group();
    this.mesh(log, 'cylinder', '#795135', [0,0,0], [1.15,10,1.15]).rotation.z = Math.PI / 2;
    this.mesh(log, 'cylinder', '#d5a669', [0,0,0], [.91,10.04,.91]).rotation.z = Math.PI / 2;
    const shadow = this.mesh(root, 'box', '#ffb64e', [0,0,0], [halfSpan * 2,.04,.6], {
      transparent:true, opacity:.72, depthWrite:false, emissive:'#ed9d30', emissiveIntensity:.42,
    });
    const crest = this.mesh(root, 'box', '#89e2ed', [0,0,0], [halfSpan * 2,.11,1.05], {
      transparent:true, opacity:.64, depthWrite:false, emissive:'#55d0e7', emissiveIntensity:.5,
    });
    const label = this.label('통나무 낙하! 파도 주의', '#8c4f1b', '#fff1cf', 6.8);
    label.material.depthTest = false;
    root.add(log, label); root.visible = false; this.content.add(root);
    this.logWave = { root, log, shadow, crest, label };
  }

  animateLogWave(time) {
    const lake = this.course.logWave, wave = logWavePose(lake, time);
    const { root, log, shadow, crest, label } = this.logWave;
    root.visible = !!wave;
    if (!wave) return null;
    const { x, z, dx, dz, dropX, dropZ, warning, logVisible, logY } = wave;
    const angle = dx ? Math.PI / 2 : 0;
    log.rotation.y = shadow.rotation.y = crest.rotation.y = angle;
    log.visible = logVisible;
    log.position.set(dropX, logY, dropZ);
    shadow.visible = label.visible = warning;
    shadow.position.set(lake.x - dx * (lake.halfSpan - .4), .1, lake.z - dz * (lake.halfSpan - .4));
    label.position.set(shadow.position.x, 4.6, shadow.position.z);
    crest.visible = !warning;
    const outside = Math.abs((x - lake.x) * dx + (z - lake.z) * dz) - lake.halfSpan;
    const height = THREE.MathUtils.lerp(.55, lake.waterY + .14, THREE.MathUtils.clamp(outside / 2, 0, 1));
    crest.position.set(x, height, z);
    return wave;
  }

  placeLogWaveLabel() {
    const { label } = this.logWave, { camera } = this;
    camera.updateMatrixWorld();
    const point = label.position.applyMatrix4(camera.matrixWorldInverse);
    const depth = Math.max(camera.near * 2, -point.z);
    const viewWidth = 2 * depth / camera.projectionMatrix.elements[0];
    const width = Math.min(6.8, viewWidth * .48);
    label.scale.set(width, width * 100 / 512, 1);
    point.z = -depth;
    point.applyMatrix4(camera.projectionMatrix);
    // 좁은 화면에서도 예고를 볼 수 있도록 낙하 지점 쪽 화면 가장자리에 붙입니다.
    const inset = .94 - width / viewWidth;
    point.x = THREE.MathUtils.clamp(point.x, -inset, inset);
    point.y = THREE.MathUtils.clamp(point.y, -.83, .83);
    point.unproject(camera);
  }

  buildCourse() {
    const course = this.course;
    this.paintingCourse = true;
    const baseColor = course.colors?.floor || '#638364';
    const signalMarks=course.id==='signal-square'?SIGNALS.map(s=>this.label(s.symbol,INK,s.color,3)):[];
    course.platforms.forEach((platform) => {
      const group = new THREE.Group();
      group.position.set(platform.x, platform.y ?? 0, platform.z);
      group.rotation.order = "YXZ"; group.rotation.y = platform.rotation || 0;
      if (platform.rise) { group.rotation.x = -Math.atan2(platform.rise, platform.run); group.scale.z = Math.hypot(platform.run,platform.rise)/platform.run; }
      if (platform.type === 'log-raft') {
        this.box(group, '#a57b52', [0,-.31,0], [platform.w-.085,.62,platform.d-.085]);
        this.content.add(group); this.platforms.push({data:platform,group});
        return;
      }
      if (platform.shape === 'ring') {
        const radius = platform.w / 2, inner = platform.innerRadius, arc = platform.arc, key = 'jelly-' + radius;
        if (!this.geometries[key]) {
          const shape = new THREE.Shape();
          shape.absarc(0, 0, radius, 0, arc, false);
          if (inner) {
            shape.lineTo(inner * Math.cos(arc), inner * Math.sin(arc));
            shape.absarc(0, 0, inner, arc, 0, true);
          }
          shape.closePath();
          this.geometries[key] = new THREE.ExtrudeGeometry(shape, { depth: .68, bevelEnabled: false, curveSegments: 48 }).rotateX(Math.PI / 2);
        }
        const jelly = this.mesh(group, key, platform.color, [0, 0, 0], [1, 1, 1], { roughness: .32 });
        group.userData.jelly = jelly; group.userData.jellyMaterial = jelly.material;
        this.content.add(group); this.platforms.push({ data: platform, group });
        return;
      }
      if (platform.type === 'rotating') {
        let center = group;
        if (platform.hole) {
          // 안쪽 벽까지 뚫린 고리에 덮개를 얹습니다. 개방 뒤에는 중심 장식도 함께 사라집니다.
          const outer = platform.w / 2, inner = platform.hole.radius;
          const shape = new THREE.Shape(), hole = new THREE.Path();
          shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
          hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
          shape.holes.push(hole);
          this.geometries.discBase ??= new THREE.ExtrudeGeometry(shape, { depth: .7, bevelEnabled: false, curveSegments: 48 }).rotateX(Math.PI / 2);
          this.geometries.discTop ??= new THREE.RingGeometry(inner, outer - .15, 96).rotateX(-Math.PI / 2);
          this.geometries.discEdge ??= new THREE.RingGeometry(outer - .55, outer - .25, 96).rotateX(-Math.PI / 2);
          this.geometries.discCover ??= new THREE.CircleGeometry(inner, 96).rotateX(-Math.PI / 2);
          this.mesh(group, 'discBase', CAMP.wood, [0,0,0], [1,1,1]);
          this.mesh(group, 'discTop', '#427e74', [0,.015,0], [1,1,1]);
          this.mesh(group, 'discEdge', GOLD, [0,.03,0], [1,1,1]);
          center = new THREE.Group(); group.add(center);
          const cover = this.mesh(center, 'discCover', '#427e74', [0,.015,0], [1,1,1]);
          group.userData.hole = { center, cover, normal: cover.material, alert: this.material('#ff8a34') };
        } else {
          this.mesh(group, 'cylinder', CAMP.wood, [0,-.35,0], [platform.w/2,.7,platform.d/2]);
          this.mesh(group, 'cylinder', '#427e74', [0,.015,0], [platform.w/2-.15,.05,platform.d/2-.15]);
          this.ring(group, GOLD, [0,.07,0], [platform.w/2-.4,platform.d/2-.4,.8], true);
        }
        for (let i=0;i<8;i++) {
          const angle=i*Math.PI/4, r=platform.w*.35;
          const mark=this.mesh(group,'arrow',GOLD,[Math.sin(angle)*r,.08,Math.cos(angle)*r],[1.3,1,1.3]);
          mark.rotation.y=angle+(platform.speed>0?Math.PI/2:-Math.PI/2);
        }
        this.mesh(center,'cylinder',CAMP.edge,[0,.05,0],[.7,.1,.7]);
        this.content.add(group); this.batchLocalMeshes(group); this.platforms.push({data:platform,group});
        return;
      }
      if (platform.type === 'trampoline') {
        this.box(group,CAMP.wood,[0,-.4,0],[platform.w,.7,platform.d]);
        const fabric=new THREE.Group(); group.add(fabric);
        this.box(fabric,'#cdad55',[0,-.02,0],[platform.w-.35,.05,platform.d-.35]);
        this.ring(fabric,'#735936',[0,.035,0],[Math.min(platform.w,platform.d)*.28,Math.min(platform.w,platform.d)*.28,.5],true);
        const mark=this.mesh(fabric,'arrow',INK,[0,.07,0],[1.6,1,1.6]);
        mark.rotation.y=Math.atan2(platform.pushX||0,platform.pushZ||1);
        for(const side of [-1,1]) {
          this.box(group,GOLD,[side*(platform.w/2-.15),.025,0],[.3,.16,platform.d]);
          this.box(group,GOLD,[0,.025,side*(platform.d/2-.15)],[platform.w,.16,.3]);
        }
        group.userData.fabric=fabric;
        const label=this.label('통통 점프',INK,'#d4ba70',3); label.position.set(0,1,-platform.d/2); group.add(label);
        this.batchLocalMeshes(group); this.content.add(group); this.platforms.push({data:platform,group});
        return;
      }
      if (platform.type === 'boost') {
        this.box(group,CAMP.wood,[0,-.38,0],[platform.w,.7,platform.d]);
        const pad=new THREE.Group(); group.add(pad);
        this.box(pad,'#d9a13c',[0,-.01,0],[platform.w-.3,.06,platform.d-.3]);
        const direction=Math.atan2(platform.dirX||0,platform.dirZ??1);
        for(const step of [-1,0,1]) {
          const mark=this.mesh(pad,'arrow','#7a3f1d',[Math.sin(direction)*step*platform.d*.27,.05,Math.cos(direction)*step*platform.d*.27],[1.15,1,1.15]);
          mark.rotation.y=direction;
        }
        group.userData.fabric=pad;
        const label=this.label('부스터','#7a3f1d','#f3d58b',2.8); label.position.set(0,1,0); group.add(label);
        this.batchLocalMeshes(group); this.content.add(group); this.platforms.push({data:platform,group});
        return;
      }
      if (platform.type === 'button' || platform.type === 'door-switch') {
        const pad = this.box(group, '#b3df73', [0,-.015,0], [platform.w,.06,platform.d]);
        const bar = this.box(group, GOLD, [0,.07,-platform.d/2+.3], [platform.w-.5,.06,.24]);
        const label = this.label(platform.type === 'door-switch' ? '회전문 발판' : '벨트 역회전', INK, '#f7e8bc', 3);
        label.position.set(0,1.25,0); group.add(label);
        group.userData.button = {
          pad, bar, ready: pad.material, cooling: this.material('#566345'),
        };
        this.content.add(group); this.platforms.push({data:platform,group});
        return;
      }
      const color = platform.color || (platform.type === 'ice' ? '#608983' : platform.type === 'conveyor' ? '#8b825c' : platform.type === 'mud' ? '#5a3f2b' : baseColor);
      if(platform.type==='seesaw') {
        const pivot=this.mesh(this.content,'cone',CAMP.wood,[platform.x,platform.y-1.1,platform.z],[1.4,2.2,1.4]);
        pivot.rotation.y=platform.rotation;
        const label=this.label('균형을 잡아요',INK,GOLD,4); label.position.set(0,1.6,0); group.add(label);
      }
      if (platform.capacity) {
        const label = this.label('뗏목 0 / ' + platform.capacity, INK, WHITE, 3.8);
        label.position.set(0, 1.5, 0); group.add(label);
        group.userData.raft = { label, count: 0, status: '뗏목', rails: new THREE.Group() };
        group.add(group.userData.raft.rails);
      }
      if (platform.type === 'crown-bridge') {
        const side = platform.turn ?? 1, lampX = platform.x + side * 3.2, stairsX = platform.x - side * 5.5;
        this.mesh(this.content, 'cylinder', CAMP.wood, [platform.x, 1.65, platform.z], [.92, 11.35, .92]);
        const arrow = this.mesh(this.content, 'arrow', '#99e373', [platform.x, platform.y+.08, 40.95], [1.6,1,1.6]);
        arrow.rotation.y = Math.PI;
        this.box(this.content, CAMP.edge, [lampX,8.45,41.2], [.18,.9,.18]);
        const lamp = this.mesh(this.content, 'sphere', '#614933', [lampX,9.05,41.2], [.4,.4,.4]);
        const warning = this.label('곧 회전!', '#a24e28', '#fff1cf', 3.7);
        warning.position.set(lampX,9.9,41.2); warning.visible = false; this.content.add(warning);
        group.userData.crownBridge = {
          arrow, lamp, warning, open: arrow.material, off: lamp.material,
          on: this.material('#ff942f', {emissive:'#ff7b21',emissiveIntensity:.85}),
        };
        const stairs = this.label('바깥 계단', INK, WHITE, 3.7);
        stairs.position.set(stairsX,7.5,49.2); this.content.add(stairs);
        this.mesh(this.content, 'arrow', GOLD, [stairsX,6.08,49.2], [1.7,1,1.7]).rotation.y = -side * Math.PI / 2;
      }
      if(platform.type==='signal') {
        const mark=signalMarks[platform.signalGroup].clone(); mark.position.set(0,.6,0); group.add(mark);
      }
      this.box(group, CAMP.wood, [0, -0.34, 0], [platform.w, 0.68, platform.d]);
      this.box(group, CAMP.edge, [0, -0.03, 0], [platform.w - 0.09, 0.065, platform.d - 0.09]);
      // 교차 발판의 반투명 광택층은 깊이가 겹쳐 깜빡이므로 불투명 바닥 재질로 표현합니다.
      const surfaceOptions = ['ice', 'conveyor'].includes(platform.type)
        ? { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2, roughness: platform.type === 'ice' ? .34 : .82 } : {};
      this.mesh(group, 'box', color, [0, 0.016, 0], [platform.w - 0.3, 0.035, platform.d - 0.3], surfaceOptions);
      if (platform.type === 'conveyor') {
        const marks=[];
        for(let x=0;x<platform.w-2;x+=3) for(let z=0;z<platform.d-2;z+=3) marks.push({x,z});
        const belt=new THREE.InstancedMesh(this.geometries.arrow,this.material('#e2c778'),marks.length);
        belt.frustumCulled=false; group.add(belt);
        group.userData.belt={mesh:belt,marks,cos:Math.cos(platform.rotation||0),sin:Math.sin(platform.rotation||0)};
        if (platform.reverseBy) {
          const x = platform.axis === 'z' ? platform.w / 2 - .5 : 0;
          const z = platform.axis === 'x' ? platform.d / 2 - .5 : 0;
          this.box(group, CAMP.edge, [x,.6,z], [.18,1.2,.18]);
          const lamp = this.mesh(group, 'sphere', '#614933', [x,1.3,z], [.5,.5,.5]);
          const label = this.label('역회전!', '#a24e28', '#fff1cf', 3.6);
          label.position.set(0,1.8,0); label.visible = false; group.add(label);
          Object.assign(group.userData.belt, {
            lamp, label, unlit: lamp.material,
            lit: this.material('#ff942f', {emissive:'#ff7b21',emissiveIntensity:.85}),
            normalMarks: belt.material, warningMarks: this.material('#ffae55'),
            offsetX: 0, offsetZ: 0,
          });
        }
      }
      if (platform.type === 'mud') for (let i = 0; i < Math.round(platform.w * platform.d / 14); i++)
        this.sphere(group, '#3f2a1c', [((i * 0.618) % 1 - .5) * (platform.w - 1.4), .05, ((i * 0.377 + .2) % 1 - .5) * (platform.d - 1.4)], [.35 + i % 3 * .18, .08, .3 + i % 2 * .2]);
      // 가짜 발판은 진짜 발판과 똑같이 그려야 하므로 경고 표시를 붙이지 않습니다.
      const tell = ['disappear','collapse','sink','signal'].includes(platform.type) && !platform.fake;
      if (tell) this.ring(group, '#fff7d7', [0, 0.07, 0], [Math.min(platform.w, platform.d) * 0.26, Math.min(platform.w, platform.d) * 0.26, 0.65], true);
      if (tell) {
        const eruption = course.id === 'lava-rise';
        const warning = this.label(eruption ? '곧 분화해요!' : '곧 사라져요!', '#a24e28', '#fff1cf', 4.4);
        warning.position.set(0, 1.25, eruption ? -platform.d/2+.8 : 0); warning.visible = false; group.add(warning);
        const bar = this.box(group, eruption ? '#ff942f' : GOLD, [0, 0.1, -platform.d / 2 + 0.8], [platform.w - 1, 0.09, 0.35]);
        group.userData.warning = warning; group.userData.warningBar = bar;
      }
      if (platform.d > 10) {
        for (let z = -platform.d / 2 + 1; z < platform.d / 2; z += 3) for (const side of [-1, 1]) this.box(group, '#fff9f1', [side * (platform.w / 2 - 0.16), 0.07, z], [0.12, 0.055, 1.25]);
      }
      for (const side of [-1, 1]) {
        const rails = group.userData.raft?.rails;
        const railColor = rails ? GOLD : CAMP.edge, width = rails ? .30 : .17;
        this.box(rails || group, railColor, [side * (platform.w / 2 - 0.2), 0.055, 0], [width, 0.035, platform.d - 0.12]);
        this.box(rails || group, railColor, [0, 0.055, side * (platform.d / 2 - 0.2)], [platform.w - 0.12, 0.035, width]);
      }
      if (group.userData.raft) this.batchLocalMeshes(group.userData.raft.rails);
      if (platform.type === 'moving' && platform.axis === 'y') {
        const label = this.label('엘리베이터', INK, GOLD, 3.4); label.position.set(0, 1.3, 0); group.add(label);
        for (const x of [-1, 1]) for (const z of [-1, 1]) this.box(this.content, CAMP.wood, [platform.x + x * (platform.w / 2 + .3), platform.y + .4, platform.z + z * (platform.d / 2 + .3)], [.28, platform.range * 2 + 2.2, .28]);
      }
      this.content.add(group);
      if (['moving', 'float', 'disappear', 'collapse', 'sink', 'conveyor','seesaw','signal','crown-bridge'].includes(platform.type) || platform.openAt) {
        this.batchLocalMeshes(group, [group.userData.warningBar]);
        this.platforms.push({ data: platform, group });
      }
      else group.userData.batchStatic = true;
    });
    for (const obstacle of course.obstacles) {
      const group = new THREE.Group();
      const { w, h, d, type } = obstacle;
      const color = obstacle.color || ({ spinner: '#b85c37', bumper: '#b85c37', gate: '#b85c37', pendulum: '#b85c37', fan: '#c5a15a', wall: '#b85c37' })[type] || '#b85c37';
      if (type === 'sprinkler') {
        this.mesh(group, 'cylinder', '#427b81', [0,.12,0], [.52,.24,.52]);
        const water = this.mesh(group, 'box', '#7bdced', [w/2,.23,0], [w,.095,.54], { transparent: true, opacity: .68, depthWrite: false });
        const guide = new THREE.Group(); group.add(guide);
        const line = this.mesh(guide, 'box', '#9be8e3', [w/2,.074,0], [w,.025,.1]);
        const arrow = this.mesh(guide, 'arrow', '#9be8e3', [w*.6,.09,0], [.72,1,.72]);
        arrow.rotation.y = obstacle.speed > 0 ? Math.PI : 0;
        const drops = Array.from({length: 3}, () => this.sphere(group, '#9bddf6', [0,.3,0], [.16,.08,.09]));
        for (const mesh of [water, line, arrow, ...drops]) mesh.castShadow = false;
        group.userData.sprinkler = { water, guide, line, arrow, drops };
      } else if (type === 'turn-door') {
        const front = w/2+obstacle.offset, back = w-front;
        this.box(group, '#ae623b', [front/2,h/2,0], [front,h,d]);
        this.box(group, '#8d5136', [-back/2,h/2,0], [back,h,d]);
        this.box(group, GOLD, [obstacle.offset,h-.2,0], [w,.24,d+.05]);
        this.mesh(group, 'cylinder', CAMP.edge, [0,h/2,0], [.58,h,.58]);
        const lamp = this.sphere(group, '#654a32', [0,h+.25,0], [.42,.38,.42]);
        const signs = ['↷ 시계 방향 회전', '↶ 반시계 방향 회전'].map(message => {
          const label = this.label(message, INK, '#ffe39b', 5);
          label.position.y = h+1.4; label.visible = false; group.add(label);
          return label;
        });
        group.userData.turnDoor = { lamp, signs, off: lamp.material, on: this.material('#ffb13c', { emissive: '#ff8b24', emissiveIntensity: .9 }) };
      } else if (obstacle.fence) {
        this.box(group, '#856246', [0,h/2,0], [w,h,d]);
        this.box(group, '#c7a376', [0,h-.07,0], [w,.14,d+.06]);
      } else if (type === 'puncher') {
        // 받침은 제자리에 두고 주먹 부분만 튀어나옵니다.
        const along = obstacle.axis === 'x' ? 'x' : 'z', face = obstacle.dir || 1;
        const base = { x: obstacle.x, z: obstacle.z }; base[along] -= face * (w / 2 + .45);
        this.box(this.content, CAMP.wood, [base.x, (obstacle.y || 0) + h / 2 + .2, base.z], along === 'x' ? [.9, h + .8, d + .8] : [w + .8, h + .8, .9]);
        this.box(group, '#b9472f', [0, h / 2, 0], [w * .92, h * .92, d * .92]);
        const glove = this.sphere(group, '#d8613f', [along === 'x' ? face * w / 2 : 0, h / 2, along === 'z' ? face * d / 2 : 0], along === 'x' ? [.6, h * .48, d * .52] : [w * .52, h * .48, .6]);
        glove.castShadow = true;
        this.box(group, '#f0d9a8', [along === 'x' ? face * (w / 2 + .35) : 0, h / 2, along === 'z' ? face * (d / 2 + .35) : 0], along === 'x' ? [.12, h * .35, d * .3] : [w * .3, h * .35, .12]);
        const warning=this.label('펀치!',CAMP.hazard,WHITE,3.2); warning.visible=false; this.content.add(warning); group.userData.warning=warning;
        // 받침과 주먹을 잇는 피스톤은 튀어나온 길이만큼 늘어납니다.
        const rod=this.mesh(this.content,'cylinder','#5d4a37',[base.x,(obstacle.y||0)+h/2+.2,base.z],[.22,1,.22]); rod.rotation[along==='x'?'z':'x']=Math.PI/2; rod.visible=false;
        group.userData.rod={mesh:rod,base,along,face};
      } else if (type === 'vortex') {
        // 바람처럼 충돌하지 않는 영역입니다. 소용돌이 팔이 회전 방향을 보여 줍니다.
        this.mesh(group, 'cylinder', '#5fa9a6', [0, .1, 0], [w / 2, .04, w / 2], { transparent: true, opacity: .28, depthWrite: false });
        const swirl = new THREE.Group(); swirl.position.y = .16; group.add(swirl);
        for (let arm = 0; arm < 4; arm++) for (let i = 1; i < 9; i++) {
          const r = w / 2 * i / 9, angle = arm * Math.PI / 2 + i * .45;
          const streak = this.mesh(swirl, 'box', '#a6dcd6', [Math.sin(angle) * r, 0, Math.cos(angle) * r], [.16, .03, .9 + i * .08], { transparent: true, opacity: .55, depthWrite: false });
          streak.rotation.y = angle + Math.PI / 2; streak.castShadow = false;
        }
        group.userData.swirl = swirl;
      } else if (type === 'spinner') {
        this.box(group, color, [0, h / 2, 0], [w, h, d]);
        this.box(group, '#fff1f6', [0, h / 2 + 0.005, 0], [Math.min(w * 0.08, 0.8), h + 0.02, d + 0.02]);
        this.mesh(group, 'cylinder', GOLD, [0, h / 2, 0], [0.46, h + 0.24, 0.46]);
        for (const x of [-w / 2, w / 2]) this.sphere(group, color, [x, h / 2, 0], [h / 2, h / 2, d / 2]);
      } else if (type === 'log') {
        const log = this.mesh(group,'cylinder',CAMP.wood,[0,h/2,0],[.6,Math.max(w,d),.6]);
        log.rotation.z = w>d ? Math.PI/2 : 0; log.rotation.x = w>d ? 0 : Math.PI/2;
        for(const side of [-1,1]) this.sphere(group,CAMP.trim,[w>d?side*w/2:0,h/2,w>d?0:side*d/2],[.63,.63,.63]);
      } else if (type === 'roller') {
        // 도토리(전망대)와 눈덩이(아이스 익스프레스)입니다. 몸통만 구르고 그림자 자리는 그대로 둡니다.
        const ball = new THREE.Group(); ball.position.y = w / 2; group.add(ball); group.userData.roll = ball;
        this.sphere(ball, obstacle.snow ? '#d2e5eb' : '#a9733c', [0,0,0], [w/2,w/2,w/2]);
        if (obstacle.snow) for (const [x,y,z] of [[.5,.5,.4],[-.6,.2,.5],[.1,-.6,-.5],[-.3,.5,-.6]]) this.sphere(ball, '#8fb9c6', [x*w*.7,y*w*.7,z*w*.7], [.22,.22,.22]);
        else {
          this.sphere(ball, '#6d4a26', [w*.17,0,0], [w*.4,w*.53,w*.53]);
          this.mesh(ball, 'cylinder', '#4e3419', [w*.62,0,0], [.12,.4,.12]).rotation.z = Math.PI / 2;
        }
      } else if (type === 'cushion') {
        this.mesh(group,'cylinder','#619f7d',[0,h*.43,0],[w/2,h*.72,d/2],{roughness:.42});
        this.sphere(group,'#619f7d',[0,h*.77,0],[w/2,h*.24,d/2]);
        this.ring(group,'#dfbe70',[0,h*.4,0],[w/2+.04,d/2+.04,1.3],true);
        for(const side of [-1,1]) this.sphere(group,INK,[side*.3,h*.68,d*.48],[.08,.12,.055]);
      } else if (type === 'bumper' || type === 'pendulum') {
        if (type === 'bumper') this.mesh(group, 'cylinder', color, [0, h / 2, 0], [w / 2, h, d / 2]);
        else this.sphere(group, color, [0, h / 2, 0], [w / 2, h / 2, d / 2]);
        this.ring(group, '#fff7e8', [0, h / 2, 0], [w / 2, d / 2, Math.max(0.5, h * 0.28)], true);
        if (type === 'pendulum') this.mesh(group, 'cylinder', '#eeeaff', [0, h + 1.7, 0], [0.05, 3.4, 0.05]);
      } else if (type === 'fan') {
        // 공전 선풍기는 원점에서 앞쪽으로 바람을 보내고, 고정 선풍기는 바람 영역 끝에 놓입니다.
        const windOffset = obstacle.orbitRadius ? d / 2 : 0;
        this.mesh(group, 'box', '#dcffff', [0, 0.09, windOffset], [w, 0.045, d], { transparent: true, opacity: 0.25, depthWrite: false });
        const machine = new THREE.Group();
        const direction = Math.sign(obstacle.force || 1);
        machine.position.y = 1.8;
        if (!obstacle.orbitRadius) {
          machine.position.set(obstacle.axis === 'x' ? -direction * (w / 2 + 1.4) : 0, 1.8, obstacle.axis === 'z' ? -direction * (d / 2 + 1.4) : 0);
          machine.rotation.y = obstacle.axis === 'x' ? direction * Math.PI / 2 : direction < 0 ? Math.PI : 0;
        }
        group.add(machine);
        this.box(machine, color, [0, 0, 0], [3.2, 3.2, 1.2]);
        this.ring(machine, '#f5fffe', [0, 0, 0.625], [1.25, 1.25, 0.65]);
        const blades = new THREE.Group();
        blades.position.set(0, 0, 0.66);
        machine.add(blades);
        for (let i = 0; i < 4; i++) {
          const blade = this.box(blades, '#e8fff4', [0, 0, 0], [2.1, 0.27, 0.09]);
          blade.rotation.z = i * Math.PI / 2;
        }
        this.sphere(blades, GOLD, [0, 0, 0.02], [0.13, 0.13, 0.06]);
        group.userData.blades = blades;
        if (obstacle.flip) {
          group.userData.machine = machine;
          const warning = this.label('바람 방향 바뀜!', CAMP.hazard, WHITE, 5); warning.visible = false;
          this.content.add(warning); group.userData.warning = warning;
        }
        const wind = new THREE.Group();
        wind.position.z = windOffset;
        group.add(wind);
        for (let i = 0; i < 9; i++) {
          const streak = this.mesh(wind, 'box', '#efffff', [0, 0.9 + (i % 3) * 0.72, 0], obstacle.axis === 'x' ? [1.1, 0.035, 0.055] : [0.055, 0.035, 1.1], { transparent: true, opacity: 0.52, depthWrite: false });
          streak.castShadow = false;
        }
        group.userData.wind = wind;
      } else {
        this.box(group, color, [0, h / 2, 0], [w, h, d]);
        for (let x = -w / 2 + 0.4; x < w / 2; x += 1.2) this.box(group, '#ede7ff', [x, h / 2, -d / 2 - 0.006], [0.13, h * 0.75, 0.025]);
        this.box(group, '#fff5da', [0, h - 0.12, 0], [w + 0.08, 0.17, d + 0.04]);
      }
      if(type==='crusher') {
        const warning=this.label('압축기 주의!',CAMP.hazard,WHITE,4.8); warning.position.set(0,4.5,0); warning.visible=false;
        this.content.add(warning); group.userData.warning=warning;
        for(const side of [-1,1]) this.box(this.content,CAMP.wood,[obstacle.x+side*(w/2+.35),3,obstacle.z],[.3,6,.3]);
      }
      if(type==='maze-wall') {
        const warning=this.label('벽이 돌아가요!',CAMP.hazard,WHITE,5); warning.position.set(0,h+1,0); warning.visible=false;
        this.content.add(warning); group.userData.warning=warning;
      }
      this.content.add(group);
      this.batchLocalMeshes(group, group.userData.sprinkler?.drops);
      this.obstacles.push({ data: obstacle, group });
    }
    for (const [i,checkpoint] of course.checkpoints.entries()) {
      const before=course.path[i] || {x:checkpoint.x,z:checkpoint.z-1};
      this.arch(checkpoint.z,'⚑ '+(i+1),'#344839',8,checkpoint.y,checkpoint.x,Math.atan2(checkpoint.x-before.x,checkpoint.z-before.z));
      this.ring(this.content,CAMP.helper,[checkpoint.x,checkpoint.y+.08,checkpoint.z],[3,3,.45],true);
    }
    const finish=course.finish;
    if(finish) {
      const previous=course.path.at(-2)||{x:finish.x,z:finish.z-1};
      const rotation=Math.atan2(finish.x-previous.x,finish.z-previous.z);
      this.arch(finish.z,'FINISH!',CAMP.edge,8,finish.y,finish.x,rotation);
      const mat=new THREE.Group(); mat.position.set(finish.x,finish.y+.05,finish.z); mat.rotation.y=rotation; this.content.add(mat);
      for(let i=0;i<8;i++) for(let j=0;j<2;j++) this.box(mat,(i+j)%2?CAMP.trim:CAMP.edge,[i-3.5,0,j*.7-.35],[1,.04,.7]);
    } else {
      this.box(this.content,'#416d62',[0,-4,6],[110,.15,110]);
    }
    this.flood=null;
    if(course.flood) {
      const centerZ=(course.bounds.minZ+course.bounds.maxZ)/2;
      this.flood=this.mesh(this.content,'box',course.flood.color,[0,course.flood.from,centerZ],[course.bounds.x*2+40,.2,course.bounds.maxZ-course.bounds.minZ+40],{transparent:true,opacity:.82,emissive:course.flood.color,emissiveIntensity:.55,depthWrite:false});
      this.flood.castShadow=false; this.flood.receiveShadow=false;
    }
    for(let i=0;i<course.path.length;i++) {
      const n=course.path[i];
      for(const side of [-1,1]) {
        const x=n.x+side*18, z=n.z;
        // 굽은 코스의 다른 구간이나 점프 바닥을 배경 나무가 가리지 않게 합니다.
        const coversFloor=course.platforms.some(p=>{
          const cos=Math.abs(Math.cos(p.rotation||0)), sin=Math.abs(Math.sin(p.rotation||0));
          return Math.abs(x-p.x)<(p.w*cos+p.d*sin)/2+3 && Math.abs(z-p.z)<(p.w*sin+p.d*cos)/2+3;
        });
        if(!coversFloor) this.tree(x,-5,z,1.5);
      }
    }
    this.finishY=finish?.y||0;
    this.nextFlag=this.label('다음 깃발',CAMP.helper,INK,4);
    this.nextFlag.visible=false; this.content.add(this.nextFlag);
    this.confetti = new THREE.Group();
    this.content.add(this.confetti);
    const confettiColors = ['#b85c37', '#ffcf54', '#61dfba', '#638364'];
    for (let i = 0; i < 36; i++) {
      const piece = this.box(this.confetti, confettiColors[i % 4], [0, 0, 0], [0.12, 0.21, 0.04]);
      piece.castShadow = false;
    }
    this.confetti.visible = false;
    this.iceTrail = new THREE.Group();
    for(let i=0;i<6;i++) for(const side of [-1,1]) this.box(this.iceTrail,'#a9cfca',[side*.3,.045,-i*.6],[.05*(1-i*.1),.012,.45]);
    this.batchLocalMeshes(this.iceTrail); this.iceTrail.visible=false; this.content.add(this.iceTrail);
    this.particles = new Particles(this.geometries.box, this.fxMaterial);
    this.content.add(this.particles.mesh);
    this.paintingCourse = false;
    if (course.ball) this.buildJellyBall();
    if (course.logWave) this.buildLogWave();
    this.batchStaticMeshes();
  }

  // 같은 형태·재질의 정적 장식만 구역별로 묶습니다. 움직이는 발판과 경고는 그대로 둡니다.
  batchStaticMeshes() {
    this.content.updateMatrixWorld(true);
    const batches = new Map();
    for (const root of this.content.children.filter(item => item.userData.batchStatic)) root.traverse(mesh => {
      if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material.transparent) return;
      const position = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
      const key = [Math.floor(position.x / 24), Math.floor(position.z / 24), mesh.geometry.uuid, mesh.material.uuid, mesh.castShadow, mesh.receiveShadow].join(':');
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push(mesh);
    });
    for (const meshes of batches.values()) {
      if (meshes.length < 2) continue;
      const first = meshes[0], batch = new THREE.InstancedMesh(first.geometry, first.material, meshes.length);
      batch.castShadow = first.castShadow; batch.receiveShadow = first.receiveShadow;
      meshes.forEach((mesh, i) => { batch.setMatrixAt(i, mesh.matrixWorld); mesh.removeFromParent(); });
      batch.computeBoundingSphere(); batch.matrixAutoUpdate = false;
      this.content.add(batch);
    }
  }

  setPlayers(rosterArray) {
    this.roster = rosterArray || [];
    if (this.mode !== 'race') return;
    const ids = new Set(this.roster.map(player => player.id));
    for (const [id, player] of this.players) if (!ids.has(id)) {
      player.group.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
        if (object.isSprite) { object.material.map?.dispose(); object.material.dispose(); }
      });
      this.content.remove(player.group, player.shadow, player.ring);
      this.players.delete(id);
    }
    for (const player of this.roster) {
      const existing = this.players.get(player.id);
      if (existing && existing.character === player.character && existing.color === player.color && existing.name === player.name && existing.team === player.team) continue;
      if (existing) {
        existing.group.traverse(object => { if (object.isInstancedMesh) object.dispose(); if (object.isSprite) { object.material.map?.dispose(); object.material.dispose(); } });
        this.content.remove(existing.group, existing.shadow, existing.ring);
      }
      const group = this.avatar(player.character, player.color);
      const team = TEAMS[player.team];
      const name = this.playerLabel(player.name + (player.id === this.playerId ? ' · 나' : ''), player.id === this.playerId, team);
      name.position.y = new THREE.Box3().setFromObject(group).max.y + 0.55;
      group.add(name);
      group.scale.setScalar(this.avatarScale);
      group.visible = false;
      this.content.add(group);
      const shadow = new THREE.Mesh(this.geometries.shadow, this.contactMaterial);
      shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = -2; shadow.visible = false; this.content.add(shadow);
      const ring = new THREE.Mesh(this.geometries.teamRing, this.teamMaterials[player.team] || this.teamMaterials[0]);
      ring.renderOrder = -1; ring.visible = false; ring.scale.setScalar(this.avatarScale); this.content.add(ring);
      this.players.set(player.id, { ...player, group, shadow, ring, label: name, current: null, target: existing?.target || null });
    }
  }

  updateState(state) {
    if (!state) return;
    if(this.course) this.course.collapsed = state.collapsed || (this.course.ball ? this.course.collapsed : {});
    const ids=new Set((state.players||[]).map(p=>p.id));
    for(const [id,p] of this.players) if(!ids.has(id)) { p.group.visible=false; p.shadow.visible=false; p.ring.visible=false; p.target=null; p.current=null; }
    this.stateTime = Number.isFinite(state.time) ? state.time : this.stateTime;
    this.stateReceived = performance.now();
    if (this.jellyBall) {
      const ball = this.jellyBall, previous = ball.sample, next = jellyBallState(this.course);
      const reset = !previous || (previous.returnAt >= 0 && next.returnAt < 0);
      const shown = reset ? next : ballPositionAt(previous, this.stateTime);
      ball.sample = { ...next, time: this.stateTime, correctionX: shown.x - next.x, correctionZ: shown.z - next.z };
      if (reset) {
        ball.mesh.position.set(next.x, this.course.ball.radius, next.z);
        ball.mesh.quaternion.identity();
      }
    }
    for (const player of state.players || []) {
      const rendered = this.players.get(player.id);
      if (!rendered || rendered.target===player) continue;
      if (rendered.target && !player.finished && player.springCount != null && player.springCount !== (rendered.target.springCount || 0) && player.fallCount === rendered.target.fallCount) {
        rendered.springAt = performance.now();
        if(player.springSource) this.springEffects.set(player.springSource, rendered.springAt);
      }
      if (rendered.target && state.epoch === this.fxEpoch) this.playEvents(rendered, rendered.target, player);
      rendered.target = player;
      const floor=player.grounded? supportAt(this.course,player.x,player.z,player.sampleTime ?? state.time,player.y+.1):null;
      rendered.drift = floor?.type === 'conveyor' ? conveyorVelocity(floor,this.stateTime,this.course.collapsed) : null;
      rendered.turning = floor?.type === 'rotating' || floor?.type === 'crown-bridge'
        ? this.course.platforms.find(p => p.id === floor.id) : null;
      rendered.group.visible = !player.eliminated;
      if (!rendered.current || Math.abs(rendered.current.z - player.z) > 15 || Math.abs(rendered.current.y - player.y) > 12) {
        rendered.current = { x: player.x, y: player.y, z: player.z, yaw: player.yaw || 0 };
        rendered.group.position.set(player.x, player.y, player.z);
      }
    }
    this.fxEpoch = state.epoch;
  }

  setActive(active) {
    if (this.active === active) return;
    this.active = active; this.syncAnimation();
  }

  syncAnimation() {
    cancelAnimationFrame(this.frame); this.frame = null;
    this.graphics.reset(); this.lastFrame = performance.now();
    if (!this.destroyed && this.active && this.inView && !document.hidden) this.frame = requestAnimationFrame(this.animate);
  }

  applyGraphics() {
    const size = GRAPHICS_LEVELS[this.graphics.level].shadowSize, enabled = size > 0;
    if (this.renderer.shadowMap.enabled !== enabled) {
      this.renderer.shadowMap.enabled = enabled;
      for (const material of [...this.materials.values(), ...this.fadedMaterials.values()]) material.needsUpdate = true;
    }
    if (size && size !== this.sun.shadow.mapSize.x) {
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(size, size);
    }
    this.resize();
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = renderPixelRatio(width, height, window.devicePixelRatio, this.graphics.level);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.graphics.reset();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.mode === 'preview') this.previewCamera();
  }

  animate(now) {
    if (this.destroyed) return;
    this.frame = requestAnimationFrame(this.animate);
    const interval = this.mode === 'preview' ? 1000 / 30 : 1000 / 60;
    const frameMs = now - this.lastFrame;
    if (frameMs < interval - 1) return;
    const dt = Math.min(frameMs / 1000, .06);
    this.lastFrame = now - (frameMs % interval < 1 ? frameMs % interval : 0);
    if (this.mode === 'race' && this.graphics.sample(frameMs)) this.applyGraphics();
    const t = now / 1000;
    if (this.mode === 'preview') {
      for (const item of this.previewCharacters) {
        item.model.position.y = item.y + Math.sin(t * 1.8 + item.phase) * 0.047;
        item.model.userData.body.rotation.z = Math.sin(t * 1.4 + item.phase) * 0.022;
        if (item.lead) item.model.userData.rightArm.rotation.z = 0.48 + Math.sin(t * 2.1) * 0.16;
      }
      for (const item of this.decorations) {
        item.mesh.position.y = item.baseY + Math.sin(t + item.phase) * 0.12;
        if (item.spin) item.mesh.rotation.y += dt * 0.32;
      }
    } else if (this.course) {
      const elapsed = Math.min((now - this.stateReceived) / 1000, 0.2);
      const serverTime = this.stateTime + elapsed;
      if (this.jellyBall) this.animateJellyBall(this.stateTime + (now - this.stateReceived) / 1000);
      const wave = this.logWave ? this.animateLogWave(serverTime) : null;
      for (const { data, group } of this.obstacles) {
        const pose = obstaclePose(data, serverTime, this.course);
        group.position.set(pose.x, pose.y ?? data.y ?? 0, pose.z);
        group.rotation.y = pose.rotation || 0;
        group.visible = pose.active !== false;
        if (group.userData.sprinkler) this.animateSprinkler(data, group.userData.sprinkler, pose.rotation, serverTime);
        if (group.userData.turnDoor) {
          const { lamp, signs, on, off } = group.userData.turnDoor;
          lamp.material = pose.speed || (pose.warning && (this.calm || Math.floor(serverTime * 6) % 2)) ? on : off;
          signs[0].visible = pose.warning && pose.direction < 0;
          signs[1].visible = pose.warning && pose.direction > 0;
        }
        if(data.type==='cushion') {
          const age=(now-(this.springEffects.get(data.id)??-Infinity))/1000;
          const pulse=age<.65?Math.sin(age/.65*Math.PI)*Math.exp(-age*2):0;
          group.scale.set(1+pulse*.2,1-pulse*.35,1+pulse*.2);
        }
        if(group.userData.warning) { group.userData.warning.visible=pose.warning; group.userData.warning.position.set(pose.x,(pose.y||0)+4.5,pose.z); }
        if (group.userData.rod) {
          const { mesh, base, along, face } = group.userData.rod, length = Math.abs(pose[along] - base[along]) - data.w / 2;
          mesh.visible = length > .5; mesh.scale.y = Math.max(.01, length);
          mesh.position[along] = base[along] + face * length / 2;
        }
        if (group.userData.swirl) group.userData.swirl.rotation.y = t * (1.2 + data.force / 60) * Math.sign(data.swirl ?? data.force);
        if (group.userData.blades) group.userData.blades.rotation.z = t * 12;
        const gust = data.type === 'fan' ? fanGust(data, serverTime).sign : 1;
        if (group.userData.machine) {
          // 바람이 바뀌면 선풍기도 반대편으로 옮겨 어느 쪽에서 부는지 보이게 합니다.
          const { machine } = group.userData, side = Math.sign(data.force) * gust;
          machine.position.x = -side * (data.w / 2 + 1.4); machine.rotation.y = side * Math.PI / 2;
        }
        if (group.userData.roll) group.userData.roll.rotation.x = pose.along / (data.w / 2);
        if (group.userData.wind) group.userData.wind.children.forEach((streak, i) => {
          const along = ((t * Math.sign(data.force) * gust * 4 + i * 1.73) % 1 + 1) % 1 - 0.5;
          streak.position.x = data.axis === 'x' ? along * data.w : ((i % 3) - 1) * data.w * 0.27;
          streak.position.z = data.axis === 'x' ? ((i % 3) - 1) * data.d * 0.27 : along * data.d;
        });
      }
      if (this.flood) { this.flood.position.y = floodLevel(this.course, serverTime) - .1 + Math.sin(t * 2) * .03; }
      const focus=this.players.get(this.followId || this.playerId)?.target;
      for (const { data, group } of this.platforms) {
        const pose=platformPose(data,serverTime,this.course.collapsed,this.course); group.position.set(pose.x,pose.y,pose.z);
        if (data.type === 'log-raft') {
          const tilt = logWaveTilt(data, wave);
          group.rotation.x = (wave?.dz ?? 0) * tilt;
          group.rotation.z = -(wave?.dx ?? 0) * tilt;
        }
        if(data.type==='rotating') group.rotation.y=pose.rotation;
        if (group.userData.hole) {
          const { center, cover, normal, alert } = group.userData.hole;
          center.visible = !pose.innerRadius;
          cover.material = pose.warning ? alert : normal;
        }
        if (group.userData.crownBridge) {
          const { arrow, lamp, warning, open, off, on } = group.userData.crownBridge;
          const flash = this.calm || Math.floor(serverTime * 6) % 2;
          group.rotation.y = pose.rotation;
          warning.visible = pose.warning;
          lamp.material = pose.turning || (pose.warning && flash) ? on : off;
          arrow.material = pose.warning ? (flash ? on : off) : pose.toSummit && !pose.turning ? open : off;
        }
        if (group.userData.raft) {
          const view = group.userData.raft;
          const { depth, count, overloaded } = raftState(data, this.course.collapsed);
          const flash = this.calm || Math.floor(serverTime * 5) % 2;
          const color = overloaded ? (flash ? '#ff942f' : '#a24e28') : depth > 0 ? '#82dc78' : GOLD;
          view.rails.children[0].material = this.material(color, overloaded ? {emissive:color,emissiveIntensity:.55} : {});
          const status = overloaded ? '과적' : depth > 0 ? '복구' : '뗏목';
          if (view.count !== count || view.status !== status) {
            const background = overloaded ? '#7b3125' : depth > 0 ? '#315b37' : INK;
            this.label(status + ' ' + count + ' / ' + data.capacity, background, WHITE, 3.8, view.label);
            view.count = count;
            view.status = status;
          }
        }
        if(data.type==='seesaw') {
          group.rotation.z=Math.atan2(pose.rise,pose.run);
          group.scale.x=Math.hypot(pose.run,pose.rise)/pose.run;
        }
        if(group.userData.fabric) {
          const age=(now-(this.springEffects.get(data.id)??-Infinity))/1000;
          group.userData.fabric.position.y=age<.6?-.3*Math.sin(age/.6*Math.PI)*Math.exp(-age*2):0;
        }
        if(group.userData.belt) {
          const belt=group.userData.belt, {mesh,marks,cos,sin}=belt, matrix=this.beltMatrix;
          const velocity=conveyorVelocity(data,serverTime,this.course.collapsed);
          const direction=belt.direction={x:velocity.x*cos-velocity.z*sin,z:velocity.x*sin+velocity.z*cos};
          const w=data.w-2,d=data.d-2;
          let offsetX=direction.x*serverTime, offsetZ=direction.z*serverTime;
          if (data.reverseBy) {
            const {warning,reversed}=beltReversal(data,serverTime,this.course.collapsed);
            belt.lamp.material = reversed || (warning && (this.calm || Math.floor(serverTime * 6) % 2)) ? belt.lit : belt.unlit;
            belt.label.visible = warning;
            mesh.material = warning ? belt.warningMarks : belt.normalMarks;
            // 방향을 바꿀 때 화살표가 위치를 건너뛰지 않게 이동량을 이어갑니다.
            offsetX=belt.offsetX=(belt.offsetX+direction.x*dt)%w;
            offsetZ=belt.offsetZ=(belt.offsetZ+direction.z*dt)%d;
          }
          matrix.rotation.set(0,Math.atan2(direction.x,direction.z),0); matrix.scale.set(1,1,1);
          marks.forEach((mark,i)=>{
            matrix.position.set(((mark.x+offsetX)%w+w)%w-w/2,.09,((mark.z+offsetZ)%d+d)%d-d/2);
            matrix.updateMatrix(); mesh.setMatrixAt(i,matrix.matrix);
          });
          mesh.instanceMatrix.needsUpdate=true;
        }
        if (group.userData.button) {
          const {pad,bar,ready,cooling}=group.userData.button;
          const door = data.type === 'door-switch' ? this.course.door : null;
          const {cooldown}=door ? turnDoorState(door,serverTime,this.course.collapsed) : beltReversal(data,serverTime,this.course.collapsed);
          pad.material = cooldown > 0 ? cooling : ready;
          bar.visible = cooldown > 0;
          const width=data.w-.5;
          bar.scale.x=width*Math.min(1,cooldown/(door ? DOOR_LOCKOUT : BELT_COOLDOWN));
          bar.position.x=(bar.scale.x-width)/2;
        }
        if (['disappear','collapse','sink','signal'].includes(data.type)) {
          const timing = platformTiming(data, serverTime, this.course.collapsed, this.course.seed);
          group.visible = timing.active;
          if (group.userData.jelly) group.userData.jelly.material = timing.warning && Math.floor(serverTime * 6) % 2
            ? this.material(CAMP.hazard, { emissive: CAMP.hazard, emissiveIntensity: .5 }) : group.userData.jellyMaterial;
          if (group.userData.warning) {
            group.userData.warning.visible = timing.warning;
            group.userData.warningBar.scale.x = (data.w - 1) * Math.max(0.01, Math.min(1, timing.remaining / (data.warningDuration ?? 1)));
            group.userData.warningBar.visible = timing.warning;
          }
        }
        if (data.openAt || (data.sinkAt && data.type === 'log-raft')) {
          const timing = platformTiming(data, serverTime);
          group.visible = timing.active;
          const soon = data.openAt ? !timing.active && timing.remaining <= 3 : timing.warning;
          if (soon && !group.userData.notice) {
            const notice = this.label(data.openAt ? '곧 길이 열려요!' : '곧 가라앉아요!', data.openAt ? '#2f6f4f' : '#a24e28', '#fff1cf', data.openAt ? 4.6 : 4);
            notice.position.set(data.x, data.y + 1.6, data.z); notice.material.depthTest = false;
            this.content.add(notice); group.userData.notice = notice;
          }
          if (group.userData.notice) group.userData.notice.visible = soon;
        }
        const faded=layerFaded(this.course.id,data.y,focus?.y);
        if(!!group.userData.faded!==faded) this.fadeLayer(group,faded);
        if(faded && group.userData.warning) { group.userData.warning.visible=false; group.userData.warningBar.visible=false; }
      }
      // 큰 충격 직후 아주 잠깐 화면 속 움직임을 멈춰 맞은 느낌을 줍니다. 서버 진행은 그대로입니다.
      const stopped = now < this.hitStopUntil;
      const alpha = stopped ? 0 : 1 - Math.exp(-16 * dt);
      for (const player of this.players.values()) {
        if (!player.target || !player.current || player.target.eliminated) { player.shadow.visible = false; player.ring.visible = false; continue; }
        const target = player.target, current = player.current;
        const sample = target.sampleTime ?? this.stateTime, disc = this.course.platforms[0];
        const age = Math.max(0, serverTime - sample);
        // 개방 직전 받은 좌표는 덮개가 사라진 시각까지만 바닥을 따라 옮깁니다.
        const opening = overHole(disc, target, serverTime) && sample < disc.hole.sinkAt;
        const extrapolate = !target.finished && !target.eliminated && !target.bumpTime
          ? Math.min(age, .16, opening ? disc.hole.sinkAt - sample : Infinity) : 0;
        let bridgeX = 0, bridgeZ = 0;
        if (player.turning && extrapolate) {
          const turn = platformTurn(player.turning, sample + extrapolate, extrapolate);
          const dx = target.x - player.turning.x, dz = target.z - player.turning.z;
          bridgeX = dx * (Math.cos(turn) - 1) + dz * Math.sin(turn);
          bridgeZ = dz * (Math.cos(turn) - 1) - dx * Math.sin(turn);
        }
        current.x += (target.x + bridgeX + ((target.vx || 0)+(player.drift?.x||0)) * extrapolate - current.x) * alpha;
        current.y += (target.y + (target.vy || 0) * extrapolate - current.y) * alpha;
        current.z += (target.z + bridgeZ + ((target.vz || 0)+(player.drift?.z||0)) * extrapolate - current.z) * alpha;
        const angle = Math.atan2(Math.sin((target.yaw || 0) - current.yaw), Math.cos((target.yaw || 0) - current.yaw));
        current.yaw += angle * alpha;
        player.group.position.set(current.x, current.y, current.z);
        const rig = player.group.userData;
        rig.body.rotation.y = current.yaw;
        const own = player.id === this.playerId || player.id === this.followId;
        const distance = this.camera.position.distanceTo(player.group.position);
        const threshold = GRAPHICS_LEVELS[this.graphics.level].detailDistance;
        const far = !own && distance > threshold + (player.far ? -3 : 3);
        if (far !== player.far) {
          for (const mesh of rig.meshes) mesh.geometry = (far && this.lowGeometries[mesh.userData.shape]) || this.geometries[mesh.userData.shape];
          player.far = far;
        }
        player.shadow.visible = !this.renderer.shadowMap.enabled;
        const teamGround = Number.isInteger(player.team) && !opening ? (target.grounded ? { y: current.y } : supportAt(this.course, current.x, current.z, serverTime, current.y + .1)) : null;
        player.ring.visible = !!teamGround && current.y - teamGround.y < 10;
        if (teamGround) player.ring.position.set(current.x, teamGround.y + .045, current.z);
        if (player.shadow.visible) {
          const ground = !opening && target.grounded ? { y: current.y } : own ? supportAt(this.course, current.x, current.z, serverTime, current.y + .1) : null;
          player.shadow.visible = !!ground && current.y - ground.y < 10;
          if (ground) { player.shadow.position.set(current.x, ground.y + .035, current.z); player.shadow.scale.setScalar(this.avatarScale / (1 + Math.max(0, current.y - ground.y) * .12)); }
        }
        if (far && now - (player.poseAt || 0) < 100) continue;
        player.poseAt = now;
        const speed = Math.hypot(target.vx || 0, target.vz || 0);
        const skating = target.grounded && target.surface === 1 && speed > 1;
        const running = target.grounded && speed > 0.3 && !skating;
        if (this.particles && !far && !target.finished) {
          const rushing = own ? rushFactor(speed) : 0;
          if (rushing > .15 && now - (player.sparkAt || 0) > 45) { player.sparkAt = now; this.particles.emit('spark', current.x, current.y + .6, current.z); }
          else if (running && speed > 7 && now - (player.puffAt || 0) > (own ? 110 : 220)) { player.puffAt = now; this.particles.emit('puff', current.x, current.y, current.z); }
        }
        const stride = running ? Math.sin(t * 13 + current.z * 0.2) * Math.min(speed / 9, 0.65) : 0;
        rig.leftFoot.position.z = 0.12 + stride * 0.27;
        rig.rightFoot.position.z = 0.12 - stride * 0.27;
        rig.leftFoot.position.y = 0.19 + Math.max(0, stride) * 0.14;
        rig.rightFoot.position.y = 0.19 + Math.max(0, -stride) * 0.14;
        rig.leftArm.rotation.x = stride;
        rig.rightArm.rotation.x = -stride;
        rig.body.position.y = running ? Math.abs(stride) * 0.07 : 0;
        rig.body.rotation.x = !target.grounded && target.diveCooldown > 0.85 ? -0.65 : 0;
        rig.body.rotation.z = target.finished ? Math.sin(t * 5) * 0.08 : target.bumpTime > 0 ? Math.sin(t * 40) * target.bumpTime * 0.9 : 0;
        if(skating) { rig.body.rotation.x=.12; rig.body.rotation.z=Math.sin(t*4)*.1; }
        const springAge=(now-(player.springAt??-Infinity))/1000;
        const stretch=springAge<.7?Math.sin(springAge/.7*Math.PI)*Math.exp(-springAge):0;
        rig.body.scale.set(1-stretch*.16,1+stretch*.35,1-stretch*.16);
        rig.leftArm.rotation.z = target.finished ? -2.25 : target.grounded ? -0.25 : -1.05;
        rig.rightArm.rotation.z = target.finished ? 2.25 : target.grounded ? 0.25 : 1.05;
        if(skating) {rig.leftArm.rotation.z=-.9;rig.rightArm.rotation.z=.9;}
      }
      const local = this.players.get(this.followId || this.playerId);
      this.iceTrail.visible=!!local?.target?.grounded && local.target.surface===1 && Math.hypot(local.target.vx,local.target.vz)>2;
      if(this.iceTrail.visible && local.current) {
        this.iceTrail.position.set(local.current.x,local.current.y,local.current.z);
        this.iceTrail.rotation.y=Math.atan2(local.target.vx,local.target.vz);
        this.iceTrail.scale.z=Math.min(1.5,Math.hypot(local.target.vx,local.target.vz)/8);
      }
      if (Date.now() < this.introEnd) {
        const progress = Math.max(0, Math.min(1, (Date.now() - this.introStart) / 3000));
        const along=matchMedia('(prefers-reduced-motion: reduce)').matches?0:progress*(this.course.path.length-1);
        const index=Math.floor(along), a=this.course.path[index], b=this.course.path[Math.min(index+1,this.course.path.length-1)], fraction=along-index;
        const point={x:a.x+(b.x-a.x)*fraction,y:a.y+(b.y-a.y)*fraction,z:a.z+(b.z-a.z)*fraction};
        this.camera.position.set(point.x,point.y+30,point.z-22); this.camera.lookAt(point.x,point.y,point.z);
        this.sun.position.set(point.x-16,point.y+28,point.z+13); this.sun.target.position.set(point.x,point.y,point.z);
        this.cameraReady = false;
      } else if (local?.current) {
        const point = local.current;
        const y = Math.max(-0.5, point.y);
        const desired = this.desiredCamera.set(point.x, y + 18, point.z - 15);
        if (!this.cameraReady) { this.cameraBase.copy(desired); this.cameraReady = true; }
        if (!stopped) this.cameraBase.lerp(desired, 1 - Math.exp(-5 * dt));
        const jolt = this.shake.step(dt, t);
        this.camera.position.set(this.cameraBase.x + jolt.x, this.cameraBase.y + jolt.y, this.cameraBase.z);
        this.camera.lookAt(point.x, y + .8, point.z + 1);
        // 부스터·내리막처럼 평소보다 빠를 때만 시야를 넓혀 속도감을 줍니다.
        const moving = local.target && !local.target.finished && !local.target.eliminated && !this.calm;
        const rush = moving ? rushFactor(Math.hypot(local.target.vx || 0, local.target.vz || 0)) : 0;
        this.rush += (rush - this.rush) * (1 - Math.exp(-(rush > this.rush ? 7 : 3) * dt));
        const fov = 48 + this.rush * 9;
        if (Math.abs(fov - this.camera.fov) > .02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
        this.setRush(this.rush);
        this.sun.position.set(point.x - 16, 28, point.z + 13);
        this.sun.target.position.set(point.x, 0, point.z + 12);
        const next=this.course.checkpoints[(local.target?.checkpoint??-1)+1] || this.course.finish;
        this.nextFlag.visible=!!next && !local.target?.finished && !local.target?.eliminated;
        if(next) this.nextFlag.position.set(next.x,next.y+5.7+Math.sin(t*3)*.2,next.z);
        if (this.confetti) this.confetti.visible = !!local.target?.finished;
        if (local.target?.finished && this.confetti) {
          this.confetti.children.forEach((piece, i) => {
            piece.position.set((this.course.finish?.x||0) + Math.sin(i * 4.71) * 5, this.finishY + 1 + ((i * 0.43 - t * 1.5) % 6 + 6) % 6, this.course.finishZ + Math.cos(i * 5.41) * 3);
            piece.rotation.set(t + i, t * 0.7 + i, t * 1.1 + i);
          });
        }
      }
      if (wave?.warning) this.placeLogWaveLabel();
      this.particles?.update(dt);
      for (const player of this.players.values()) {
        const distance = this.camera.position.distanceTo(player.group.position);
        const own = player.id === this.playerId, watching = player.id === this.followId;
        const height = (own || watching ? 32 : 24) * 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * distance / Math.max(1, this.canvas.clientHeight);
        player.label.scale.set(height * player.label.userData.aspect / this.avatarScale, height / this.avatarScale, 1);
        player.label.visible = own || watching || distance < 52;
        if (player.emote) {
          const size = height * 1.9 / this.avatarScale;
          player.emote.visible = player.label.visible && performance.now() < player.emoteUntil;
          player.emote.scale.set(size, size, 1);
          player.emote.position.y = player.label.position.y + height * 2.4 / this.avatarScale; // 내려다보는 각도만큼 더 띄웁니다
        }
      }
    }
    if (this.canvas.clientWidth && this.canvas.clientHeight) this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.clearContent();
    for (const geometry of [...Object.values(this.geometries), ...Object.values(this.lowGeometries)]) geometry.dispose();
    this.contactMaterial.dispose(); this.fxMaterial.dispose();
    for (const texture of this.emoteTextures?.values() || []) texture.dispose();
    for (const material of this.teamMaterials) material.dispose();
    for (const material of [...this.materials.values(), ...this.fadedMaterials.values()]) material.dispose();
    this.renderer.dispose();
  }
}
