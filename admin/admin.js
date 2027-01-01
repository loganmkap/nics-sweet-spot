(function () {
  const $ = (id) => document.getElementById(id);
  const { url, key } = window.SITE.backend;
  const STATUSES = [
    ["new", "New"],
    ["confirmed", "Confirmed"],
    ["baking", "Baking"],
    ["ready", "Ready for pickup"],
    ["picked_up", "Picked up"],
    ["cancelled", "Cancelled"]
  ];
  const isOpen = (o) => o.status !== "picked_up" && o.status !== "cancelled";
  const VIEWS = {
    "Open": isOpen,
    "Needs a reply": (o) => o.status === "new",
    "Picked up": (o) => o.status === "picked_up",
    "Cancelled": (o) => o.status === "cancelled"
  };

  let orders = [];
  let view = "Open";
  let currentUser = null;
  // Invite and reset emails land here with the link type in the address.
  const linkType = new URLSearchParams(location.hash.slice(1)).get("type");
  let choosingPassword = linkType === "invite" || linkType === "recovery";
  const linkFailed = new URLSearchParams(location.hash.slice(1)).has("error");

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children);
    return node;
  }

  function say(id, text, good) {
    $(id).textContent = text || "";
    $(id).hidden = !text;
    $(id).classList.toggle("good", Boolean(good));
  }

  // Show one of: loading, login-form, password-form, no-access, dash
  function show(part) {
    $("gate").hidden = part === "dash";
    $("dash").hidden = part !== "dash";
    ["loading", "login-form", "password-form", "no-access"].forEach((id) => { $(id).hidden = id !== part; });
  }

  if (!url || !key) {
    show("none");
    say("gate-message", "The login isn't connected yet.");
    return;
  }

  const db = window.supabase.createClient(url, key);

  /* ---------- Signing in ---------- */

  async function route(session) {
    const user = session ? session.user : null;
    if (choosingPassword && user) {
      $("password-user").value = user.email || "";
      return show("password-form");
    }
    if (!user) {
      currentUser = null;
      orders = [];
      $("order-list").replaceChildren();
      document.title = "Nic's dashboard";
      document.dispatchEvent(new CustomEvent("dashboard-close"));
      return show("login-form");
    }
    if (currentUser === user.id) return;
    currentUser = user.id;
    const { data, error } = await db.from("staff").select("user_id").eq("user_id", user.id);
    if (currentUser !== user.id) return;
    if (error) {
      currentUser = null;
      show("login-form");
      return say("gate-message", "Couldn't reach the dashboard. Check your connection and try again.");
    }
    if (!data.length) return show("no-access");
    say("gate-message", "");
    show("dash");
    loadOrders();
    document.dispatchEvent(new CustomEvent("dashboard-open", { detail: db }));
  }

  db.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") choosingPassword = true;
    // Supabase asks that no other calls run inside this callback.
    setTimeout(() => route(session), 0);
  });
  if (linkFailed) say("gate-message", "That link has expired or was already used. Ask for a new one below.");

  async function withButton(form, work) {
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    try { await work(); } finally { button.disabled = false; }
  }

  $("login-form").addEventListener("submit", (event) => {
    event.preventDefault();
    say("gate-message", "");
    withButton(event.target, async () => {
      const { error } = await db.auth.signInWithPassword({
        email: $("login-email").value.trim(),
        password: $("login-password").value
      });
      $("login-password").value = "";
      if (error) {
        say("gate-message", error.status === 400
          ? "That email and password don't match. Try again."
          : "Couldn't sign in right now. Wait a minute and try again.");
      }
    });
  });

  $("forgot").onclick = async () => {
    const email = $("login-email").value.trim();
    if (!email) {
      say("gate-message", "Type your email above first.");
      return $("login-email").focus();
    }
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin + location.pathname
    });
    say("gate-message", error
      ? "Couldn't send the email right now. Wait a minute and try again."
      : "If that email has an account, a reset link is on its way.", !error);
  };

  $("password-form").addEventListener("submit", (event) => {
    event.preventDefault();
    withButton(event.target, async () => {
      const { error } = await db.auth.updateUser({ password: $("new-password").value });
      if (error) return say("gate-message", error.message);
      $("new-password").value = "";
      choosingPassword = false;
      const { data } = await db.auth.getSession();
      route(data.session);
    });
  });

  document.querySelectorAll("[data-sign-out]").forEach((b) => {
    b.onclick = () => db.auth.signOut({ scope: "local" });
  });

  /* ---------- Orders ---------- */

  const money = (n) => "$" + Number(n).toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
    maximumFractionDigits: 2
  });
  function dateLabel(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }
  const itemText = (i) => i.qty + " × " + i.name + (i.unit === "dozen" ? " (dozen)" : "");

  async function loadOrders() {
    const user = currentUser;
    const { data, error } = await db.from("orders").select("*").order("created_at", { ascending: false }).limit(500);
    if (user !== currentUser) return;
    if (error) return say("board-message", "Couldn't load orders. Check your connection and press Refresh.");
    say("board-message", "");
    orders = data;
    draw();
  }

  async function setStatus(order, select) {
    select.disabled = true;
    const { data, error } = await db.from("orders").update({ status: select.value }).eq("id", order.id).select("id");
    if (error || !data.length) {
      say("board-message", "Order #" + order.id + " wasn't changed. Please try again.");
    } else {
      const wasOpen = order.status !== "new" && order.status !== "cancelled";
      order.status = select.value;
      say("board-message", "");
      if (!wasOpen && order.status !== "new" && order.status !== "cancelled") await tellDraft(order.id);
    }
    draw();
  }

  // The database makes a draft invoice when an order is confirmed. See invoice-drafts.sql.
  async function tellDraft(id) {
    const { data } = await db.from("invoices").select("order_id, status").eq("order_id", id);
    if ((data || []).some((v) => v.order_id === id && v.status === "draft")) {
      say("board-message", "A draft invoice for order #" + id + " is ready on the Invoices page. Check it, then send it.", true);
    }
  }

  function card(order) {
    const select = el("select", { className: "status" },
      ...STATUSES.map(([value, label]) => el("option", { value, textContent: label })));
    select.value = order.status;
    select.dataset.status = order.status;
    select.setAttribute("aria-label", "Status of order " + order.id);
    select.onchange = () => setStatus(order, select);

    const more = el("dl", { className: "order-more" });
    const row = (label, ...value) => more.append(el("dt", { textContent: label }), el("dd", null, ...value));
    row("Email", el("a", {
      href: "mailto:" + encodeURIComponent(order.customer_email) + "?subject=" +
        encodeURIComponent("Your Nic's Sweet Spot order #" + order.id),
      textContent: order.customer_email
    }));
    if (order.customer_phone) {
      row("Phone", el("a", {
        href: "tel:" + order.customer_phone.replace(/[^\d+]/g, ""),
        textContent: order.customer_phone
      }));
    }
    row("Items", order.items.map((i) => itemText(i) + ": " + money(i.qty * i.price)).join("\n"));
    row("Theme", order.theme || "None");
    row("Details", order.details || "None");
    row("Notes", order.notes || "None");
    row("Placed", new Date(order.created_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }));

    if (order.status !== "cancelled") {
      row("Payment", el("button", {
        type: "button", className: "link", textContent: "Invoice this order",
        onclick: () => document.dispatchEvent(new CustomEvent("invoice-order", { detail: order.id }))
      }));
    }

    const details = el("details", { open: Boolean(order.expanded) },
      el("summary", { textContent: "Details and contact" }), more);
    details.addEventListener("toggle", () => { order.expanded = details.open; });

    return el("article", { className: "order-card" },
      el("div", { className: "order-top" },
        el("div", { className: "who" },
          el("strong", { textContent: order.customer_name }),
          el("span", { textContent: "#" + order.id })),
        el("div", { className: "what", textContent: order.items.map(itemText).join(", ") }),
        el("div", { className: "when" },
          el("strong", { textContent: dateLabel(order.pickup_date) }),
          el("span", { textContent: order.pickup_time.split(" (")[0] })),
        el("div", { className: "sum", textContent: money(order.estimated_total) }),
        select),
      details);
  }

  function draw() {
    const open = orders.filter(isOpen);
    const fresh = orders.filter(VIEWS["Needs a reply"]).length;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const days = (o) => {
      const [y, m, d] = o.pickup_date.split("-").map(Number);
      return Math.round((new Date(y, m - 1, d) - start) / 86400000);
    };
    $("stat-new").textContent = fresh;
    $("stat-week").textContent = open.filter((o) => days(o) >= 0 && days(o) < 7).length;
    $("stat-total").textContent = money(open.reduce((sum, o) => sum + Number(o.estimated_total), 0));
    $("nav-count").textContent = fresh;
    $("nav-count").hidden = fresh === 0;
    document.title = (fresh ? "(" + fresh + ") " : "") + "Nic's dashboard";

    $("views").replaceChildren(...Object.keys(VIEWS).map((name) => {
      const b = el("button", {
        type: "button",
        className: "pill",
        textContent: name,
        onclick: () => { view = name; draw(); }
      });
      b.setAttribute("aria-pressed", String(name === view));
      return b;
    }));

    const shown = orders.filter(VIEWS[view]);
    // Open orders: soonest pickup first. Finished ones: newest first.
    if (view === "Open") shown.sort((a, b) => a.pickup_date.localeCompare(b.pickup_date));
    $("order-list").replaceChildren(...(shown.length
      ? shown.map(card)
      : [el("p", { className: "nothing", textContent: orders.length ? "Nothing here right now." : "No orders yet. New ones will show up here." })]));
  }

  $("refresh").onclick = loadOrders;
  // Look for new orders each minute, unless Nic is partway through using a menu.
  setInterval(() => {
    if (!$("dash").hidden && !document.hidden && !$("order-list").contains(document.activeElement)) loadOrders();
  }, 60000);
})();
