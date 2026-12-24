const params = new URLSearchParams(location.search);
const slug = params.get("facility") || "demo-gym";
let token = sessionStorage.getItem(`sportora:${slug}`);
let sports = [];
let resources = [];
let reservations = [];
let customers = [];

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function formatMinute(minute) {
  const hour = Math.floor(minute / 60);
  const min = minute % 60;
  return `${hour % 12 || 12}:${String(min).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric" })
    .format(new Date(`${value.slice(0, 10)}T12:00:00`));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

async function loadDashboard() {
  const data = await api(`/api/admin/${slug}/dashboard`);
  document.querySelector("#metric-today").textContent = data.todayBookings;
  document.querySelector("#metric-upcoming").textContent = data.upcomingBookings;
  document.querySelector("#metric-resources").textContent = data.activeResources;
  document.querySelector("#metric-customers").textContent = data.customers;
  document.querySelector("#recent-table").innerHTML = data.recentReservations.map(row => `
    <tr><td>${escapeHtml(row.customer)}<br><small>${escapeHtml(row.email)}</small></td>
      <td>${escapeHtml(row.sport)}</td><td>${escapeHtml(row.resource)}</td>
      <td>${formatDate(row.booking_date)}</td><td>${formatMinute(row.start_minute)}–${formatMinute(row.end_minute)}</td>
      <td><select class="status-select" data-reservation="${row.id}">
        ${["confirmed", "completed", "cancelled"].map(status =>
          `<option value="${status}" ${status === row.status ? "selected" : ""}>${status}</option>`
        ).join("")}</select></td></tr>`).join("");
}

async function loadReservations() {
  reservations = await api(`/api/admin/${slug}/reservations`);
  renderReservations();
}

function renderReservations() {
  const query = document.querySelector("#reservation-search").value.toLowerCase();
  document.querySelector("#reservations-table").innerHTML = reservations.filter(row =>
    `${row.customer} ${row.resource} ${row.sport} ${row.email}`.toLowerCase().includes(query)
  ).map(row => `
    <tr><td>${escapeHtml(row.customer)}<br><small>${escapeHtml(row.email)}</small></td>
      <td>${escapeHtml(row.sport)}</td><td>${escapeHtml(row.resource)}</td>
      <td>${formatDate(row.booking_date)}</td><td>${formatMinute(row.start_minute)}–${formatMinute(row.end_minute)}</td>
      <td><span class="status">${escapeHtml(row.status)}</span></td></tr>`).join("");
}

async function loadSports() {
  sports = await api(`/api/admin/${slug}/sports`);
  document.querySelector("#sports-grid").innerHTML = sports.map(sport => `
    <article class="sport-card"><h3>${escapeHtml(sport.name)}</h3>
      <p>Icon: ${escapeHtml(sport.icon)}</p><p>${sport.active ? "Active" : "Inactive"}</p></article>`
  ).join("");
  document.querySelector("#resource-sport").innerHTML = sports.map(sport =>
    `<option value="${sport.id}">${escapeHtml(sport.name)}</option>`
  ).join("");
}

async function loadResources() {
  resources = await api(`/api/admin/${slug}/resources`);
  document.querySelector("#resources-grid").innerHTML = resources.map(resource => `
    <article class="resource-card"><h3>${escapeHtml(resource.name)}</h3>
      <p>${escapeHtml(resource.sport)} · ${escapeHtml(resource.surface || "No surface")}</p>
      <p>Capacity ${resource.capacity} · ${resource.duration_minutes} min</p>
      <p><strong>$${(resource.price_cents / 100).toFixed(2)}</strong> per booking</p>
      <footer><span class="status">${resource.active ? "Active" : "Inactive"}</span>
      <button data-edit-resource="${resource.id}">Edit</button></footer></article>`
  ).join("");
  document.querySelector("#availability-resource").innerHTML = resources.filter(r => r.active).map(resource =>
    `<option value="${resource.id}">${escapeHtml(resource.name)}</option>`
  ).join("");
  renderAvailability();
}

async function loadCustomers() {
  customers = await api(`/api/admin/${slug}/customers`);
  renderCustomers();
}

function renderCustomers() {
  const query = document.querySelector("#customer-search").value.toLowerCase();
  document.querySelector("#customers-table").innerHTML = customers.filter(row =>
    `${row.name} ${row.email} ${row.phone}`.toLowerCase().includes(query)
  ).map(row => `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.email)}</td>
    <td>${escapeHtml(row.phone || "—")}</td><td>${row.bookings}</td><td>${formatDate(row.created_at)}</td></tr>`
  ).join("");
}

async function loadSettings() {
  const settings = await api(`/api/admin/${slug}/settings`);
  const form = document.querySelector("#settings-form");
  Object.entries(settings).forEach(([key, value]) => {
    if (form.elements[key]) form.elements[key].value = value;
  });
  renderAvailability();
}

async function loadBranding() {
  const profile = await api(`/api/f/${slug}/profile`);
  const form = document.querySelector("#branding-form");
  ["name", "address", "logo_url", "timezone", "currency", "primary_color", "accent_color"].forEach(key => {
    if (form.elements[key]) form.elements[key].value = profile[key] || "";
  });
}

async function renderAvailability() {
  const settings = await api(`/api/admin/${slug}/settings`);
  const opening = Number(settings.opening_minute || 540);
  const closing = Number(settings.closing_minute || 1380);
  const slot = Number(settings.slot_minutes || 60);
  const grid = document.querySelector("#availability-grid");
  grid.innerHTML = "";
  for (let minute = opening; minute + slot <= closing; minute += slot) {
    const button = document.createElement("button");
    button.className = "availability-slot";
    button.dataset.minute = minute;
    button.textContent = formatMinute(minute);
    grid.append(button);
  }
  const resourceId = Number(document.querySelector("#availability-resource").value);
  const date = document.querySelector("#availability-date").value;
  if (!resourceId || !date) return;
  const overrides = await api(`/api/admin/${slug}/availability?date=${date}&resourceId=${resourceId}`);
  overrides.filter(row => !row.available).forEach(row =>
    grid.querySelector(`[data-minute="${row.start_minute}"]`)?.classList.add("blocked")
  );
}

async function showPanel(name) {
  document.querySelectorAll(".panel").forEach(panel => panel.classList.toggle("active", panel.id === name));
  document.querySelectorAll("aside nav button").forEach(button =>
    button.classList.toggle("active", button.dataset.panel === name)
  );
  document.querySelector("#panel-title").textContent = name[0].toUpperCase() + name.slice(1);
  if (name === "overview") await loadDashboard();
  if (name === "reservations") await loadReservations();
  if (name === "sports") await loadSports();
  if (name === "resources") { await loadSports(); await loadResources(); }
  if (name === "customers") await loadCustomers();
  if (name === "settings") await loadSettings();
  if (name === "branding") await loadBranding();
  if (name === "availability") { await loadResources(); await loadSettings(); }
}

document.querySelector("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    const response = await fetch(`/api/admin/${slug}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: document.querySelector("#email").value,
        password: document.querySelector("#password").value
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    token = data.token;
    sessionStorage.setItem(`sportora:${slug}`, token);
    location.reload();
  } catch (error) {
    document.querySelector("#login-error").textContent = error.message;
  }
});

document.querySelectorAll("aside nav button").forEach(button =>
  button.addEventListener("click", () => showPanel(button.dataset.panel))
);
document.querySelector("#logout").addEventListener("click", () => {
  sessionStorage.removeItem(`sportora:${slug}`);
  location.reload();
});
document.querySelector("#reservation-search").addEventListener("input", renderReservations);
document.querySelector("#reservations-table").addEventListener("change", async event => {
  const select = event.target.closest("[data-reservation]");
  if (!select) return;
  await api(`/api/admin/${slug}/reservations/${select.dataset.reservation}`, {
    method: "PATCH",
    body: JSON.stringify({ status: select.value })
  });
  await loadReservations();
});
document.querySelector("#customer-search").addEventListener("input", renderCustomers);

document.querySelector("#add-sport").addEventListener("click", () => document.querySelector("#sport-modal").hidden = false);
document.querySelector("#sport-close").addEventListener("click", () => document.querySelector("#sport-modal").hidden = true);
document.querySelector("#sport-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  await api(`/api/admin/${slug}/sports`, {
    method: "POST",
    body: JSON.stringify({ name: form.elements.name.value, icon: form.elements.icon.value })
  });
  document.querySelector("#sport-modal").hidden = true;
  await loadSports();
});

document.querySelector("#add-resource").addEventListener("click", async () => {
  await loadSports();
  document.querySelector("#resource-form").reset();
  document.querySelector("#resource-form").elements.id.value = "";
  document.querySelector("#resource-modal h2").textContent = "Add space";
  document.querySelector("#resource-modal").hidden = false;
});
document.querySelector("#resource-close").addEventListener("click", () => document.querySelector("#resource-modal").hidden = true);
document.querySelector("#resource-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  const id = form.elements.id.value;
  await api(`/api/admin/${slug}/resources${id ? `/${id}` : ""}`, {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify({
      sportId: Number(form.elements.sportId.value),
      name: form.elements.name.value,
      surface: form.elements.surface.value,
      capacity: Number(form.elements.capacity.value),
      priceCents: Number(form.elements.priceCents.value),
      durationMinutes: Number(form.elements.durationMinutes.value)
    })
  });
  document.querySelector("#resource-modal").hidden = true;
  await loadResources();
});

document.querySelector("#resources-grid").addEventListener("click", async event => {
  const button = event.target.closest("[data-edit-resource]");
  if (!button) return;
  await loadSports();
  const resource = resources.find(item => item.id === Number(button.dataset.editResource));
  const form = document.querySelector("#resource-form");
  form.elements.id.value = resource.id;
  form.elements.name.value = resource.name;
  form.elements.sportId.value = resource.sport_id;
  form.elements.surface.value = resource.surface || "";
  form.elements.capacity.value = resource.capacity;
  form.elements.priceCents.value = resource.price_cents;
  form.elements.durationMinutes.value = resource.duration_minutes;
  document.querySelector("#resource-modal h2").textContent = "Edit space";
  document.querySelector("#resource-modal").hidden = false;
});

document.querySelector("#settings-form").addEventListener("submit", async event => {
  event.preventDefault();
  const body = Object.fromEntries([...event.target.elements].filter(el => el.name).map(el => [el.name, el.value]));
  await api(`/api/admin/${slug}/settings`, { method: "PUT", body: JSON.stringify(body) });
  document.querySelector("#settings-status").textContent = "Settings saved";
});
document.querySelector("#branding-form").addEventListener("submit", async event => {
  event.preventDefault();
  const body = Object.fromEntries([...event.target.elements].filter(el => el.name).map(el => [el.name, el.value]));
  await api(`/api/admin/${slug}/branding`, { method: "PUT", body: JSON.stringify(body) });
  document.querySelector("#branding-status").textContent = "Branding saved";
});

document.querySelector("#availability-grid").addEventListener("click", async event => {
  const button = event.target.closest("[data-minute]");
  if (!button) return;
  const resourceId = Number(document.querySelector("#availability-resource").value);
  const date = document.querySelector("#availability-date").value;
  if (!resourceId || !date) return;
  const available = button.classList.contains("blocked");
  await api(`/api/admin/${slug}/availability`, {
    method: "PUT",
    body: JSON.stringify({ resourceId, date, minute: Number(button.dataset.minute), available })
  });
  button.classList.toggle("blocked", !available);
});
document.querySelector("#availability-resource").addEventListener("change", renderAvailability);
document.querySelector("#availability-date").addEventListener("change", renderAvailability);
document.querySelector("#availability-date").value = new Date().toISOString().slice(0, 10);
document.querySelector("#public-link").href = `/f/${slug}`;

if (token) {
  document.querySelector("#login-screen").hidden = true;
  document.querySelector("#admin-app").hidden = false;
  showPanel("overview");
}
