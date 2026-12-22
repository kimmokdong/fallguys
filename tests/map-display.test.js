import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GameScene } from '../public/scene.js';
import { MAPS, createCourse, createRacer, platformPose, stepPlayers, supportAt } from '../public/world.js';

// WebGL과 글꼴만 생략하고 실제 장면의 배치와 프레임 갱신을 실행합니다.
function sceneFor(id, seed) {
  const scene = Object.create(GameScene.prototype);
  Object.assign(scene, {
    course: createCourse(id, 'race', seed), mode: 'race', platforms: [], obstacles: [], players: new Map(),
    springEffects: new Map(), materials: new Map(), fadedMaterials: new Map(), content: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(), canvas: { clientWidth: 0, clientHeight: 0 }, geometries: {}, lowGeometries: {},
    fxMaterial: new THREE.MeshBasicMaterial(), graphics: { level: 1, sample() { return false; } },
    renderer: { shadowMap: { enabled: true }, render() {} }, tree() {}, arch() {},
    label(text) { const label = new THREE.Sprite(); label.name = text; return label; },
  });
  for (const shape of ['arrow','sphere','box','cone','cylinder','capsule','torus']) scene.geometries[shape] = new THREE.BoxGeometry();
  scene.buildCourse();
  scene.tick = (time, age = 0) => {
    scene.stateTime = time; scene.stateReceived = time * 1000;
    const now = scene.stateReceived + age * 1000;
    scene.lastFrame = now - 42;
    scene.animate(now);
  };
  return scene;
}

test.before(() => { globalThis.requestAnimationFrame = () => {}; });
test.after(() => { delete globalThis.requestAnimationFrame; });

test('왕관 다리의 경고등·문구·계단 안내와 탑승자 위치 예측이 좌우로 뒤집힌다', () => {
  for (const seed of [0, 1]) {
    const s = sceneFor('chaos-crown', seed), bridge = s.course.crownBridge, sign = seed ? -1 : 1;
    const { group } = s.platforms.find(p => p.data === bridge);
    const { lamp, warning, arrow } = group.userData.crownBridge;
    const stairs = s.content.getObjectByName('바깥 계단');
    const exit = s.content.children.find(o => o.userData.shape === 'arrow' && o.position.z === stairs.position.z);
    s.tick(5.5);
    assert.ok(warning.visible);
    assert.equal(arrow.position.x, bridge.x);
    assert.equal(lamp.position.x, sign * 26.2);
    assert.equal(warning.position.x, lamp.position.x);
    assert.equal(stairs.position.x, sign * 17.5);
    assert.equal(exit.position.x, stairs.position.x);
    assert.equal(Math.sin(exit.rotation.y), -sign);
    for (const mark of [warning, stairs]) assert.ok(supportAt(s.course, mark.position.x, mark.position.z, 5.5));

    // 7초의 위치를 받아 0.1초 뒤 화면에서 다리와 같은 쪽으로 예측하는지 봅니다.
    const rider = s.avatar(), angle = platformPose(bridge, 7).rotation;
    const label = s.label('탑승자'); label.userData.aspect = 1; s.avatarScale = 1;
    s.players.set('rider', { id: 'rider', group: rider, shadow: {}, ring: {}, label });
    const x = bridge.x + 5 * Math.sin(angle), z = bridge.z + 5 * Math.cos(angle);
    s.updateState({ time: 7, players: [{ id: 'rider', x, y: bridge.y, z, grounded: true }] });
    s.tick(7, .1);
    assert.ok(!warning.visible && group.rotation.y * sign < 0);
    const predicted = bridge.x + 5 * Math.sin(group.rotation.y);
    assert.ok(Math.abs(rider.position.x - THREE.MathUtils.lerp(x, predicted, 1 - Math.exp(-16 * .042))) < 1e-9);
  }
});

test('스프링클러 예고 화살표는 물줄기의 회전 방향을 가리킨다', () => {
  for (const seed of [0, 1]) {
    const s = sceneFor('jelly-garden', seed), { data, group } = s.obstacles.find(o => o.data.type === 'sprinkler');
    const { guide, arrow } = group.userData.sprinkler;
    s.tick(3);
    const angle = guide.rotation.y + group.rotation.y;
    const tangent = new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle)).multiplyScalar(Math.sign(data.speed));
    assert.ok(arrow.getWorldDirection(new THREE.Vector3()).dot(tangent) > .999);
  }
});

test('소용돌이 중심 앞에서 표시가 도는 방향과 주자가 밀리는 방향이 같다', () => {
  for (const seed of [0, 1]) {
    const s = sceneFor('choco-swamp', seed), { data, group } = s.obstacles.find(o => o.data.type === 'vortex');
    const { swirl } = group.userData;
    s.tick(1);
    const before = swirl.rotation.y;
    s.tick(1.1);
    const p = Object.assign(createRacer(), { x: data.x, z: data.z - 3 });
    stepPlayers([p], [{}], s.course, 1, 1 / 90);
    // Three.js에서 -Z 쪽 점을 Y축으로 양의 각도만큼 돌리면 -X 쪽으로 갑니다.
    assert.ok(-Math.sin(swirl.rotation.y - before) * p.vx > 0);
  }
});

test('코스 지도는 개방 예정인 다리와 부스터에만 반투명 점선을 그린다', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const art = Function('escapeHTML', src.slice(src.indexOf('const projectionCache'), src.indexOf('function mapOptions')) + ';return mapArt')(s => s);
  for (const map of MAPS.filter(m => m.rules.includes('race'))) {
    const course = createCourse(map.id), svg = art(map, 0, course);
    const tiles = svg.match(/<rect x="[^>]+>/g) || [];
    assert.equal(tiles.length, course.platforms.length, map.id);
    course.platforms.forEach((tile, i) => {
      assert.equal(tiles[i].includes('stroke-dasharray='), !!tile.openAt, map.id);
      assert.equal(/fill-opacity="0?\.\d+"/.test(tiles[i]), !!tile.openAt, map.id);
    });
  }
});
