import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const $ = (id) => document.getElementById(id);
const data = JSON.parse($('model-info').textContent);
const { stats, buildings, ranges, palette } = data;
const heightLabels = {
  tagged_height: 'Published height',
  from_levels: 'From floor count',
  estimated: 'Type or size estimate',
};
const methods = Object.keys(heightLabels);
const format = new Intl.NumberFormat('en-IN');

function showCoverage() {
  $('dem-credit').textContent = data.dem_credit;
  $('building-count').textContent = format.format(buildings.length);
  $('area').textContent = `${stats.area_km2} km²`;
  $('footprint-sources').textContent = Object.entries(stats.building_sources)
    .map(([name, count]) => `${format.format(count)} ${name}`).join(' · ');
  const legend = $('provenance');
  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.setAttribute('aria-hidden', 'true');
  legend.append(bar);
  for (const method of methods) {
    const count = stats.height_methods[method] || 0;
    const segment = document.createElement('i');
    const color = `rgb(${palette[method].join(' ')})`;
    if (count) {
      segment.style.setProperty('--swatch', color);
      segment.style.flex = count;
      bar.append(segment);
    }
    const row = document.createElement('div');
    row.className = 'legend-row';
    row.style.setProperty('--swatch', color);
    const swatch = document.createElement('i');
    swatch.className = 'swatch';
    const label = document.createElement('span');
    label.textContent = heightLabels[method];
    const value = document.createElement('span');
    value.textContent = format.format(count);
    row.append(swatch, label, value);
    legend.append(row);
  }
}

function embeddedBytes(id) {
  return Uint8Array.from(atob($(id).textContent.trim()), (letter) => letter.charCodeAt(0));
}

async function prepareDownload(linkId, payloadId, type) {
  const stream = new Blob([embeddedBytes(payloadId)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  $(linkId).href = URL.createObjectURL(new Blob([buffer], { type }));
}

async function start() {
  const host = $('canvas-host');
  const bytes = embeddedBytes('model-bytes');
  $('download-glb').href = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
  const downloads = 'DecompressionStream' in window ? Promise.allSettled([
    prepareDownload('download-dxf', 'dxf-bytes', 'application/dxf'),
    prepareDownload('download-geojson', 'geojson-bytes', 'application/geo+json'),
  ]) : Promise.resolve();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D model of Chennai Central');
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 8000);
  scene.add(new THREE.HemisphereLight(0xfffbf0, 0x788c80, 2.0));
  const sun = new THREE.DirectionalLight(0xffecd5, 2.05);
  sun.position.set(-1400, 1900, 900);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -1370, right: 1370, top: 1370, bottom: -1370, near: 100, far: 4800 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.8;
  scene.add(sun);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minZoom = 0.45;
  controls.maxZoom = 8;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.screenSpacePanning = true;
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  scene.add(gltf.scene);
  const meshes = new Map();
  for (const mesh of gltf.scene.children) {
    meshes.set(mesh.name, mesh);
    mesh.castShadow = methods.includes(mesh.name);
    mesh.receiveShadow = mesh.name !== 'base';
  }

  const highlighted = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    color: 0xeb823e, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  highlighted.visible = false;
  scene.add(highlighted);

  let plan = false;
  const render = () => renderer.render(scene, camera);

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const viewHeight = Math.max(1940, 2370 / aspect);
    camera.left = -viewHeight * aspect / 2;
    camera.right = viewHeight * aspect / 2;
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }

  function setView(northUp) {
    plan = northUp;
    controls.target.set(0, 0, 0);
    camera.position.set(...(plan ? [0, 2600, 0.01] : [1425, 1610, 1940]));
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.enableRotate = !plan;
    controls.mouseButtons.LEFT = plan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = plan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    controls.update();
    $('view-3d').setAttribute('aria-pressed', String(!plan));
    $('view-plan').setAttribute('aria-pressed', String(plan));
    $('map-note').textContent = plan ? 'Drag to pan · Scroll to zoom' : 'Drag to orbit · Scroll to zoom';
    render();
  }

  function zoom(factor) {
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix();
    render();
  }

  function showBuilding(hit) {
    const sourceLink = $('building-source');
    sourceLink.hidden = true;
    if (!hit) {
      highlighted.visible = false;
      $('building-name').textContent = 'Building details';
      $('building-meta').textContent = 'Select a building to see its height and source.';
      render();
      return;
    }
    const layer = ranges[hit.object.name];
    const featureIndex = layer.findIndex(([end]) => end > hit.faceIndex);
    if (featureIndex < 0) return;
    const [end, buildingIndex] = layer[featureIndex];
    const start = featureIndex ? layer[featureIndex - 1][0] : 0;
    const positions = hit.object.geometry.getAttribute('position').array.subarray(start * 9, end * 9);
    highlighted.geometry.dispose();
    highlighted.geometry = new THREE.BufferGeometry();
    highlighted.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    highlighted.visible = true;
    const building = buildings[buildingIndex];
    $('building-name').textContent = building.name || (building.part ? 'Building part' : 'Unnamed building');
    $('building-meta').textContent = `${building.height_m} m · ${heightLabels[building.height_method]} · ${building.source}`;
    if (building.source === 'OpenStreetMap') {
      sourceLink.href = `https://www.openstreetmap.org/${building.id}`;
      sourceLink.hidden = false;
    }
    render();
  }

  const ray = new THREE.Raycaster();
  let pointerDown;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (event) => {
    pointerDown = event.button === 0 ? [event.clientX, event.clientY, event.pointerId] : undefined;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (pointerDown?.[2] !== event.pointerId || Math.hypot(event.clientX - pointerDown[0], event.clientY - pointerDown[1]) > 5) return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera({ x: 2 * (event.clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (event.clientY - rect.top) / rect.height }, camera);
    const visibleBuildings = methods.map((name) => meshes.get(name)).filter((mesh) => mesh?.visible);
    showBuilding(ray.intersectObjects(visibleBuildings, false)[0]);
  });

  controls.addEventListener('change', () => {
    $('north').style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`;
    render();
  });
  $('view-3d').addEventListener('click', () => setView(false));
  $('view-plan').addEventListener('click', () => setView(true));
  $('reset-view').addEventListener('click', () => setView(plan));
  $('zoom-in').addEventListener('click', () => zoom(1.25));
  $('zoom-out').addEventListener('click', () => zoom(0.8));
  $('layers').addEventListener('change', ({ target }) => {
    const name = target.dataset.layer;
    if (!name) return;
    const layerNames = name === 'buildings' ? methods : name === 'terrain' ? ['terrain', 'base'] : [name];
    for (const layerName of layerNames) {
      const mesh = meshes.get(layerName);
      if (mesh) mesh.visible = target.checked;
    }
    renderer.shadowMap.needsUpdate = true;
    if (name === 'buildings' && !target.checked) showBuilding();
    render();
  });
  new ResizeObserver(resize).observe(host);
  renderer.shadowMap.needsUpdate = true;
  setView(false);
  resize();
  await downloads;
  $('message').hidden = true;
}

showCoverage();
start().catch((error) => {
  $('message').textContent = 'The 3D view needs WebGL 2. You can still download the model files.';
  console.error(error);
});
