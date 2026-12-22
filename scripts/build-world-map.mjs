/**
 * Converts Natural Earth 1:50m land GeoJSON into a simplified equirectangular
 * SVG path for the /live/ dashboard. Public-domain source, no runtime CDN.
 *
 * Usage:
 *   node scripts/build-world-map.mjs /tmp/live-build/ne_50m_land.geojson
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2] || '/tmp/live-build/ne_50m_land.geojson';
const WIDTH = 1000;
const HEIGHT = 500;
const MIN_RING_AREA = 0.35;
const SIMPLIFY_EPS = 0.55;

function project(lon, lat) {
  const x = ((Number(lon) + 180) / 360) * WIDTH;
  const y = ((90 - Number(lat)) / 180) * HEIGHT;
  return [x, y];
}

function distSq(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function perpendicularDistance(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (dx === 0 && dy === 0) return Math.sqrt(distSq(point, start));
  const t = ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy);
  const proj = [start[0] + t * dx, start[1] + t * dy];
  return Math.sqrt(distSq(point, proj));
}

function simplify(points, epsilon) {
  if (points.length <= 3) return points;
  let maxDist = 0;
  let index = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i += 1) {
    const dist = perpendicularDistance(points[i], points[0], points[last]);
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplify(points.slice(0, index + 1), epsilon);
    const right = simplify(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [points[0], points[last]];
}

function ringArea(points) {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    area += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return Math.abs(area / 2);
}

function closeRing(points) {
  if (points.length < 3) return points;
  const first = points[0];
  const last = points[points.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) return points.concat([first]);
  return points;
}

function ringToPath(coords) {
  const projected = closeRing(coords.map(([lon, lat]) => project(lon, lat)));
  if (projected.length < 4) return '';
  if (ringArea(projected) < MIN_RING_AREA) return '';
  const simplified = simplify(projected, SIMPLIFY_EPS);
  if (simplified.length < 4) return '';
  return simplified
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point[0].toFixed(1)} ${point[1].toFixed(1)}`)
    .join('') + 'Z';
}

function geometryToPaths(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') {
    return (geometry.coordinates || []).map(ringToPath).filter(Boolean);
  }
  if (geometry.type === 'MultiPolygon') {
    const paths = [];
    for (const polygon of geometry.coordinates || []) {
      for (const ring of polygon) {
        const path = ringToPath(ring);
        if (path) paths.push(path);
      }
    }
    return paths;
  }
  return [];
}

const geojson = JSON.parse(readFileSync(input, 'utf8'));
const features = Array.isArray(geojson.features) ? geojson.features : [];
const paths = [];
for (const feature of features) {
  paths.push(...geometryToPaths(feature.geometry));
}

if (paths.length === 0) {
  throw new Error('No land paths generated from Natural Earth GeoJSON');
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <path class="land-fill" d="${paths.join('')}"></path>
</svg>
`;

const outDir = join(root, 'src/data');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'world-land.svg');
writeFileSync(outfile, svg);
console.log(`Wrote ${outfile} with ${paths.length} land rings (${svg.length} bytes)`);
