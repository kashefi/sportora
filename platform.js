let token = sessionStorage.getItem("sportora:platform");
let facilities = [];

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

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

async function loadFacilities() {
  facilities = await api("/api/platform/facilities");
  renderFacilities();
  document.querySelector("#facility-count").textContent = facilities.length;
  document.querySelector("#active-count").textContent = facilities.filter(f => f.active).length;
}

function renderFacilities() {
  const query = document.querySelector("#facility-search").value.toLowerCase();
  document.querySelector("#facility-table").innerHTML = facilities.filter(f =>
    `${f.name} ${f.slug} ${f.address}`.toLowerCase().includes(query)
  ).map(f => `<tr><td><strong>${escapeHtml(f.name)}</strong><br><small>${escapeHtml(f.address || "No address")}</small></td>
    <td>${escapeHtml(f.slug)}</td><td>${escapeHtml(f.currency)}</td><td>${escapeHtml(f.timezone)}</td>
    <td><span class="status">${f.active ? "Active" : "Inactive"}</span></td>
    <td><a href="/f/${escapeHtml(f.slug)}" target="_blank">Public ↗</a>
      <a href="/admin?facility=${escapeHtml(f.slug)}" target="_blank">Admin ↗</a></td></tr>`
  ).join("");
}

document.querySelector("#platform-login").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    const response = await fetch("/api/platform/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: document.querySelector("#platform-password").value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    token = data.token;
    sessionStorage.setItem("sportora:platform", token);
    location.reload();
  } catch (error) {
    document.querySelector("#login-error").textContent = error.message;
  }
});

document.querySelector("#logout").addEventListener("click", () => {
  sessionStorage.removeItem("sportora:platform");
  location.reload();
});
document.querySelector("#facility-search").addEventListener("input", renderFacilities);
document.querySelector("#add-facility").addEventListener("click", () => document.querySelector("#facility-modal").hidden = false);
document.querySelector("#facility-close").addEventListener("click", () => document.querySelector("#facility-modal").hidden = true);
document.querySelector("#facility-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  const body = Object.fromEntries([...form.elements].filter(el => el.name).map(el => [el.name, el.value]));
  await api("/api/platform/facilities", { method: "POST", body: JSON.stringify(body) });
  document.querySelector("#facility-modal").hidden = true;
  form.reset();
  await loadFacilities();
});

if (token) {
  document.querySelector("#login-screen").hidden = true;
  document.querySelector("#platform-app").hidden = false;
  loadFacilities();
}
