window.SITE_READY.then(function () {
  const site = window.SITE;
  const money = window.money;
  const $ = (id) => document.getElementById(id);
  const DATES_SHOWN = 12;
  const items = site.menu.filter((m) => m.available);

  const state = { qty: {}, theme: site.themes[0], date: null, allDates: false };

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children);
    return node;
  }

  // A menu link such as order.html?add=sugar starts with that treat added.
  const preset = items.find((i) => i.id === new URLSearchParams(location.search).get("add"));
  if (preset) state.qty[preset.id] = preset.step;

  /* ---------- Order details ---------- */

  const chosen = () =>
    items
      .filter((i) => state.qty[i.id] > 0)
      .map((i) => ({
        label: state.qty[i.id] + " × " + i.name + (i.unit === "dozen" ? " (dozen)" : ""),
        amount: state.qty[i.id] * i.price
      }));
  const total = () => chosen().reduce((sum, line) => sum + line.amount, 0);
  const lineRows = () =>
    chosen().map((l) =>
      el("div", { className: "line" },
        el("span", { textContent: l.label }),
        el("strong", { textContent: money(l.amount) })
      )
    );

  /* ---------- Pickup dates ---------- */

  function isoDate(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function pickupDates() {
    const { days, noticeDays, weeksAhead, fullDates, closedDates } = site.pickup;
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const now = new Date();
    const list = [];
    for (let i = noticeDays; i <= weeksAhead * 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const id = isoDate(d);
      const dow = names[d.getDay()];
      if (!days.includes(dow) || closedDates.includes(id)) continue;
      const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      list.push({ id, dow, day, label: dow + ", " + day, full: fullDates.includes(id) });
    }
    return list;
  }
  const dates = pickupDates();

  /* ---------- Drawing the page ---------- */

  items.forEach((item) => {
    const count = el("output", { textContent: "0" });
    const change = (amount) => {
      state.qty[item.id] = Math.max(0, (state.qty[item.id] || 0) + amount);
      update();
    };
    const minus = el("button", { type: "button", textContent: "−", onclick: () => change(-item.step) });
    const plus = el("button", { type: "button", textContent: "+", onclick: () => change(item.step) });
    const many = item.step > 1 ? item.step : "one";
    minus.setAttribute("aria-label", "Remove " + many + " " + item.name);
    plus.setAttribute("aria-label", "Add " + many + " " + item.name);
    item.draw = () => {
      const n = state.qty[item.id] || 0;
      count.textContent = n;
      minus.disabled = n === 0;
    };
    $("treats").append(
      el("div", { className: "treat" },
        item.photo ? el("img", { src: item.photo, alt: "" }) : el("div", { className: "blank" }),
        el("div", { className: "info" },
          el("strong", { textContent: item.name }),
          el("span", { textContent: money(item.price) + (item.unit === "each" ? " each" : " per " + item.unit) })
        ),
        el("div", { className: "stepper" }, minus, count, plus)
      )
    );
  });

  if (!items.length) {
    $("treats").append(el("p", { className: "hint", textContent: "Everything is sold out right now. Please check back soon." }));
  }

  site.themes.forEach((theme) => {
    $("themes").append(
      el("button", {
        type: "button",
        className: "pill",
        textContent: theme,
        onclick: () => { state.theme = theme; update(); }
      })
    );
  });

  site.pickup.times.forEach((t) => $("time").append(el("option", { textContent: t })));

  dates.forEach((d) => {
    d.button = el("button", {
      type: "button",
      className: "date",
      disabled: d.full,
      onclick: () => { state.date = d; update(); }
    },
      el("span", { textContent: d.dow.toUpperCase() }),
      el("b", { textContent: d.day }),
      el("span", { textContent: d.full ? "Full" : "Open" })
    );
    $("dates").append(d.button);
  });
  if (!dates.some((d) => !d.full)) {
    $("dates").before(el("p", { className: "hint", textContent: "No pickup days are open right now. Please check back soon." }));
  }
  $("more-dates").onclick = () => {
    state.allDates = true;
    update();
    dates[DATES_SHOWN].button.focus();
  };

  function showError(message, field) {
    $("error").textContent = message || "";
    $("error").hidden = !message;
    ["name", "email"].forEach((id) => $(id).setAttribute("aria-invalid", String(id === field)));
    if (field) $(field).focus();
  }

  function update() {
    items.forEach((i) => i.draw());
    for (const b of $("themes").children) {
      b.setAttribute("aria-pressed", String(b.textContent === state.theme));
    }
    dates.forEach((d, i) => {
      d.button.setAttribute("aria-pressed", String(d === state.date));
      d.button.hidden = !state.allDates && i >= DATES_SHOWN;
    });
    $("more-dates").hidden = state.allDates || dates.length <= DATES_SHOWN;
    $("lines").replaceChildren(...lineRows());
    $("empty").hidden = chosen().length > 0;
    $("total").textContent = money(total());
    $("sum-theme").textContent = state.theme;
    $("sum-pickup").textContent = state.date ? state.date.label : "Not chosen yet";
    showError("");
  }

  /* ---------- Sending ---------- */

  const value = (id) => $(id).value.trim();

  function orderText() {
    return [
      "NEW ORDER",
      "",
      ...chosen().map((l) => l.label + ": " + money(l.amount)),
      "Estimated total: " + money(total()),
      "",
      "Theme: " + state.theme,
      "Details: " + (value("details") || "None"),
      "Pickup: " + state.date.label + ", " + state.date.id.slice(0, 4) + ", " + $("time").value,
      "",
      "Name: " + value("name"),
      "Email: " + value("email"),
      "Phone: " + (value("phone") || "Not given"),
      "Notes: " + (value("notes") || "None")
    ].join("\n");
  }
  const subject = () => "New order: " + value("name") + ", pickup " + state.date.label;

  async function sendToForm() {
    const response = await fetch(site.orderFormUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        _subject: subject(),
        _replyto: value("email"),
        name: value("name"),
        email: value("email"),
        message: orderText()
      })
    });
    const reply = await response.json().catch(() => ({}));
    // Some form services answer 200 with success:false when they reject a message.
    if (!response.ok || String(reply.success) === "false") throw new Error("Order was not accepted");
  }

  // Saves the order in Nic's dashboard and returns its number.
  async function saveOrder() {
    const response = await fetch(site.backend.url + "/rest/v1/rpc/place_order", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: site.backend.key },
      body: JSON.stringify({
        p_order: {
          name: value("name"),
          email: value("email"),
          phone: value("phone"),
          theme: state.theme,
          details: value("details"),
          notes: value("notes"),
          pickup_date: state.date.id,
          pickup_time: $("time").value,
          items: items
            .filter((i) => state.qty[i.id] > 0)
            .map((i) => ({ id: i.id, price: i.price, qty: state.qty[i.id] }))
        }
      })
    });
    if (!response.ok) {
      const reply = await response.json().catch(() => ({}));
      throw new Error(reply.message || "Order was not saved");
    }
    return response.json();
  }

  function showDone(byEmail, number) {
    const first = value("name").split(/\s+/)[0];
    const strong = (text) => el("strong", { textContent: text });
    $("done-title").textContent = byEmail ? "One last step, " + first + "!" : "Thank you, " + first + "!";
    $("done-text").replaceChildren(
      ...(byEmail
        ? ["Your order is written up in an email to Nic. ", strong("Press Send in your email app"),
           " to place it. If no email opened, copy your order and send it to ", strong(site.contact.email), "."]
        : [number ? "Order #" + number + " is in. Nic will confirm your total and pickup details at " : "Your order is in. Nic will confirm your total and pickup details at ", strong(value("email")), "."])
    );
    $("done-lines").replaceChildren(...lineRows());
    $("done-meta").textContent = state.theme + " theme · Pickup " + state.date.label;
    $("done-total").textContent = money(total());
    $("email-actions").hidden = !byEmail;
    $("order-view").hidden = true;
    $("done-view").hidden = false;
    window.scrollTo(0, 0);
    $("done-title").focus();
  }

  $("send-note").textContent = site.backend.url || site.orderFormUrl
    ? "Your order goes straight to Nic. No payment is taken online."
    : "No payment is taken online. This opens an email to Nic with your order filled in. Press Send there to place it.";

  $("order-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (value("website")) return; // hidden field that only spam bots fill in
    if (total() === 0) return showError("Add at least one treat to your order.");
    if (!state.date) return showError("Pick a pickup day.");
    if (!value("name")) return showError("Add your name so Nic knows who the order is for.", "name");
    if (!/^\S+@\S+\.\S+$/.test(value("email"))) return showError("Add a valid email so Nic can confirm your order.", "email");
    showError("");

    if (!site.backend.url && !site.orderFormUrl) {
      const link = "mailto:" + site.contact.email +
        "?subject=" + encodeURIComponent(subject()) +
        "&body=" + encodeURIComponent(orderText().replace(/\n/g, "\r\n"));
      $("open-email").href = link;
      showDone(true);
      location.href = link;
      return;
    }

    $("submit").disabled = true;
    $("submit").textContent = "Sending…";
    try {
      const number = site.backend.url ? await saveOrder() : await sendToForm();
      showDone(false, number);
    } catch (err) {
      showError({
        MENU_CHANGED: "The menu or prices just changed. Reload this page to see them, then send your order again.",
        DATE_UNAVAILABLE: "That pickup day is no longer open. Reload this page to see the open days."
      }[err.message] || "Your order didn't go through. Please try again, or call or text Nic at " + site.contact.phone + ".");
    } finally {
      $("submit").disabled = false;
      $("submit").textContent = "Send my order";
    }
  });

  $("copy-order").onclick = async () => {
    try {
      await navigator.clipboard.writeText(orderText());
      $("copy-order").textContent = "Copied";
    } catch (err) {
      window.prompt("Copy your order:", orderText());
    }
    setTimeout(() => { $("copy-order").textContent = "Copy my order"; }, 2500);
  };

  $("again").onclick = () => {
    state.qty = {};
    state.date = null;
    $("details").value = "";
    $("notes").value = "";
    update();
    $("done-view").hidden = true;
    $("order-view").hidden = false;
    window.scrollTo(0, 0);
  };

  ["name", "email"].forEach((id) => $(id).addEventListener("input", () => showError("")));
  update();
});
