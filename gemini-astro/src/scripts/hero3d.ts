// WebGL hero: the Gemini mark in 3D. A gradient orb with an atmosphere glow,
// the two slashes floating in front of it, orbit rings with satellites and a
// star field. The mark always faces the viewer (it sits off-centre, so it is
// turned toward the camera) and looks toward the pointer. Loaded lazily,
// rendered only while the hero is on screen.
import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';

const ORB_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vPos;
  varying vec3 vView;
  void main() {
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const ORB_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uBottom;
  uniform vec3 uRim;
  varying vec3 vNormal;
  varying vec3 vPos;
  varying vec3 vView;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vView);

    // Vertical brand gradient with slow flowing bands
    float y = vPos.y * 0.5 + 0.5;
    float flow = noise(vPos * 2.4 + vec3(0.0, uTime * 0.10, uTime * 0.07));
    y += (flow - 0.5) * 0.16;
    vec3 col = mix(uBottom, uMid, smoothstep(0.0, 0.5, y));
    col = mix(col, uTop, smoothstep(0.42, 1.0, y));

    // Rim light and one soft highlight give the sphere its volume
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.4);
    col += uRim * fresnel * 0.85;
    vec3 light = normalize(vec3(-0.55, 0.75, 0.9));
    float spec = pow(max(dot(reflect(-light, n), v), 0.0), 48.0);
    col += vec3(0.65, 0.92, 1.0) * spec * 0.45;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const GLOW_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GLOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying vec3 vNormal;
  void main() {
    float intensity = pow(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2);
    gl_FragColor = vec4(uColor, 1.0) * clamp(intensity, 0.0, 1.0);
  }
`;

const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.62 + 0.38 * sin(uTime * 1.2 + aPhase);
    gl_PointSize = aSize * uPixelRatio * twinkle * (16.0 / -mv.z);
    vAlpha = twinkle * smoothstep(24.0, 7.0, -mv.z);
    vColor = aColor;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float alpha = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor, alpha * alpha * vAlpha);
  }
`;

export function initHero3D(canvas: HTMLCanvasElement, host: HTMLElement): boolean {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return false;
  }

  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 60);
  camera.position.set(0, 0, 10);

  scene.add(new AmbientLight(0x8fb8ff, 0.9));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(-3, 4, 6);
  scene.add(key);

  const rig = new Group();
  scene.add(rig);

  /* Orb */
  const orbUniforms = {
    uTime: { value: 0 },
    uTop: { value: new Color('#020a1c') },
    uMid: { value: new Color('#003799') },
    uBottom: { value: new Color('#00d3ff') },
    uRim: { value: new Color('#7fe6ff') },
  };
  const orb = new Mesh(
    new SphereGeometry(1, coarse ? 48 : 96, coarse ? 48 : 96),
    new ShaderMaterial({ uniforms: orbUniforms, vertexShader: ORB_VERTEX, fragmentShader: ORB_FRAGMENT }),
  );
  orb.scale.setScalar(1.2);
  rig.add(orb);

  const glow = new Mesh(
    new SphereGeometry(1, 48, 48),
    new ShaderMaterial({
      uniforms: { uColor: { value: new Color('#1fb6ff') } },
      vertexShader: GLOW_VERTEX,
      fragmentShader: GLOW_FRAGMENT,
      side: BackSide,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  glow.scale.setScalar(1.62);
  rig.add(glow);

  /* The two slashes of the logo, floating in front of the orb */
  const slashMaterial = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xbfeeff,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.1,
  });
  const slashGeometry = new BoxGeometry(0.088, 0.9, 0.088);
  const slashes = new Group();
  const slashA = new Mesh(slashGeometry, slashMaterial);
  const slashB = new Mesh(slashGeometry, slashMaterial);
  slashA.position.set(-0.145, -0.1, 0);
  slashB.position.set(0.145, 0.07, 0);
  slashA.rotation.z = slashB.rotation.z = -0.245;
  slashes.add(slashA, slashB);
  slashes.position.z = 1.42;
  rig.add(slashes);

  /* Orbit rings with one satellite each */
  const rings: Group[] = [];
  const ringSpecs = [
    { radius: 1.85, tilt: [1.2, 0.0, 0.35], speed: 0.22, color: '#00d3ff', opacity: 0.55 },
    { radius: 2.3, tilt: [1.36, 0.25, -0.5], speed: -0.15, color: '#5fa8ff', opacity: 0.4 },
    { radius: 2.72, tilt: [1.05, -0.3, 1.1], speed: 0.1, color: '#a6ecff', opacity: 0.22 },
  ];
  ringSpecs.forEach((spec) => {
    const holder = new Group();
    holder.rotation.set(spec.tilt[0], spec.tilt[1], spec.tilt[2]);
    const spinner = new Group();
    spinner.userData.speed = spec.speed;
    spinner.add(
      new Mesh(
        new TorusGeometry(spec.radius, 0.007, 8, 180),
        new MeshBasicMaterial({ color: spec.color, transparent: true, opacity: spec.opacity, blending: AdditiveBlending, depthWrite: false }),
      ),
    );
    const satellite = new Mesh(new SphereGeometry(0.045, 16, 16), new MeshBasicMaterial({ color: 0xffffff }));
    satellite.position.set(spec.radius, 0, 0);
    const halo = new Mesh(
      new SphereGeometry(0.1, 16, 16),
      new MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false }),
    );
    satellite.add(halo);
    spinner.add(satellite);
    holder.add(spinner);
    rig.add(holder);
    rings.push(spinner);
  });

  /* Star field */
  const starCount = coarse ? 520 : 1300;
  const positions = new Float32Array(starCount * 3);
  const sizes = new Float32Array(starCount);
  const phases = new Float32Array(starCount);
  const colors = new Float32Array(starCount * 3);
  const palette = [new Color('#ffffff'), new Color('#a6ecff'), new Color('#00d3ff'), new Color('#5fa8ff')];
  for (let i = 0; i < starCount; i++) {
    const radius = 3.2 + Math.pow(Math.random(), 1.4) * 9;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta) * 0.7;
    positions[i * 3 + 2] = radius * Math.cos(phi) - 2;
    sizes[i] = 0.6 + Math.random() * 2.2;
    phases[i] = Math.random() * Math.PI * 2;
    const c = palette[Math.floor(Math.random() * palette.length)];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  const starGeometry = new BufferGeometry();
  starGeometry.setAttribute('position', new BufferAttribute(positions, 3));
  starGeometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
  starGeometry.setAttribute('aPhase', new BufferAttribute(phases, 1));
  starGeometry.setAttribute('aColor', new BufferAttribute(colors, 3));
  const starUniforms = { uTime: { value: 0 }, uPixelRatio: { value: pixelRatio } };
  const stars = new Points(
    starGeometry,
    new ShaderMaterial({
      uniforms: starUniforms,
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  scene.add(stars);

  /* Layout: orb sits in the right column on wide screens, top right on narrow ones */
  const base = { x: 0, y: 0, scale: 1 };
  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const viewHeight = 2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const viewWidth = viewHeight * camera.aspect;
    if (camera.aspect >= 1.15) {
      base.scale = Math.min(1, viewWidth / 9.4);
      base.x = viewWidth * 0.24;
      base.y = viewHeight * 0.02;
    } else {
      // Phones: a smaller orb tucked into the top-right corner, above the copy
      base.scale = Math.min(0.5, viewWidth / 5.4);
      base.x = viewWidth * 0.25;
      base.y = viewHeight * 0.375;
    }
  }
  resize();
  new ResizeObserver(resize).observe(host);

  /* Input: the pointer in window coordinates, or null when there is none
     (touch screens, or it left the window): then the mark faces the viewer. */
  let pointer: { x: number; y: number } | null = null;
  const eased = { x: 0, y: 0, scroll: 0 };
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      pointer = { x: event.clientX, y: event.clientY };
    },
    { passive: true },
  );
  document.addEventListener('mouseout', (event) => {
    if (!event.relatedTarget) pointer = null;
  });
  window.addEventListener('blur', () => (pointer = null));
  const onScreen = new Vector3();

  let visible = true;
  new IntersectionObserver((entries) => (visible = entries[0].isIntersecting)).observe(host);

  const startedAt = performance.now();
  let last = startedAt;
  function render(now: number) {
    requestAnimationFrame(render);
    if (!visible || document.hidden) {
      last = now;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const time = (now - startedAt) / 1000;
    const k = 1 - Math.exp(-dt * 4);

    const scrollTarget = Math.min(1, Math.max(0, window.scrollY / Math.max(1, host.clientHeight)));
    eased.scroll += (scrollTarget - eased.scroll) * k;

    const intro = 1 - Math.pow(1 - Math.min(1, time / 1.6), 3);
    rig.scale.setScalar(base.scale * (0.72 + 0.28 * intro) * (1 - eased.scroll * 0.18));
    rig.position.set(base.x, base.y + Math.sin(time * 0.7) * 0.07 + eased.scroll * 1.3, 0);

    // Where the pointer is relative to the mark, in screen units (-1..1, y up)
    let lookX = 0;
    let lookY = 0;
    if (pointer) {
      const rect = host.getBoundingClientRect();
      onScreen.copy(rig.position).project(camera);
      lookX = MathUtils.clamp(((pointer.x - rect.left) / rect.width) * 2 - 1 - onScreen.x, -1.2, 1.2);
      lookY = MathUtils.clamp(1 - ((pointer.y - rect.top) / rect.height) * 2 - onScreen.y, -1.2, 1.2);
    }
    eased.x += (lookX - eased.x) * k;
    eased.y += (lookY - eased.y) * k;

    // Turned toward the camera from its off-centre spot, then toward the pointer
    const depth = camera.position.z - rig.position.z;
    rig.rotation.y = Math.atan2(-rig.position.x, depth) + eased.x * 0.38 + (1 - intro) * -0.9;
    rig.rotation.x = Math.atan2(rig.position.y, depth) - eased.y * 0.26;

    orb.rotation.y = time * 0.08;
    slashes.position.y = Math.sin(time * 0.9) * 0.035;
    slashes.rotation.y = eased.x * 0.25;
    rings.forEach((ring) => (ring.rotation.z += ring.userData.speed * dt));

    stars.rotation.y = time * 0.012 - eased.x * 0.06;
    stars.rotation.x = eased.y * 0.04;
    stars.position.y = eased.scroll * 1.6;

    orbUniforms.uTime.value = time;
    starUniforms.uTime.value = time;
    renderer.render(scene, camera);
  }
  requestAnimationFrame(render);
  return true;
}
