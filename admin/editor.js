// The "Menu and prices" and "Pickup days" pages. Starts once Nic is signed in.
(function () {
  const $ = (id) => document.getElementById(id);
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const UNITS = { dozen: "per dozen", each: "each", tray: "per tray", box: "per box" };
  const changed = { menu: false, pickup: false };
  let db = null;
  let menu = [];
  let blocked = []; // { date: "2027-02-13", kind: "full" or "closed" }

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
  function touch(page) {
    changed[page] = true;
    say(page + "-message", "");
  }
  function today() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  /* ---------- Moving between pages ---------- */

  const links = document.querySelectorAll("[data-page]");
  function openPage(page) {
    links.forEach((b) => {
      $(b.dataset.page).hidden = b.dataset.page !== page;
      if (b.dataset.page === page) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
    // Unsaved typing is kept when Nic comes back to a page.
    if (db && page === "menu" && !changed.menu) loadMenu();
    if (db && page === "pickup" && !changed.pickup) loadPickup();
  }
  links.forEach((b) => { b.onclick = () => openPage(b.dataset.page); });
  window.addEventListener("beforeunload", (event) => {
    if (changed.menu || changed.pickup) event.preventDefault();
  });
  document.addEventListener("dashboard-open", (event) => {
    db = event.detail;
    changed.menu = changed.pickup = false;
    openPage("orders");
  });

  /* ---------- Menu and prices ---------- */

  async function loadMenu() {
    $("menu-save").disabled = true;
    const { data, error } = await db.from("menu_items").select("*").order("sort");
    if (error) return say("menu-message", "Couldn't load the menu. Check your connection and open this page again.");
    menu = data;
    $("menu-rows").replaceChildren(...menu.map((item) => {
      item.priceBox = el("input", {
        type: "number", inputMode: "decimal", min: "0.01", max: "1000", step: "0.01", required: true,
        value: Number(item.price), oninput: () => touch("menu")
      });
      item.priceBox.setAttribute("aria-label", "Price of " + item.name + " in dollars");
      item.soldBox = el("input", { type: "checkbox", checked: !item.available, onchange: () => touch("menu") });
      return el("div", { className: "menu-row" },
        el("strong", { textContent: item.name }),
        el("div", { className: "price-box" }, "$", item.priceBox, UNITS[item.unit] || item.unit),
        el("label", { className: "sold" }, item.soldBox, "Sold out"));
    }));
    $("menu-save").disabled = false;
  }

  $("menu-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const edits = menu.filter((i) =>
      Number(i.priceBox.value) !== Number(i.price) || i.soldBox.checked === i.available);
    $("menu-save").disabled = true;
    const failed = [];
    for (const item of edits) {
      const next = { price: Number(item.priceBox.value), available: !item.soldBox.checked };
      const { data, error } = await db.from("menu_items").update(next).eq("id", item.id).select("id");
      if (error || !data.length) failed.push(item.name);
      else Object.assign(item, next);
    }
    $("menu-save").disabled = false;
    changed.menu = failed.length > 0;
    if (failed.length) say("menu-message", "Not saved: " + failed.join(", ") + ". Please try again.");
    else say("menu-message", "Saved. Your website is up to date.", true);
  });

  /* ---------- Pickup days ---------- */

  const dayBoxes = DAYS.map((day) => {
    const box = el("input", { type: "checkbox", value: day, onchange: () => touch("pickup") });
    $("pickup-days").append(el("label", { className: "pill" }, box, day));
    return box;
  });
  $("notice").oninput = $("weeks").oninput = () => touch("pickup");

  function drawBlocked() {
    blocked.sort((a, b) => a.date.localeCompare(b.date));
    $("blocked").replaceChildren(...(blocked.length ? blocked.map((b) => {
      const [y, m, d] = b.date.split("-").map(Number);
      const label = new Date(y, m - 1, d).toLocaleDateString("en-US",
        { weekday: "short", month: "short", day: "numeric", year: "numeric" });
      const remove = el("button", {
        type: "button", className: "link", textContent: "Remove",
        onclick: () => { blocked = blocked.filter((x) => x !== b); touch("pickup"); drawBlocked(); }
      });
      remove.setAttribute("aria-label", "Remove " + label);
      return el("div", { className: "blocked-row" },
        el("span", null, el("strong", { textContent: label }), b.kind === "full" ? " · Full" : " · Closed"), remove);
    }) : [el("p", { className: "hint", textContent: "No full or closed dates." })]));
  }

  function addDate(kind) {
    const date = $("block-date").value;
    if (!date || date < today()) return say("pickup-message", "Choose a date from today on.");
    blocked = blocked.filter((b) => b.date !== date).concat({ date, kind });
    $("block-date").value = "";
    touch("pickup");
    drawBlocked();
  }
  $("add-full").onclick = () => addDate("full");
  $("add-closed").onclick = () => addDate("closed");

  async function loadPickup() {
    $("pickup-save").disabled = true;
    const { data, error } = await db.from("pickup_settings").select("*").single();
    if (error) return say("pickup-message", "Couldn't load pickup days. Check your connection and open this page again.");
    dayBoxes.forEach((b) => { b.checked = data.days.includes(b.value); });
    $("notice").value = data.notice_days;
    $("weeks").value = data.weeks_ahead;
    $("block-date").min = today();
    blocked = [
      ...data.full_dates.map((date) => ({ date, kind: "full" })),
      ...data.closed_dates.map((date) => ({ date, kind: "closed" }))
    ].filter((b) => b.date >= today());
    drawBlocked();
    $("pickup-save").disabled = false;
  }

  $("pickup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const days = dayBoxes.filter((b) => b.checked).map((b) => b.value);
    if (!days.length) return say("pickup-message", "Choose at least one day.");
    if ($("block-date").value) return say("pickup-message", "Press Mark full or Mark closed for the date you chose, or clear it.");
    const dates = (kind) => blocked.filter((b) => b.kind === kind).map((b) => b.date);
    $("pickup-save").disabled = true;
    const { data, error } = await db.from("pickup_settings").update({
      days,
      notice_days: Number($("notice").value),
      weeks_ahead: Number($("weeks").value),
      full_dates: dates("full"),
      closed_dates: dates("closed")
    }).eq("id", true).select("id");
    $("pickup-save").disabled = false;
    if (error || !data.length) return say("pickup-message", "Your changes weren't saved. Please try again.");
    changed.pickup = false;
    say("pickup-message", "Saved. Your website is up to date.", true);
  });
})();
