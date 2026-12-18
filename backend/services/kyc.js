// Live-capture KYC helpers: address check (live GPS vs registered city) and face-template matching
const { db } = require("../database");

// Approximate city-centre coordinates for the cities our sign-up offers (demo address check, not a street-level lookup)
const CITY_COORDS = {
  Hyderabad: [17.385, 78.4867], Vijayawada: [16.5062, 80.648], Tirupati: [13.6288, 79.4192], Kakinada: [16.9891, 82.2475],
  Visakhapatnam: [17.6868, 83.2185], Guntur: [16.3067, 80.4365], Rajahmundry: [17.0005, 81.804], Bengaluru: [12.9716, 77.5946],
  Chennai: [13.0827, 80.2707], Mumbai: [19.076, 72.8777], Delhi: [28.7041, 77.1025], Pune: [18.5204, 73.8567],
  Kolkata: [22.5726, 88.3639], Ahmedabad: [23.0225, 72.5714], Jaipur: [26.9124, 75.7873],
};
const MAX_KM = Number(process.env.KYC_MAX_DISTANCE_KM || 60);

const toRad = (d) => (d * Math.PI) / 180;
function distanceKm(lat1, lon1, lat2, lon2) {
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/** Compares a live GPS fix with the city on the member's profile. */
function addressCheck(member, lat, lon) {
  const c = CITY_COORDS[member.city];
  if (!c) return { match: null, distance_km: null, note: `No reference coordinates for ${member.city}; location recorded but not compared` };
  const d = Math.round(distanceKm(lat, lon, c[0], c[1]) * 10) / 10;
  return d <= MAX_KM
    ? { match: true, distance_km: d, note: `Live location is ${d} km from ${member.city} (limit ${MAX_KM} km)` }
    : { match: false, distance_km: d, note: `Live location is ${d} km from the registered city ${member.city} (limit ${MAX_KM} km)` };
}

const FACE_THRESHOLD = Number(process.env.FACE_MATCH_THRESHOLD || 0.5); // euclidean distance between 128-d face descriptors; lower = more alike
const validDescriptor = (d) => Array.isArray(d) && d.length === 128 && d.every((x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) < 10);
const faceDistance = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0));

function faceCompare(memberId, descriptor) {
  const row = db.prepare("SELECT descriptor_json FROM face_templates WHERE member_id=?").get(memberId);
  if (!row) return { enrolled: false };
  const dist = faceDistance(JSON.parse(row.descriptor_json), descriptor);
  return { enrolled: true, distance: Math.round(dist * 1000) / 1000, threshold: FACE_THRESHOLD, match: dist <= FACE_THRESHOLD };
}

function status(memberId) {
  const cap = db.prepare("SELECT * FROM live_captures WHERE member_id=? ORDER BY id DESC LIMIT 1").get(memberId);
  const face = db.prepare("SELECT enrolled_at FROM face_templates WHERE member_id=?").get(memberId);
  return { live_capture: cap ? { cid: cap.cid, captured_at: cap.captured_at, lat: cap.lat, lon: cap.lon, registered_city: cap.registered_city, distance_km: cap.distance_km,
    address_match: cap.address_match === null ? null : !!cap.address_match, note: cap.location_note } : null,
    face: { enrolled: !!face, enrolled_at: face?.enrolled_at || null } };
}

module.exports = { CITY_COORDS, MAX_KM, distanceKm, addressCheck, FACE_THRESHOLD, validDescriptor, faceDistance, faceCompare, status };
