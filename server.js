const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "sportora.db");
const PLATFORM_PASSWORD = process.env.PLATFORM_PASSWORD || "platform123";
const ROOT = __dirname;
const sessions = new Map();

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS facilities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    logo_url TEXT,
    address TEXT,
    timezone TEXT NOT NULL DEFAULT 'America/Toronto',
    currency TEXT NOT NULL DEFAULT 'CAD',
    primary_color TEXT NOT NULL DEFAULT '#173f35',
    accent_color TEXT NOT NULL DEFAULT '#d9f46f',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS facility_admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'facility_admin',
    UNIQUE(facility_id, email)
  );
  CREATE TABLE IF NOT EXISTS sports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'sport',
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE(facility_id, name)
  );
  CREATE TABLE IF NOT EXISTS resources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    sport_id INTEGER NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    surface TEXT,
    capacity INTEGER NOT NULL DEFAULT 12,
    price_cents INTEGER NOT NULL DEFAULT 0,
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE(facility_id, sport_id, name)
  );
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(facility_id, email)
  );
  CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    resource_id INTEGER NOT NULL REFERENCES resources(id),
    customer_id INTEGER REFERENCES customers(id),
    booking_date TEXT NOT NULL,
    start_minute INTEGER NOT NULL,
    end_minute INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    price_cents INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(facility_id, resource_id, booking_date, start_minute)
  );
  CREATE TABLE IF NOT EXISTS availability_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    booking_date TEXT NOT NULL,
    start_minute INTEGER NOT NULL,
    available INTEGER NOT NULL DEFAULT 1,
    UNIQUE(facility_id, resource_id, booking_date, start_minute)
  );
  CREATE TABLE IF NOT EXISTS facility_settings (
    facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (facility_id, key)
  );
`);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const check = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(check, "hex"));
}

function seedDemo() {
  const existing = db.prepare("SELECT id FROM facilities WHERE slug = 'demo-gym'").get();
  if (existing) return;
  const facility = db.prepare(`
    INSERT INTO facilities (slug, name, address, timezone, currency, primary_color, accent_color)
    VALUES ('demo-gym', 'Demo Sports Centre', '123 Active Avenue', 'America/Toronto', 'CAD', '#173f35', '#d9f46f')
  `).run();
  const facilityId = Number(facility.lastInsertRowid);
  db.prepare("INSERT INTO facility_admins (facility_id, email, password_hash, name) VALUES (?, ?, ?, ?)")
    .run(facilityId, "admin@demo-gym.com", hashPassword("admin123"), "Facility Admin");
  const insertSport = db.prepare("INSERT INTO sports (facility_id, name, icon) VALUES (?, ?, ?)");
  const volleyball = insertSport.run(facilityId, "Volleyball", "volleyball").lastInsertRowid;
  const basketball = insertSport.run(facilityId, "Basketball", "basketball").lastInsertRowid;
  const badminton = insertSport.run(facilityId, "Badminton", "badminton").lastInsertRowid;
  const insertResource = db.prepare(`
    INSERT INTO resources (facility_id, sport_id, name, surface, capacity, price_cents, duration_minutes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  [
    [volleyball, "Volleyball Court 1", "Indoor wood", 12, 4200, 60],
    [volleyball, "Volleyball Court 2", "Indoor wood", 12, 4200, 60],
    [basketball, "Basketball Court 1", "Hardwood", 10, 3800, 60],
    [badminton, "Badminton Court 1", "Rubber", 4, 2400, 60]
  ].forEach(([sportId, name, surface, capacity, price, duration]) =>
    insertResource.run(facilityId, sportId, name, surface, capacity, price, duration)
  );
  const settings = {
    opening_minute: "540",
    closing_minute: "1380",
    slot_minutes: "60",
    booking_window_days: "21",
    cancellation_hours: "24",
    allow_guest_booking: "true",
    tax_percent: "0"
  };
  const insertSetting = db.prepare(
    "INSERT INTO facility_settings (facility_id, key, value) VALUES (?, ?, ?)"
  );
  Object.entries(settings).forEach(([key, value]) => insertSetting.run(facilityId, key, value));
}
seedDemo();

function json(res, status, value) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
  });
}

function getFacility(slug) {
  return db.prepare("SELECT * FROM facilities WHERE slug = ? AND active = 1").get(slug);
}

function getSettings(facilityId) {
  return Object.fromEntries(
    db.prepare("SELECT key, value FROM facility_settings WHERE facility_id = ?").all(facilityId)
      .map(row => [row.key, row.value])
  );
}

function auth(req, res, facilityId) {
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  const session = token && sessions.get(token);
  if (!session || session.facilityId !== facilityId) {
    json(res, 401, { error: "Authentication required" });
    return null;
  }
  return session;
}

function isAvailable(facilityId, resourceId, date, startMinute, endMinute) {
  const override = db.prepare(`
    SELECT available FROM availability_overrides
    WHERE facility_id = ? AND resource_id = ? AND booking_date = ? AND start_minute = ?
  `).get(facilityId, resourceId, date, startMinute);
  if (override) return Boolean(override.available);
  return !db.prepare(`
    SELECT 1 FROM reservations
    WHERE facility_id = ? AND resource_id = ? AND booking_date = ?
      AND start_minute < ? AND end_minute > ? AND status != 'cancelled'
  `).get(facilityId, resourceId, date, endMinute, startMinute);
}

function isRangeAvailable(facilityId, resourceId, date, startMinute, endMinute, slotMinutes) {
  for (let minute = startMinute; minute < endMinute; minute += slotMinutes) {
    if (!isAvailable(facilityId, resourceId, date, minute, minute + slotMinutes)) return false;
  }
  return true;
}

function minutesToTime(minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function validateBookingDate(date, bookingWindowDays) {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  const todayUTC = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const latest = todayUTC + Number(bookingWindowDays || 21) * 86400000;
  return parsed.getTime() >= todayUTC && parsed.getTime() <= latest;
}

function money(cents, currency) {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(cents / 100);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;
  if (method === "OPTIONS") return json(res, 204, {});

  try {
    if (url.pathname === "/api/platform/facilities" && method === "GET") {
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      if (token !== PLATFORM_PASSWORD) return json(res, 401, { error: "Platform authentication required" });
      return json(res, 200, db.prepare("SELECT * FROM facilities ORDER BY name").all());
    }

    if (url.pathname === "/api/platform/facilities" && method === "POST") {
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      if (token !== PLATFORM_PASSWORD) return json(res, 401, { error: "Platform authentication required" });
      const body = await readBody(req);
      if (!body.slug || !body.name || !body.adminEmail || !body.adminPassword) {
        return json(res, 400, { error: "slug, name, adminEmail and adminPassword are required" });
      }
      const result = db.prepare(`
        INSERT INTO facilities (slug, name, address, timezone, currency, primary_color, accent_color)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        body.slug.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        body.name,
        body.address || "",
        body.timezone || "America/Toronto",
        body.currency || "CAD",
        body.primary_color || "#173f35",
        body.accent_color || "#d9f46f"
      );
      const facilityId = Number(result.lastInsertRowid);
      db.prepare("INSERT INTO facility_admins (facility_id, email, password_hash, name) VALUES (?, ?, ?, ?)")
        .run(facilityId, body.adminEmail.toLowerCase(), hashPassword(body.adminPassword), body.adminName || "Facility Admin");
      return json(res, 201, { id: facilityId, slug: body.slug });
    }

    const publicMatch = url.pathname.match(/^\/api\/f\/([^/]+)\/(.*)$/);
    if (publicMatch) {
      const slug = publicMatch[1];
      const endpoint = publicMatch[2];
      const facility = getFacility(slug);
      if (!facility) return json(res, 404, { error: "Facility not found" });
      const facilityId = facility.id;

      if (endpoint === "profile" && method === "GET") {
        const settings = getSettings(facilityId);
        return json(res, 200, {
          ...facility,
          settings,
          publicUrl: `/f/${slug}`
        });
      }

      if (endpoint === "sports" && method === "GET") {
        return json(res, 200, db.prepare(
          "SELECT id, name, icon FROM sports WHERE facility_id = ? AND active = 1 ORDER BY name"
        ).all(facilityId));
      }

      if (endpoint === "availability" && method === "GET") {
        const date = url.searchParams.get("date");
        const sportId = Number(url.searchParams.get("sportId"));
        if (!date || !sportId) return json(res, 400, { error: "date and sportId are required" });
        const settings = getSettings(facilityId);
        const opening = Number(settings.opening_minute || 540);
        const closing = Number(settings.closing_minute || 1380);
        const slotMinutes = Number(settings.slot_minutes || 60);
        const resources = db.prepare(`
          SELECT id, name, surface, capacity, price_cents, duration_minutes
          FROM resources WHERE facility_id = ? AND sport_id = ? AND active = 1 ORDER BY name
        `).all(facilityId, sportId);
        const slots = [];
        for (let minute = opening; minute + slotMinutes <= closing; minute += slotMinutes) {
          slots.push({ minute, time: minutesToTime(minute), resources: resources.map(resource => ({
            ...resource,
            price: money(resource.price_cents, facility.currency),
            available: isAvailable(facilityId, resource.id, date, minute, minute + slotMinutes)
          })) });
        }
        return json(res, 200, { date, slotMinutes, slots });
      }

      if (endpoint === "reservations" && method === "POST") {
        const body = await readBody(req);
        const { resourceId, date, minute, name, email, phone } = body;
        if (!resourceId || !date || !Number.isInteger(minute) || !name || !email) {
          return json(res, 400, { error: "resourceId, date, minute, name and email are required" });
        }
        const resource = db.prepare(`
          SELECT * FROM resources WHERE id = ? AND facility_id = ? AND active = 1
        `).get(resourceId, facilityId);
        if (!resource) return json(res, 404, { error: "Resource not found" });
        const settings = getSettings(facilityId);
        const slotMinutes = Number(settings.slot_minutes || 60);
        const durationMinutes = Number(body.durationMinutes || resource.duration_minutes);
        const closingMinute = Number(settings.closing_minute || 1380);
        if (!validateBookingDate(date, settings.booking_window_days)) {
          return json(res, 400, { error: "Date is outside the booking window" });
        }
        if (!Number.isInteger(durationMinutes) || durationMinutes < slotMinutes ||
          durationMinutes % slotMinutes !== 0 || minute + durationMinutes > closingMinute) {
          return json(res, 400, { error: "Invalid booking duration" });
        }
        if (!isRangeAvailable(facilityId, resourceId, date, minute, minute + durationMinutes, slotMinutes)) {
          return json(res, 409, { error: "This time is no longer available" });
        }
        let customer = db.prepare(
          "SELECT id FROM customers WHERE facility_id = ? AND email = ?"
        ).get(facilityId, email.toLowerCase());
        if (!customer) {
          const result = db.prepare(
            "INSERT INTO customers (facility_id, name, email, phone) VALUES (?, ?, ?, ?)"
          ).run(facilityId, name.trim(), email.trim().toLowerCase(), phone?.trim() || null);
          customer = { id: Number(result.lastInsertRowid) };
        }
        const result = db.prepare(`
          INSERT INTO reservations
          (facility_id, resource_id, customer_id, booking_date, start_minute, end_minute, price_cents)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          facilityId,
          resourceId,
          customer.id,
          date,
          minute,
          minute + durationMinutes,
          resource.price_cents * (durationMinutes / slotMinutes)
        );
        return json(res, 201, {
          id: Number(result.lastInsertRowid),
          message: "Reservation confirmed",
          startMinute: minute,
          endMinute: minute + durationMinutes,
          totalCents: resource.price_cents * (durationMinutes / slotMinutes)
        });
      }
    }

    const adminMatch = url.pathname.match(/^\/api\/admin\/([^/]+)\/(.*)$/);
    if (adminMatch) {
      const slug = adminMatch[1];
      const endpoint = adminMatch[2];
      const facility = getFacility(slug);
      if (!facility) return json(res, 404, { error: "Facility not found" });
      const facilityId = facility.id;

      if (endpoint === "login" && method === "POST") {
        const body = await readBody(req);
        const admin = db.prepare(
          "SELECT * FROM facility_admins WHERE facility_id = ? AND email = ?"
        ).get(facilityId, body.email?.toLowerCase());
        if (!admin || !verifyPassword(body.password || "", admin.password_hash)) {
          return json(res, 401, { error: "Incorrect email or password" });
        }
        const token = crypto.randomBytes(24).toString("hex");
        sessions.set(token, { facilityId, adminId: admin.id, role: admin.role });
        return json(res, 200, { token, facility: { slug, name: facility.name } });
      }

      if (!auth(req, res, facilityId)) return;

      if (endpoint === "dashboard" && method === "GET") {
        const today = new Date().toISOString().slice(0, 10);
        return json(res, 200, {
          todayBookings: db.prepare(
            "SELECT COUNT(*) AS count FROM reservations WHERE facility_id = ? AND booking_date = ? AND status != 'cancelled'"
          ).get(facilityId, today).count,
          upcomingBookings: db.prepare(
            "SELECT COUNT(*) AS count FROM reservations WHERE facility_id = ? AND booking_date >= ? AND status != 'cancelled'"
          ).get(facilityId, today).count,
          activeResources: db.prepare(
            "SELECT COUNT(*) AS count FROM resources WHERE facility_id = ? AND active = 1"
          ).get(facilityId).count,
          customers: db.prepare(
            "SELECT COUNT(*) AS count FROM customers WHERE facility_id = ?"
          ).get(facilityId).count,
          recentReservations: db.prepare(`
            SELECT r.*, res.name AS resource, s.name AS sport, c.name AS customer, c.email
            FROM reservations r JOIN resources res ON res.id = r.resource_id
            JOIN sports s ON s.id = res.sport_id LEFT JOIN customers c ON c.id = r.customer_id
            WHERE r.facility_id = ? ORDER BY r.created_at DESC LIMIT 8
          `).all(facilityId)
        });
      }

      if (endpoint === "settings" && method === "GET") {
        return json(res, 200, getSettings(facilityId));
      }

      if (endpoint === "settings" && method === "PUT") {
        const body = await readBody(req);
        const statement = db.prepare(
          "INSERT OR REPLACE INTO facility_settings (facility_id, key, value) VALUES (?, ?, ?)"
        );
        Object.entries(body).forEach(([key, value]) => statement.run(facilityId, key, String(value)));
        return json(res, 200, { success: true });
      }

      if (endpoint === "branding" && method === "PUT") {
        const body = await readBody(req);
        db.prepare(`
          UPDATE facilities SET name = ?, logo_url = ?, address = ?, timezone = ?, currency = ?,
          primary_color = ?, accent_color = ? WHERE id = ?
        `).run(
          body.name, body.logo_url || null, body.address || "", body.timezone,
          body.currency, body.primary_color, body.accent_color, facilityId
        );
        return json(res, 200, { success: true });
      }

      if (endpoint === "sports" && method === "GET") {
        return json(res, 200, db.prepare(
          "SELECT * FROM sports WHERE facility_id = ? ORDER BY name"
        ).all(facilityId));
      }

      if (endpoint === "sports" && method === "POST") {
        const body = await readBody(req);
        const result = db.prepare(
          "INSERT INTO sports (facility_id, name, icon, active) VALUES (?, ?, ?, ?)"
        ).run(facilityId, body.name, body.icon || "sport", body.active === false ? 0 : 1);
        return json(res, 201, { id: Number(result.lastInsertRowid) });
      }

      if (endpoint.startsWith("sports/") && method === "PATCH") {
        const id = Number(endpoint.split("/")[1]);
        const body = await readBody(req);
        db.prepare("UPDATE sports SET name = ?, icon = ?, active = ? WHERE id = ? AND facility_id = ?")
          .run(body.name, body.icon, body.active === false ? 0 : 1, id, facilityId);
        return json(res, 200, { success: true });
      }

      if (endpoint === "resources" && method === "GET") {
        return json(res, 200, db.prepare(`
          SELECT r.*, s.name AS sport FROM resources r JOIN sports s ON s.id = r.sport_id
          WHERE r.facility_id = ? ORDER BY s.name, r.name
        `).all(facilityId));
      }

      if (endpoint === "resources" && method === "POST") {
        const body = await readBody(req);
        const result = db.prepare(`
          INSERT INTO resources
          (facility_id, sport_id, name, surface, capacity, price_cents, duration_minutes, active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          facilityId, body.sportId, body.name, body.surface || "", Number(body.capacity || 12),
          Number(body.priceCents || 0), Number(body.durationMinutes || 60), body.active === false ? 0 : 1
        );
        return json(res, 201, { id: Number(result.lastInsertRowid) });
      }

      if (endpoint.startsWith("resources/") && method === "PATCH") {
        const id = Number(endpoint.split("/")[1]);
        const body = await readBody(req);
        db.prepare(`
          UPDATE resources SET sport_id = ?, name = ?, surface = ?, capacity = ?, price_cents = ?,
          duration_minutes = ?, active = ? WHERE id = ? AND facility_id = ?
        `).run(
          body.sportId, body.name, body.surface, Number(body.capacity),
          Number(body.priceCents), Number(body.durationMinutes), body.active === false ? 0 : 1,
          id, facilityId
        );
        return json(res, 200, { success: true });
      }

      if (endpoint === "reservations" && method === "GET") {
        return json(res, 200, db.prepare(`
          SELECT r.*, res.name AS resource, s.name AS sport, c.name AS customer, c.email, c.phone
          FROM reservations r JOIN resources res ON res.id = r.resource_id
          JOIN sports s ON s.id = res.sport_id LEFT JOIN customers c ON c.id = r.customer_id
          WHERE r.facility_id = ? ORDER BY r.booking_date DESC, r.start_minute DESC
        `).all(facilityId));
      }

      if (endpoint.startsWith("reservations/") && method === "PATCH") {
        const id = Number(endpoint.split("/")[1]);
        const body = await readBody(req);
        db.prepare(
          "UPDATE reservations SET status = ?, notes = ? WHERE id = ? AND facility_id = ?"
        ).run(body.status, body.notes || null, id, facilityId);
        return json(res, 200, { success: true });
      }

      if (endpoint === "customers" && method === "GET") {
        return json(res, 200, db.prepare(`
          SELECT c.*, COUNT(r.id) AS bookings FROM customers c
          LEFT JOIN reservations r ON r.customer_id = c.id
          WHERE c.facility_id = ? GROUP BY c.id ORDER BY c.created_at DESC
        `).all(facilityId));
      }

      if (endpoint === "availability" && method === "PUT") {
        const body = await readBody(req);
        db.prepare(`
          INSERT OR REPLACE INTO availability_overrides
          (facility_id, resource_id, booking_date, start_minute, available)
          VALUES (?, ?, ?, ?, ?)
        `).run(facilityId, body.resourceId, body.date, body.minute, body.available ? 1 : 0);
        return json(res, 200, { success: true });
      }

      if (endpoint === "availability" && method === "GET") {
        const date = url.searchParams.get("date");
        const resourceId = Number(url.searchParams.get("resourceId"));
        if (!date || !resourceId) return json(res, 400, { error: "date and resourceId are required" });
        return json(res, 200, db.prepare(`
          SELECT start_minute, available FROM availability_overrides
          WHERE facility_id = ? AND resource_id = ? AND booking_date = ?
        `).all(facilityId, resourceId, date));
      }
    }

    if (url.pathname === "/api/platform/login" && method === "POST") {
      const body = await readBody(req);
      if (body.password !== PLATFORM_PASSWORD) return json(res, 401, { error: "Incorrect password" });
      return json(res, 200, { token: PLATFORM_PASSWORD });
    }

    const filePath = url.pathname === "/" ? "index.html"
      : url.pathname === "/admin" ? "admin.html"
      : url.pathname === "/platform" ? "platform.html"
      : url.pathname === "/mobile" ? "mobile.html"
      : url.pathname.startsWith("/f/") ? "facility.html"
      : url.pathname.slice(1);
    const absolute = path.resolve(ROOT, filePath);
    if (!absolute.startsWith(ROOT) || !fs.existsSync(absolute) || fs.statSync(absolute).isDirectory()) {
      return json(res, 404, { error: "Not found" });
    }
    const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };
    res.writeHead(200, { "Content-Type": types[path.extname(absolute)] || "application/octet-stream" });
    res.end(fs.readFileSync(absolute));
  } catch (error) {
    console.error(error);
    json(res, 500, { error: error.message || "Server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Sportora running at http://localhost:${PORT}`);
  console.log(`Demo facility: http://localhost:${PORT}/f/demo-gym`);
  console.log(`Facility admin: http://localhost:${PORT}/admin?facility=demo-gym`);
  console.log(`Platform admin: http://localhost:${PORT}/platform`);
});
