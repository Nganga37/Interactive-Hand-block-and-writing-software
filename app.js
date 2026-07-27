const video = document.getElementById("camera");
const threeCanvas = document.getElementById("threeCanvas");
const outputCanvas = document.getElementById("output");
const drawingCanvas = document.getElementById("drawing");
const outputCtx = outputCanvas.getContext("2d");
const drawingCtx = drawingCanvas.getContext("2d");

const startButton = document.getElementById("startButton");
const drawModeButton = document.getElementById("drawMode");
const blockModeButton = document.getElementById("blockMode");
const colorPicker = document.getElementById("colorPicker");
const brushSize = document.getElementById("brushSize");
const blockSize = document.getElementById("blockSize");
const smoothing = document.getElementById("smoothing");
const depthRange = document.getElementById("depthRange");
const brushValue = document.getElementById("brushValue");
const blockValue = document.getElementById("blockValue");
const smoothValue = document.getElementById("smoothValue");
const depthRangeValue = document.getElementById("depthRangeValue");
const undoButton = document.getElementById("undoButton");
const clearButton = document.getElementById("clearButton");
const saveImageButton = document.getElementById("saveImageButton");
const saveBlocksButton = document.getElementById("saveBlocksButton");
const cameraStatus = document.getElementById("cameraStatus");
const gestureStatus = document.getElementById("gestureStatus");
const pinchValue = document.getElementById("pinchValue");
const depthValue = document.getElementById("depthValue");
const fingerCursor = document.getElementById("fingerCursor");

let mode = "draw";
let camera = null;
let lastPoint = null;
let wasPinching = false;
let smoothIndex = null;
let smoothThumb = null;
let smoothPinch = 0;
let blocks = [];
let history = [];

let renderer;
let scene;
let threeCamera;
let blockGroup;
let gridHelper;
let previewCube;
let currentWorldPoint = { x: 0, y: 0, z: 0 };
let sceneAngle = 0;

function createThreeScene() {
  if (!window.THREE) return;

  renderer = new THREE.WebGLRenderer({
    canvas: threeCanvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);

  scene = new THREE.Scene();
  blockGroup = new THREE.Group();
  scene.add(blockGroup);

  threeCamera = new THREE.PerspectiveCamera(44, 1, 0.1, 120);
  threeCamera.position.set(9, 9, 13);
  threeCamera.lookAt(0, 0, 0);

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
  keyLight.position.set(8, 12, 7);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x2dd4bf, 0.55);
  fillLight.position.set(-7, 5, -5);
  scene.add(fillLight);

  gridHelper = new THREE.GridHelper(16, 16, 0x46606f, 0x26333d);
  gridHelper.position.y = -3;
  scene.add(gridHelper);

  previewCube = makeCube({ x: 0, y: 0, z: 0, size: 1, color: "#f7c948" }, true);
  scene.add(previewCube);

  animateThree();
}

function makeCube(block, isPreview = false) {
  const geometry = new THREE.BoxGeometry(block.size, block.size, block.size);
  const material = new THREE.MeshStandardMaterial({
    color: block.color,
    roughness: 0.42,
    metalness: 0.08,
    transparent: isPreview,
    opacity: isPreview ? 0.42 : 1,
  });
  const cube = new THREE.Mesh(geometry, material);
  cube.position.set(block.x, block.y, block.z);

  const edges = new THREE.EdgesGeometry(geometry);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({
      color: isPreview ? 0xffffff : 0x0b1014,
      transparent: true,
      opacity: isPreview ? 0.9 : 0.35,
    }),
  );
  cube.add(line);
  return cube;
}

function animateThree() {
  requestAnimationFrame(animateThree);
  if (!renderer || !scene || !threeCamera) return;

  sceneAngle += mode === "blocks" ? 0.0025 : 0.001;
  blockGroup.rotation.y = sceneAngle;
  gridHelper.rotation.y = sceneAngle;
  renderer.render(scene, threeCamera);
}

function resizeSurfaces() {
  const rect = drawingCanvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width * window.devicePixelRatio));
  const height = Math.max(1, Math.round(rect.height * window.devicePixelRatio));

  for (const canvas of [outputCanvas, drawingCanvas]) {
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  if (renderer && threeCamera) {
    renderer.setSize(rect.width, rect.height, false);
    threeCamera.aspect = rect.width / rect.height;
    threeCamera.updateProjectionMatrix();
  }

  redrawDrawing();
}

function setMode(nextMode) {
  mode = nextMode;
  drawModeButton.classList.toggle("active", mode === "draw");
  blockModeButton.classList.toggle("active", mode === "blocks");
  drawingCanvas.style.opacity = mode === "draw" ? "1" : "0.38";
  lastPoint = null;
  gestureStatus.textContent =
    mode === "draw" ? "Pinch to draw with your index finger" : "Pinch to place a 3D cube";
}

function lerp(a, b, amount) {
  return a + (b - a) * amount;
}

function smoothPoint(previous, next, amount) {
  if (!previous) return next;
  return {
    x: lerp(previous.x, next.x, amount),
    y: lerp(previous.y, next.y, amount),
    z: lerp(previous.z, next.z, amount),
  };
}

function landmarkToPoint(landmark) {
  return {
    x: 1 - landmark.x,
    y: landmark.y,
    z: landmark.z || 0,
  };
}

function pointToCanvas(point) {
  return {
    x: point.x * drawingCanvas.width,
    y: point.y * drawingCanvas.height,
  };
}

function distance3d(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 2);
}

function getHandState(landmarks) {
  const amount = 1 - Number(smoothing.value) / 100;
  const index = landmarkToPoint(landmarks[8]);
  const thumb = landmarkToPoint(landmarks[4]);
  const wrist = landmarkToPoint(landmarks[0]);
  const middleBase = landmarkToPoint(landmarks[9]);

  smoothIndex = smoothPoint(smoothIndex, index, amount);
  smoothThumb = smoothPoint(smoothThumb, thumb, amount);

  const handScale = Math.max(distance3d(wrist, middleBase), 0.001);
  const rawPinch = 1 - Math.min(distance3d(smoothIndex, smoothThumb) / (handScale * 0.95), 1);
  smoothPinch = lerp(smoothPinch, rawPinch, 0.32);

  const pinching = smoothPinch > 0.48;
  const canvasPoint = pointToCanvas(smoothIndex);
  const depth = Math.max(-1, Math.min(1, -smoothIndex.z * Number(depthRange.value)));

  currentWorldPoint = {
    x: (smoothIndex.x - 0.5) * 13,
    y: (0.58 - smoothIndex.y) * 8,
    z: depth * 2.4,
  };

  return { canvasPoint, depth, pinching, pinchStrength: smoothPinch };
}

function drawFingerGuides(landmarks, state) {
  outputCtx.save();
  outputCtx.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
  drawConnectors(outputCtx, landmarks, HAND_CONNECTIONS, {
    color: "rgba(45, 212, 191, 0.72)",
    lineWidth: 3 * window.devicePixelRatio,
  });
  drawLandmarks(outputCtx, [landmarks[4], landmarks[8]], {
    color: state.pinching ? "#fb7185" : "#f7c948",
    lineWidth: 1 * window.devicePixelRatio,
    radius: 7 * window.devicePixelRatio,
  });
  drawLandmarks(outputCtx, landmarks, {
    color: "rgba(246, 248, 251, 0.72)",
    lineWidth: 1 * window.devicePixelRatio,
    radius: 2.4 * window.devicePixelRatio,
  });
  outputCtx.restore();
}

function updateFingerCursor(state) {
  const rect = drawingCanvas.getBoundingClientRect();
  fingerCursor.style.left = `${(state.canvasPoint.x / drawingCanvas.width) * rect.width}px`;
  fingerCursor.style.top = `${(state.canvasPoint.y / drawingCanvas.height) * rect.height}px`;
  fingerCursor.style.opacity = "1";
  fingerCursor.classList.toggle("pinching", state.pinching);
}

function updatePreviewCube() {
  if (!previewCube) return;

  const size = Number(blockSize.value) / 10;
  previewCube.scale.set(size, size, size);
  previewCube.position.set(currentWorldPoint.x, currentWorldPoint.y, currentWorldPoint.z);
  previewCube.visible = mode === "blocks";
}

function drawStroke(from, to, color, size) {
  drawingCtx.save();
  drawingCtx.lineCap = "round";
  drawingCtx.lineJoin = "round";
  drawingCtx.strokeStyle = color;
  drawingCtx.lineWidth = Number(size) * window.devicePixelRatio;
  drawingCtx.beginPath();
  drawingCtx.moveTo(from.x, from.y);
  drawingCtx.lineTo(to.x, to.y);
  drawingCtx.stroke();
  drawingCtx.restore();
}

function placeBlock3d() {
  const size = Number(blockSize.value) / 10;
  const grid = size;
  const block = {
    x: Math.round(currentWorldPoint.x / grid) * grid,
    y: Math.round(currentWorldPoint.y / grid) * grid,
    z: Math.round(currentWorldPoint.z / grid) * grid,
    size,
    color: colorPicker.value,
  };

  const mesh = makeCube(block);
  block.mesh = mesh;
  blocks.push(block);
  blockGroup.add(mesh);
  history.push({ type: "block", block });
}

function redrawDrawing() {
  drawingCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
  for (const entry of history) {
    if (entry.type === "stroke") {
      drawStroke(entry.from, entry.to, entry.color, entry.size);
    }
  }
}

function undo() {
  const last = history.pop();
  if (!last) return;

  if (last.type === "block") {
    blocks = blocks.filter((block) => block !== last.block);
    blockGroup.remove(last.block.mesh);
    last.block.mesh.geometry.dispose();
    last.block.mesh.material.dispose();
  }

  redrawDrawing();
}

function clearAll() {
  history = [];
  blocks.forEach((block) => {
    blockGroup.remove(block.mesh);
    block.mesh.geometry.dispose();
    block.mesh.material.dispose();
  });
  blocks = [];
  lastPoint = null;
  drawingCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
}

function downloadBlob(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

function saveImage() {
  const merged = document.createElement("canvas");
  merged.width = drawingCanvas.width;
  merged.height = drawingCanvas.height;
  const ctx = merged.getContext("2d");
  ctx.fillStyle = "#070a0d";
  ctx.fillRect(0, 0, merged.width, merged.height);
  if (renderer) {
    ctx.drawImage(threeCanvas, 0, 0, merged.width, merged.height);
  }
  ctx.drawImage(drawingCanvas, 0, 0);
  merged.toBlob((blob) => downloadBlob(blob, `hand-studio-${Date.now()}.png`));
}

function saveBlocks() {
  const cleanBlocks = blocks.map(({ mesh, ...block }) => block);
  const payload = {
    createdAt: new Date().toISOString(),
    units: "three-js-world",
    blocks: cleanBlocks,
  };
  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    `hand-studio-3d-blocks-${Date.now()}.json`,
  );
}

function updateReadouts(state) {
  pinchValue.textContent = `${Math.round(state.pinchStrength * 100)}%`;
  depthValue.textContent = state.depth.toFixed(2);
  gestureStatus.textContent = state.pinching
    ? mode === "draw"
      ? "Drawing from index fingertip"
      : "Cube placed on pinch"
    : "Tracking thumb and index finger";
}

function onResults(results) {
  if (results.multiHandLandmarks?.length) {
    const landmarks = results.multiHandLandmarks[0];
    const state = getHandState(landmarks);
    drawFingerGuides(landmarks, state);
    updateFingerCursor(state);
    updatePreviewCube();
    updateReadouts(state);

    if (mode === "draw") {
      if (state.pinching && lastPoint) {
        const stroke = {
          type: "stroke",
          from: lastPoint,
          to: state.canvasPoint,
          color: colorPicker.value,
          size: brushSize.value,
        };
        history.push(stroke);
        drawStroke(stroke.from, stroke.to, stroke.color, stroke.size);
      }
      lastPoint = state.pinching ? state.canvasPoint : null;
    } else if (state.pinching && !wasPinching) {
      placeBlock3d();
      lastPoint = null;
    }

    wasPinching = state.pinching;
    return;
  }

  outputCtx.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
  fingerCursor.style.opacity = "0";
  gestureStatus.textContent = "Show your hand to begin";
  smoothIndex = null;
  smoothThumb = null;
  lastPoint = null;
  wasPinching = false;
}

async function startCamera() {
  if (!window.Hands || !window.Camera || !window.THREE) {
    cameraStatus.textContent = "Tracking scripts did not load";
    return;
  }

  startButton.disabled = true;
  cameraStatus.textContent = "Requesting camera access";

  const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
  });
  hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.78,
    minTrackingConfidence: 0.72,
    selfieMode: true,
  });
  hands.onResults(onResults);

  camera = new Camera(video, {
    onFrame: async () => {
      await hands.send({ image: video });
    },
    width: 1280,
    height: 720,
  });

  try {
    await camera.start();
    resizeSurfaces();
    cameraStatus.textContent = "Camera running";
    startButton.textContent = "Camera active";
  } catch (error) {
    startButton.disabled = false;
    cameraStatus.textContent = "Camera permission blocked";
    console.error(error);
  }
}

function syncLabels() {
  brushValue.textContent = brushSize.value;
  blockValue.textContent = (Number(blockSize.value) / 10).toFixed(1);
  smoothValue.textContent = smoothing.value;
  depthRangeValue.textContent = depthRange.value;
}

createThreeScene();
resizeSurfaces();
syncLabels();
setMode("draw");

startButton.addEventListener("click", startCamera);
drawModeButton.addEventListener("click", () => setMode("draw"));
blockModeButton.addEventListener("click", () => setMode("blocks"));
undoButton.addEventListener("click", undo);
clearButton.addEventListener("click", clearAll);
saveImageButton.addEventListener("click", saveImage);
saveBlocksButton.addEventListener("click", saveBlocks);
brushSize.addEventListener("input", syncLabels);
blockSize.addEventListener("input", syncLabels);
smoothing.addEventListener("input", syncLabels);
depthRange.addEventListener("input", syncLabels);
window.addEventListener("resize", resizeSurfaces);
