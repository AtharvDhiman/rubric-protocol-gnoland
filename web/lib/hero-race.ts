const width = 1672;
const height = 941;
export const raceSize = { width, height };

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

// Trace the approved car in the original photo at its intrinsic resolution.
const bounds = { x: 855, y: 346, width: 625, height: 269 };
const silhouette =
  "M861 595 L861 566 L870 559 L867 521 L864 446 Q865 431 880 422 L883 406 L929 395 " +
  "L932 425 L1107 426 Q1137 385 1188 368 L1188 353 L1229 350 L1230 364 L1225 369 " +
  "Q1266 363 1296 386 Q1311 401 1337 431 Q1355 449 1372 446 L1378 431 L1376 423 " +
  "Q1373 412 1385 411 L1401 411 L1404 417 Q1425 404 1446 414 Q1464 430 1465 460 " +
  "L1464 503 L1472 510 L1477 521 L1438 536 L1419 561 L1344 579 L1321 595 L1309 608 " +
  "L1249 606 L1230 610 L1112 606 L1009 603 L931 611 L885 600 Z";

export function makeCarLayer(poster: HTMLImageElement) {
  const car = document.createElement("canvas");
  car.width = bounds.width;
  car.height = bounds.height;
  const context = car.getContext("2d");
  if (!context) throw new Error("Canvas compositing unavailable");
  context.translate(-bounds.x, -bounds.y);
  context.clip(new Path2D(silhouette));
  context.drawImage(poster, 0, 0, width, height);
  return car;
}

function oval(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  color: string,
  rotation = 0,
) {
  context.save();
  context.translate(x, y);
  context.rotate(rotation);
  context.scale(radiusX, radiusY);
  const glow = context.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, color);
  glow.addColorStop(1, "transparent");
  context.fillStyle = glow;
  context.fillRect(-1, -1, 2, 2);
  context.restore();
}

const tau = Math.PI * 2;
const cycle = (value: number) => value - Math.floor(value);
const flecks = Array.from({ length: 70 }, (_, i) => ({
  phase: cycle(i * 0.618034),
  lane: cycle(i * 0.754878),
  length: 13 + (i % 15),
}));
const spray = flecks.slice(0, 34);

function drawWheel(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  phase: number,
) {
  context.save();
  context.translate(x - 1166, y - 599);
  context.rotate(0.075);
  context.scale(radiusX, radiusY);
  for (let i = 0; i < 6; i++) {
    const start = phase + (i * tau) / 6;
    context.strokeStyle = i % 2 ? "#a9a79a26" : "#c6c7ad3a";
    context.lineWidth = 0.058;
    context.beginPath();
    context.arc(0, 0, 0.72, start, start + 0.55);
    context.stroke();
  }
  context.restore();
}

function drawRoadMotion(context: CanvasRenderingContext2D, time: number, shift: number) {
  for (const { phase, lane, length } of flecks) {
    const travel = cycle(phase + time * (0.47 + lane * 0.22));
    const depth = travel ** 2.3;
    const y = 399 + depth * 555;
    const x = 1420 + shift + (lane - 0.74) * (118 + depth * 1780);
    const tail = length * depth * (1 + lane);
    const dx = (x - 1420) * 0.047;
    const alpha = Math.sin(travel * Math.PI) * (0.05 + depth * 0.27);
    context.strokeStyle = lane > 0.82 ? `rgba(209, 242, 117, ${alpha})` : `rgba(188, 202, 180, ${alpha})`;
    context.lineWidth = 0.7 + depth * 2;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + dx, y + tail);
    context.stroke();
  }

  for (let i = 0; i < 4; i++) {
    const distance = cycle(time * 0.62 + i / 4);
    const depth = distance ** 2.4;
    const x = 1515 - depth * 295 + shift;
    const y = 390 + depth * 620;
    oval(
      context,
      x,
      y,
      25 + depth * 96,
      7 + depth * 23,
      `rgba(223,255,125,${Math.sin(distance * Math.PI) * 0.21})`,
      -0.77,
    );
  }
}

export function drawRace(
  context: CanvasRenderingContext2D,
  track: HTMLImageElement,
  car: HTMLCanvasElement,
  time: number,
) {
  const bend = Math.sin((time * tau) / 7.4);
  const distance = Math.sin((time * tau) / 5.3 + 0.4);
  const position = { x: 1166 + bend * 57 + distance * 16, y: 599 + distance * 28 - bend * 15 };
  const size = 1 + distance * 0.12;
  const camera = 1.045 + Math.sin((time * tau) / 7.4 + 0.65) * 0.023;
  const shift = bend * -25;
  const sceneWidth = width * camera;
  const sceneHeight = height * camera;
  context.drawImage(
    track,
    (width - sceneWidth) * 0.64 + shift * 0.5,
    (height - sceneHeight) / 2,
    sceneWidth,
    sceneHeight,
  );

  drawRoadMotion(context, time, shift);
  for (let i = 0; i < 3; i++) {
    const pass = cycle(time * 0.37 + i / 3);
    const x = position.x + 80 - pass * 135;
    const y = position.y + 15 + pass * 92;
    oval(context, x, y, 155 * size, 20 + pass * 19, `rgba(159,171,152,${Math.sin(pass * Math.PI) * 0.17})`, -0.22);
  }
  for (const { phase, lane } of spray) {
    const age = cycle(phase + time * (1.25 + lane * 0.6));
    const rear = lane < 0.5 ? -223 : 86;
    const x = position.x + (rear - age * 204 + Math.sin(phase * 18) * age * 51) * size;
    const y = position.y + (4 + age * 71 + Math.cos(phase * 25) * age * 15) * size;
    const alpha = Math.sin(age * Math.PI) * (1 - age) * 0.24;
    context.fillStyle = `rgba(189,196,175,${alpha})`;
    context.fillRect(x, y, 1 + age * 3, 1);
  }
  oval(context, position.x + 8, position.y + 2, 272 * size, 30 * size, "#070908d6", -0.085);
  const light = 0.36 + Math.sin(time * 11) * 0.08;
  for (const x of [-261, 0]) {
    oval(
      context,
      position.x + x * size - 20,
      position.y + 76 * size,
      37 * size,
      107 * size,
      `rgba(248,34,24,${light})`,
      0.25,
    );
  }
  context.save();
  context.translate(position.x, position.y);
  context.rotate(bend * -0.024);
  context.scale(size, size);
  context.drawImage(car, bounds.x - 1166, bounds.y - 599);
  drawWheel(context, 1295, 535, 14, 44, time * 31);
  drawWheel(context, 1445, 481, 10, 32, time * 31 + 1.4);
  context.restore();
}
