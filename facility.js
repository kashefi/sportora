const slug = location.pathname.split("/").filter(Boolean)[1] || "demo-gym";
let profile;
let availability;
let selected;
let durationSlots = 1;

function localISO(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function formatTime(minute) {
  const hour = Math.floor(minute / 60);
  const min = minute % 60;
  return `${hour % 12 || 12}:${String(min).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}

function formatMoney(cents) {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: profile?.currency || "CAD"
  }).format(cents / 100);
}

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "Content-Type": "application/json", ...options.headers } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function loadProfile() {
  profile = await api(`/api/f/${slug}/profile`);
  document.title = `${profile.name} — Booking`;
  document.querySelector("#brand-name").textContent = profile.name;
  document.querySelector("#footer-name").textContent = profile.name;
  document.querySelector("#footer-address").textContent = profile.address;
  document.querySelector("#facility-location").textContent = profile.address || "Your local sport facility";
  document.querySelector("#facility-title").innerHTML = `Find your<br><em>next game.</em>`;
  document.querySelector("#admin-link").href = `/admin?facility=${slug}`;
  document.documentElement.style.setProperty("--primary", profile.primary_color);
  document.documentElement.style.setProperty("--accent", profile.accent_color);
  if (profile.logo_url) document.querySelector("#brand-mark").innerHTML = `<img src="${profile.logo_url}" alt="">`;
  const sports = await api(`/api/f/${slug}/sports`);
  document.querySelector("#sport-select").innerHTML = sports.map(sport =>
    `<option value="${sport.id}">${sport.name}</option>`
  ).join("");
  document.querySelector("#sport-select").addEventListener("change", loadAvailability);
  document.querySelector("#duration-select").addEventListener("change", () => {
    durationSlots = Number(document.querySelector("#duration-select").value);
    selected = null;
    document.querySelector("#continue").disabled = true;
    document.querySelectorAll(".resource.selected").forEach(item => item.classList.remove("selected"));
  });
  document.querySelector("#date-input").value = localISO();
  loadAvailability();
}

async function loadAvailability() {
  const sportId = document.querySelector("#sport-select").value;
  const date = document.querySelector("#date-input").value;
  if (!sportId || !date) return;
  selected = null;
  document.querySelector("#continue").disabled = true;
  document.querySelector("#availability").innerHTML = '<div class="loading">Loading availability…</div>';
  availability = await api(`/api/f/${slug}/availability?date=${date}&sportId=${sportId}`);
  document.querySelector("#duration-select").innerHTML = [1, 2, 3, 4].map(slots =>
    `<option value="${slots}">${slots} ${slots === 1 ? "hour" : "hours"}</option>`
  ).join("");
  durationSlots = 1;
  const container = document.querySelector("#availability");
  container.innerHTML = "";
  availability.slots.forEach(slot => {
    const row = document.createElement("div");
    row.className = "time-row";
    row.innerHTML = `<b>${formatTime(slot.minute)}</b>`;
    slot.resources.forEach(resource => {
      const button = document.createElement("button");
      button.className = `resource ${resource.available ? "available" : "blocked"}`;
      button.dataset.minute = slot.minute;
      button.dataset.resourceId = resource.id;
      button.disabled = !resource.available;
      button.innerHTML = `<span>${resource.name}</span><small>${resource.price}</small>`;
      button.addEventListener("click", () => selectResource(button, slot, resource));
      row.append(button);
    });
    container.append(row);
  });
}

function selectResource(button, slot, resource) {
  const startIndex = availability.slots.findIndex(item => item.minute === slot.minute);
  const requestedSlots = availability.slots.slice(startIndex, startIndex + durationSlots);
  const rangeAvailable = requestedSlots.length === durationSlots && requestedSlots.every(item => {
    const matchingResource = item.resources.find(candidate => candidate.id === resource.id);
    return matchingResource?.available;
  });
  if (!rangeAvailable) {
    document.querySelector("#toast").textContent = "That duration is not available";
    document.querySelector("#toast").classList.add("show");
    setTimeout(() => document.querySelector("#toast").classList.remove("show"), 2500);
    return;
  }
  document.querySelectorAll(".resource.selected").forEach(item => item.classList.remove("selected"));
  requestedSlots.forEach(item => {
    const rangeButton = document.querySelector(
      `.resource[data-minute="${item.minute}"][data-resource-id="${resource.id}"]`
    );
    rangeButton?.classList.add("selected");
  });
  selected = { slot, resource, durationSlots };
  document.querySelector("#continue").disabled = false;
}

document.querySelector("#date-input").addEventListener("change", loadAvailability);
document.querySelector("#today").addEventListener("click", () => {
  document.querySelector("#date-input").value = localISO();
  loadAvailability();
});
document.querySelector("#continue").addEventListener("click", () => {
  if (!selected) return;
  document.querySelector("#summary-sport").textContent = document.querySelector("#sport-select").selectedOptions[0].text;
  document.querySelector("#summary-resource").textContent = selected.resource.name;
  const durationMinutes = selected.durationSlots * availability.slotMinutes;
  document.querySelector("#summary-time").textContent =
    `${document.querySelector("#date-input").value} · ${formatTime(selected.slot.minute)}–${formatTime(selected.slot.minute + durationMinutes)}`;
  document.querySelector("#summary-price").textContent =
    formatMoney(selected.resource.price_cents * selected.durationSlots);
  document.querySelector("#modal").hidden = false;
});
document.querySelector("#modal-close").addEventListener("click", () => document.querySelector("#modal").hidden = true);
document.querySelector("#booking-form").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    await api(`/api/f/${slug}/reservations`, {
      method: "POST",
      body: JSON.stringify({
        resourceId: selected.resource.id,
        date: document.querySelector("#date-input").value,
        minute: selected.slot.minute,
        durationMinutes: selected.durationSlots * availability.slotMinutes,
        name: document.querySelector("#name-input").value,
        email: document.querySelector("#email-input").value,
        phone: document.querySelector("#phone-input").value
      })
    });
    document.querySelector("#modal").hidden = true;
    document.querySelector("#toast").textContent = "Reservation confirmed";
    document.querySelector("#toast").classList.add("show");
    setTimeout(() => document.querySelector("#toast").classList.remove("show"), 2500);
    loadAvailability();
  } catch (error) {
    document.querySelector("#toast").textContent = error.message;
    document.querySelector("#toast").classList.add("show");
  }
});

loadProfile().catch(error => {
  document.querySelector("#availability").innerHTML = `<div class="error">${error.message}</div>`;
});
