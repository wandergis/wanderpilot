/**
 * 在地图上量距离和面积。
 *
 * 和分析面板里的「计算面积长度」不是一回事：那个给**已有要素**加 area/length
 * 列，这个是**人在图上点**出来的临时测量 —— 应急、踏勘、看两个地方多远，
 * 都是当场量的东西，不该先建一张表。
 *
 * ## 为什么用球面公式而不是投影
 *
 * 数据是 3857（Web Mercator），在高纬度面积能放大好几倍 —— 用平面公式算出来
 * 是错的，而且错得很安静。这里一律先拿到经纬度，再用球面公式算。
 *
 * 地球当球而不是椭球：差 0.3% 左右，量个距离够用。要更准就走 SQL 的
 * `ST_Distance_Spheroid` —— 但那要建表，不是"在图上点两下"该有的代价。
 */

const EARTH_RADIUS = 6371008.8; // IUGG 平均半径（米）

const toRad = (deg) => (deg * Math.PI) / 180;

/**
 * 两点间大圆距离（米）。
 *
 * Haversine：短距离数值稳定，长距离也对。用余弦公式在很近的两点会因浮点
 * 相减丢精度 —— 而"量一下这两个门口有多远"恰恰是最近的场景。
 */
export function distanceMeters(a, b) {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 折线总长（米）。 */
export function pathMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += distanceMeters(points[i - 1], points[i]);
  return total;
}

/**
 * 多边形面积（平方米）。
 *
 * 球面多边形面积：先算球面三角形的角和，减去 (n-2)π 得球面盈余，乘 R²。
 * 比投影后算平面面积准 —— 在 3857 上直接算会把面积放大 1/cos²(纬度)，
 * 北京（40°N）能差 1.7 倍。
 */
export function polygonArea(points) {
  const n = points.length;
  if (n < 3) return 0;
  /* 判断绕向：正向（逆时针）和反向算出来的盈余符号相反，取绝对值即可。 */
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const [lng1, lat1] = points[i];
    const [lng2, lat2] = points[(i + 1) % n];
    sum += toRad(lng2 - lng1) * (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((sum * EARTH_RADIUS * EARTH_RADIUS) / 2);
}

/** 人读的长度：米 / 公里。 */
export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return "—";
  if (meters < 1000) return `${meters.toFixed(meters < 10 ? 2 : 0)} m`;
  if (meters < 100_000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters / 1000)} km`;
}

/** 人读的面积：平方米 / 公顷 / 平方公里 / 万亩那种太土的不用。 */
export function formatArea(squareMeters) {
  if (!Number.isFinite(squareMeters)) return "—";
  if (squareMeters < 10_000) return `${squareMeters.toFixed(0)} m²`;
  if (squareMeters < 1_000_000) return `${(squareMeters / 10_000).toFixed(2)} 公顷`;
  return `${(squareMeters / 1_000_000).toFixed(2)} km²`;
}