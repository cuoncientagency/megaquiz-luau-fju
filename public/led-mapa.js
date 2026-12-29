// Mapa de São Paulo do telão, em 3D (Three.js): blocos que sobem e descem e uma luz por jogador.
// Quando não há WebGL ou o modo leve está ligado, FlatMap desenha o mesmo mapa em 2D com a mesma interface.
import { WebGLRenderer, Scene, PerspectiveCamera, Shape, Vector2, Path, ExtrudeGeometry, Mesh, Group, ShaderMaterial, BufferGeometry, BufferAttribute,
  LineSegments, LineBasicMaterial, Points, AdditiveBlending, Color, PlaneGeometry, BoxGeometry, MeshBasicMaterial, DoubleSide, Vector3, CylinderGeometry } from 'three';
import { gsap } from 'gsap';
import { AREAS, DIVISAS, HOLES, TEMPLO } from './mapa-sp.js';
import { BLOCK_IDS } from '../worker/blocos.js';

export const TONES = { abc: '#00c9b1', diadema: '#efe7ff', guarulhos: '#5cf07a', itaquera: '#ff4a5f', jundiai: '#c9f03d', mogi: '#d9a066', osasco: '#b48cff', sbc: '#5b95ff', templo: '#ffc940', leste: '#ff4fc3', norte: '#38d6ff', sul: '#ff7a3d' };
const COUNT = BLOCK_IDS.length;
const TEMPLE = BLOCK_IDS.indexOf('templo');
const pairs = flat => { const list = []; for (let i = 0; i < flat.length; i += 2) list.push([flat[i], flat[i + 1]]); return list; };
const rings = Object.fromEntries(BLOCK_IDS.map(id => [id, AREAS[id].map(pairs)]));
const lines = DIVISAS.map(pairs);

function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit;
  }
  return hit;
}
// Dentro do bloco e fora do bloco que ele cerca (Itaquera, na Zona Leste).
const within = (id, point) => rings[id].some(ring => inside(point, ring)) && !(HOLES[id] && rings[HOLES[id]].some(ring => inside(point, ring)));
const areaOf = ring => Math.abs(ring.reduce((sum, [x, y], at) => { const [nx, ny] = ring[(at + 1) % ring.length]; return sum + x * ny - nx * y; }, 0) / 2);
const boxes = Object.fromEntries(BLOCK_IDS.map(id => {
  const points = rings[id].flat();
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  return [id, { ...box, cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, w: box.x1 - box.x0, h: box.y1 - box.y0 }];
}));

// Lugares dos jogadores em cada bloco: malha hexagonal dentro do contorno, em ordem embaralhada (sempre a mesma).
// Quando os lugares acabam, começa outra camada por cima: a luz do jogador nunca muda de lugar.
// A distância acompanha o tamanho do bloco: cerca de 700 lugares por camada em cada um.
const slots = Object.fromEntries(BLOCK_IDS.map((id, at) => {
  const { x0, x1, y0, y1 } = boxes[id];
  const step = Math.max(.24, Math.min(1.1, Math.sqrt(rings[id].reduce((sum, ring) => sum + areaOf(ring), 0) / 600)));
  const list = [];
  for (let row = 0, y = y0; y <= y1; row++, y += step * .866) {
    for (let x = x0 + (row % 2) * step / 2; x <= x1; x += step) {
      if (id === 'templo' && Math.hypot(x - TEMPLO[0], y - TEMPLO[1]) < .95) continue;   // espaço do Templo
      if (within(id, [x, y])) list.push([x, y]);
    }
  }
  let seed = 7919 * (at + 1);
  for (let i = list.length - 1; i > 0; i--) {
    seed = (seed * 48271) % 2147483647;
    const j = seed % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return [id, list];
}));

const LAYER = .5;
// Lugar de cada jogador: people = [[nome, bloco, pontos]...]. place[i] = [x, y, camada, bloco].
function seat(people, place, counts) {
  for (let i = place.length; i < people.length; i++) {
    const block = people[i][1];
    const list = slots[BLOCK_IDS[block]];
    const nth = counts[block]++;
    const [x, y] = list[nth % list.length];
    place.push([x, y, Math.floor(nth / list.length), block]);
  }
}

// Âncora do rótulo de cada bloco (km) e altura extra.
export const ANCHORS = {
  abc: [23, -5, 1], diadema: [-4.5, -3.5, 1], guarulhos: [14, 32, 1], itaquera: [15, 8.5, 1], jundiai: [-23, 42.5, 1], mogi: [38, 13, 1], osasco: [-24, 14, 1],
  sbc: [7, -15, 1], templo: [TEMPLO[0], TEMPLO[1], 14], leste: [18, 18.5, 1], norte: [-11, 25.5, 1], sul: [-13, -15, 1],
};

const state = () => ({ x: 0, y: -1, distance: 118, pitch: .92, shift: 0, lift: 0, heights: Array(COUNT).fill(1.2), dim: Array(COUNT).fill(1) });
// Enquadramento: cidade inteira ou um bloco. shift: desloca o mapa na tela (fração da largura) para dar lugar ao texto.
function frameFor(block, { shift = 0, lift = 0, zoom = 1, aspect = 16 / 9 } = {}) {
  const narrow = Math.max(1, 1.15 / aspect);
  if (!block) return { x: 6, y: 6, distance: 168 / zoom * narrow, pitch: .76, shift, lift };
  const box = boxes[block];
  const size = Math.max(box.w * 1.15, box.h * .95, 16);
  return { x: box.cx, y: box.cy, distance: size * 2.5 / zoom * narrow, pitch: .72, shift, lift };
}

class Base {
  constructor(canvas, still) {
    this.canvas = canvas;
    this.still = still;
    this.view = state();
    this.place = [];
    this.counts = Array(COUNT).fill(0);
    this.people = [];
    this.running = false;
    this.reach = 1;   // altura extra da etiqueta do Templo
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
  }
  setPeople(people, fresh) {
    if (fresh || people.length < this.place.length) { this.place = []; this.counts = Array(COUNT).fill(0); }
    this.people = people;
    const before = this.place.length;
    seat(people, this.place, this.counts);
    this.peopleChanged(before, fresh);
  }
  focus(block, options = {}) {
    const target = frameFor(block, { ...options, aspect: this.width / this.height || 16 / 9 });
    const time = this.still || options.instant ? 0 : 2;
    gsap.to(this.view, { ...target, duration: time, ease: 'power3.inOut', overwrite: 'auto', onUpdate: () => this.touch() });
    gsap.to(this.view.dim, { ...BLOCK_IDS.map(id => !block || id === block ? 1 : .16), duration: time * .6, overwrite: true });
  }
  heights(values) {
    gsap.to(this.view.heights, { ...values, duration: this.still ? 0 : 1.8, ease: 'back.out(1.3)', overwrite: true, onUpdate: () => this.touch() });
  }
  spot(index) { return this.place[index]; }
  touch() {}
  wave() {}
}

class DeepMap extends Base {
  constructor(canvas, still) {
    super(canvas, still);
    const cores = navigator.hardwareConcurrency || 4;
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: cores >= 6, powerPreference: 'high-performance' });
    this.ratio = Math.min(devicePixelRatio, cores >= 8 ? 1.5 : 1);
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(32, 16 / 9, 1, 600);
    this.world = new Group();
    this.world.rotation.x = -Math.PI / 2;
    this.scene.add(this.world);
    this.uniforms = { time: { value: 0 }, wave: { value: -99 }, heights: { value: this.view.heights }, dim: { value: this.view.dim }, pixel: { value: 1 }, glow: { value: 1 } };
    this.tones = BLOCK_IDS.map(id => new Color(TONES[id]));
    this.sea();
    this.blocks = BLOCK_IDS.map((id, index) => this.block(id, index));
    this.temple();
    this.points = null;
    this.loop = this.loop.bind(this);
    this.resize();
  }

  // Água em volta da cidade: ondas de luz que saem do mapa e somem no escuro.
  sea() {
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vP; uniform float time;
        void main() {
          vec2 p = vP * vec2(1.0, .72);
          float r = length(p + vec2(0.0, 1.0));
          float bend = sin(p.x * .09 + time * .22) * 3.2 + sin(p.y * .13 - time * .17) * 2.6 + sin((p.x + p.y) * .05 + time * .1) * 3.0;
          float ring = abs(fract((r + bend) * .16 - time * .07) - .5) * 2.0;
          float line = smoothstep(.93, 1.0, ring);
          float soft = smoothstep(.45, 1.0, ring) * .13;
          vec3 color = mix(vec3(.12, .62, .95), vec3(1.0, .36, .42), smoothstep(-55.0, 60.0, p.x - p.y * .5));
          float fade = smoothstep(105.0, 26.0, r);
          gl_FragColor = vec4(color, (line * .5 + soft) * fade);
        }`,
    });
    const mesh = new Mesh(new PlaneGeometry(260, 260), material);
    mesh.position.z = -.4;
    this.world.add(mesh);
  }

  block(id, index) {
    const color = this.tones[index];
    const shape = rings[id].map(ring => new Shape().setFromPoints(ring.map(([x, y]) => new Vector2(x, y))));
    if (HOLES[id]) for (const ring of rings[HOLES[id]]) shape[0].holes.push(new Path().setFromPoints(ring.map(([x, y]) => new Vector2(x, y))));
    const geometry = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
    const uniforms = { ...this.uniforms, color: { value: color }, index: { value: index }, own: { value: 1 } };
    const vertexShader = 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
    const top = new ShaderMaterial({ uniforms, vertexShader, fragmentShader: `
      varying vec3 vP; uniform vec3 color; uniform float time; uniform float own;
      void main() {
        float sweep = smoothstep(.985, 1.0, sin(vP.y * .22 + vP.x * .1 - time * .7));
        float grain = step(.93, fract(vP.x * 1.1)) + step(.93, fract(vP.y * 1.1));
        vec3 base = mix(vec3(.027, .024, .1), color, .17 + grain * .035 + sweep * .1);
        gl_FragColor = vec4(mix(vec3(.02, .018, .07), base, own), 1.0);
      }` });
    const side = new ShaderMaterial({ uniforms, vertexShader, side: DoubleSide, fragmentShader: `
      varying vec3 vP; uniform vec3 color; uniform float own;
      void main() { gl_FragColor = vec4(mix(vec3(.02, .018, .07), mix(color * .1, color * .85, pow(vP.z, 2.4)), .12 + own * .88), 1.0); }` });
    const mesh = new Mesh(geometry, [top, side]);
    const border = [];
    for (const ring of rings[id]) ring.forEach((point, at) => { const next = ring[(at + 1) % ring.length]; border.push(point[0], point[1], 1.01, next[0], next[1], 1.01); });
    const inner = [];
    for (const line of lines) {
      if (!within(id, line[Math.floor(line.length / 2)])) continue;
      for (let at = 1; at < line.length; at++) inner.push(...line[at - 1], 1.01, ...line[at], 1.01);
    }
    const segments = (list, opacity) => {
      const lineGeometry = new BufferGeometry();
      lineGeometry.setAttribute('position', new BufferAttribute(new Float32Array(list), 3));
      const line = new LineSegments(lineGeometry, new LineBasicMaterial({ color, transparent: true, opacity }));
      line.userData.opacity = opacity;
      mesh.add(line);
      return line;
    };
    const drawn = [segments(border, 1), segments(inner, .26)];
    this.world.add(mesh);
    return { mesh, uniforms, drawn };
  }

  // O Templo: caixa dourada com colunas e um facho de luz.
  temple() {
    const group = new Group();
    const gold = new MeshBasicMaterial({ color: '#ffe3a0' });
    const shade = new MeshBasicMaterial({ color: '#b9812c' });
    const box = (w, d, h, x, y, z, material) => { const mesh = new Mesh(new BoxGeometry(w, d, h), material); mesh.position.set(x, y, z + h / 2); group.add(mesh); };
    box(1.5, 1.2, .16, 0, 0, 0, shade);
    box(1.12, .8, 1.15, 0, .1, .16, shade);
    for (let i = 0; i < 6; i++) box(.1, .1, 1.15, -.51 + i * .204, -.38, .16, gold);
    box(1.3, 1.02, .16, 0, 0, 1.31, gold);
    const beam = new Mesh(new CylinderGeometry(.5, .5, 26, 24, 1, true), new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: this.uniforms,
      vertexShader: 'varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vY; uniform float time; uniform float dim[' + COUNT + ']; void main() { gl_FragColor = vec4(1.0, .8, .32, pow(1.0 - vY, 2.2) * (.3 + .06 * sin(time * 1.6)) * dim[' + TEMPLE + ']); }',
    }));
    beam.rotation.x = Math.PI / 2;
    beam.position.z = 13;
    group.add(beam);
    group.position.set(TEMPLO[0], TEMPLO[1], 1);
    this.world.add(group);
    this.temploGroup = group;
  }

  peopleChanged(before, fresh) {
    const now = performance.now() / 1000;
    const total = this.place.length;
    if (!this.points || this.capacity < total) {
      const old = this.points?.geometry;
      this.capacity = Math.max(1024, Math.ceil(total * 1.5));
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.capacity * 3), 3));
      geometry.setAttribute('info', new BufferAttribute(new Float32Array(this.capacity * 4), 4));   // bloco, nascimento, brilho, semente
      if (old) {
        geometry.attributes.position.array.set(old.attributes.position.array);
        geometry.attributes.info.array.set(old.attributes.info.array);
        old.dispose();
      }
      if (this.points) this.points.geometry = geometry;
      else {
        this.points = new Points(geometry, new ShaderMaterial({
          transparent: true, depthWrite: false,
          uniforms: { ...this.uniforms, tones: { value: this.tones } },
          vertexShader: `
            attribute vec4 info; uniform float time; uniform float wave; uniform float heights[${COUNT}]; uniform float dim[${COUNT}]; uniform vec3 tones[${COUNT}]; uniform float pixel;
            varying vec3 vColor; varying float vAlpha;
            void main() {
              int b = int(info.x + .5);
              float age = max(0.0, time - info.y);
              float fall = exp(-age * 3.2) * abs(cos(age * 6.0)) * 13.0;
              float ola = max(0.0, 1.0 - abs((time - wave) * 34.0 - length(position.xy - vec2(-1.5, 14.0))) * .16);
              vec3 p = vec3(position.xy, heights[b] + position.z * ${LAYER} + .32 + fall + ola * 2.6);
              vec4 view = modelViewMatrix * vec4(p, 1.0);
              gl_Position = projectionMatrix * view;
              float twinkle = .78 + .22 * sin(time * (1.1 + info.w * 1.7) + info.w * 40.0);
              float birth = exp(-age * 1.4);
              gl_PointSize = max(1.6, pixel * (.62 + info.z * .42 + birth * 1.3 + ola * .5) / -view.z);
              vColor = mix(tones[b], vec3(1.0), .1 + pow(info.z, 3.0) * .3 + position.z * .015 + birth * .5 + ola * .4);
              vAlpha = (.7 + info.z * .3) * twinkle * dim[b] + birth * .4;
            }`,
          fragmentShader: `
            varying vec3 vColor; varying float vAlpha;
            void main() { float d = length(gl_PointCoord - .5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(vColor, vAlpha * (smoothstep(1.0, .55, d) * .75 + smoothstep(.5, .0, d) * .6)); }`,
        }));
        this.points.frustumCulled = false;
        this.world.add(this.points);
      }
    }
    const { position, info } = this.points.geometry.attributes;
    const best = Math.max(1, this.people.reduce((top, person) => Math.max(top, person[2]), 0));
    const first = !this.seen;
    this.seen = true;
    for (let i = 0; i < total; i++) {
      const [x, y, layer, block] = this.place[i];
      position.setXYZ(i, x, y, layer);
      // Quem acabou de chegar cai do céu; na primeira carga, todos caem em onda (até 2,5 s).
      const born = i < before && !fresh ? info.getY(i) : first ? now + .3 + (i % 97) / 97 * 2.2 : fresh ? now - 9 : now + (i - before) % 40 * .02;
      info.setXYZW(i, block, this.still ? now - 99 : born, this.people[i][2] / best, (i * .618034) % 1);
    }
    position.needsUpdate = true;
    info.needsUpdate = true;
    this.points.geometry.setDrawRange(0, total);
  }

  wave() { this.uniforms.wave.value = performance.now() / 1000; }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    // Teto de 8 milhões de pontos por quadro: o telão de 4400 x 1800 sai ponto a ponto, sem pesar além disso.
    this.renderer.setPixelRatio(Math.min(this.ratio, Math.sqrt(8e6 / (width * height))));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.uniforms.pixel.value = height * this.renderer.getPixelRatio() / (2 * Math.tan(16 * Math.PI / 180));
  }

  project(x, y, height) {
    const point = new Vector3(x, height, -y).project(this.camera);
    return [(point.x + 1) / 2 * this.width, (1 - point.y) / 2 * this.height];
  }

  start() { if (!this.running) { this.running = true; requestAnimationFrame(this.loop); } }
  stop() { this.running = false; }

  loop() {
    if (!this.running) return;
    const now = performance.now() / 1000;
    const { view, camera } = this;
    this.uniforms.time.value = now;
    const swing = this.still ? 0 : Math.sin(now * .16) * .1;
    const flat = Math.cos(view.pitch) * view.distance;
    camera.position.set(view.x + Math.sin(swing) * flat, Math.sin(view.pitch) * view.distance, -view.y + Math.cos(swing) * flat);
    camera.lookAt(view.x, 0, -view.y);
    camera.setViewOffset(this.width, this.height, -view.shift * this.width, -view.lift * this.height, this.width, this.height);
    this.blocks.forEach(({ mesh, uniforms, drawn }, index) => {
      mesh.scale.z = view.heights[index];
      uniforms.own.value = view.dim[index];
      for (const line of drawn) line.material.opacity = line.userData.opacity * view.dim[index];
    });
    this.temploGroup.position.z = view.heights[TEMPLE];
    this.renderer.render(this.scene, camera);
    this.onFrame?.();
    // Movimento reduzido: um quadro por segundo basta.
    if (this.still) setTimeout(() => requestAnimationFrame(this.loop), 1000); else requestAnimationFrame(this.loop);
  }
}

const DEPTH = [...BLOCK_IDS].sort((a, b) => boxes[b].cy - boxes[a].cy).filter(id => id !== 'itaquera');
DEPTH.splice(DEPTH.indexOf('leste') + 1, 0, 'itaquera');

class FlatMap extends Base {
  constructor(canvas, still) {
    super(canvas, still);
    this.context = canvas.getContext('2d');
    this.reach = 1.7;
    this.resize();
  }
  resize() {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.touch();
  }
  peopleChanged() { this.touch(); }
  touch() {
    if (this.queued || !this.running) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.draw(); });
  }
  start() { this.running = true; this.touch(); }
  stop() { this.running = false; }
  project(x, y, height) {
    const scale = this.height * 1.42 / this.view.distance;
    return [this.width * (.5 + this.view.shift) + (x - this.view.x) * scale, this.height * (.5 + this.view.lift) - ((y - this.view.y) * .8 + height * .55) * scale];
  }
  draw() {
    const { context, view } = this;
    context.clearRect(0, 0, this.width, this.height);
    const trace = (list, height) => { context.beginPath(); for (const ring of list) { ring.forEach(([x, y], at) => { const [px, py] = this.project(x, y, height); at ? context.lineTo(px, py) : context.moveTo(px, py); }); } };
    // De trás para a frente, para o relevo de um bloco não cobrir errado o vizinho.
    for (const id of DEPTH) {
      const index = BLOCK_IDS.indexOf(id);
      context.strokeStyle = context.fillStyle = TONES[id];
      context.globalAlpha = .16 * view.dim[index] + .04;
      trace(rings[id], 0); context.closePath(); context.fill();
      trace(rings[id], view.heights[index]); context.closePath(); context.fill();
      context.globalAlpha = .25 + .75 * view.dim[index]; context.lineWidth = Math.max(1, this.height / 500); context.stroke();
    }
    const size = Math.max(1.4, this.height / view.distance * .36);
    this.place.forEach(([x, y, layer, block]) => {
      const [px, py] = this.project(x, y, view.heights[block] + layer * LAYER);
      context.globalAlpha = .12 + .8 * view.dim[block];
      context.fillStyle = TONES[BLOCK_IDS[block]];
      context.fillRect(px - size / 2, py - size / 2, size, size);
    });
    context.globalAlpha = 1;
    this.onFrame?.();
  }
}

export function createMap(canvas, { lite, still }) {
  if (!lite) {
    try { return new DeepMap(canvas, still); } catch { /* sem WebGL: usa o desenho em 2D */ }
  }
  let target = canvas;
  if (!lite) { target = canvas.cloneNode(); canvas.replaceWith(target); }   // a tela que tentou WebGL não aceita 2D
  return new FlatMap(target, still || lite);
}
