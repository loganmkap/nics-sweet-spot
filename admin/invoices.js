// The "Invoices" page. Starts once Nic is signed in. Nothing here takes a payment.
(function () {
  const $ = (id) => document.getElementById(id);
  let db = null;
  let invoices = [];
  let orders = [];
  let view = "All";
  let editing = null;   // the invoice in the edit window, or null for a new one
  let sending = null;   // { invoice, kind } in the preview window
  let paying = null;    // the invoice in the "Mark paid" window
  let waysChanged = false;
  let removeArmed = false;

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
  const money = (n) => (n < 0 ? "-$" : "$") + Math.abs(Number(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const today = () => iso(new Date());
  const dayLabel = (text) => {
    const [y, m, d] = text.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  const isUnpaid = (v) => v.status === "draft" || v.status === "sent";
  const isOverdue = (v) => v.status === "sent" && v.due_date < today();
  const VIEWS = {
    "All": (v) => v.status !== "cancelled",
    "Unpaid": isUnpaid,
    "Paid": (v) => v.status === "paid",
    "Cancelled": (v) => v.status === "cancelled"
  };

  // Runs one of the invoice functions in supabase/invoices.sql.
  async function run(name, details) {
    const { data, error } = await db.rpc(name, details);
    if (!error) return { data };
    return {
      // P0001 messages are written for Nic in invoices.sql.
      problem: error.code === "P0001" ? error.message : "That didn't work. Check your connection and try again."
    };
  }

  /* ---------- The list ---------- */

  async function load() {
    const [list, placed] = await Promise.all([
      db.from("invoices").select("*").order("id", { ascending: false }).limit(1000),
      db.from("orders").select("*").order("created_at", { ascending: false }).limit(500)
    ]);
    if (list.error || placed.error) {
      say("invoice-message", "Couldn't load invoices. Check your connection and open this page again.");
      return false;
    }
    invoices = list.data;
    orders = placed.data;
    $("new-invoice").disabled = false;
    draw();
    return true;
  }

  async function openInvoices() {
    say("invoice-message", "");
    if (!waysChanged) loadWays();
    await run("check_invoice_emails");
    return load();
  }

  function draw() {
    const sum = (list) => money(list.reduce((total, v) => total + Number(v.total), 0));
    const waiting = invoices.filter((v) => v.status === "sent");
    const month = today().slice(0, 7);
    $("inv-waiting").textContent = sum(waiting);
    $("inv-waiting-count").textContent = waiting.length + (waiting.length === 1 ? " invoice" : " invoices");
    $("inv-overdue").textContent = sum(waiting.filter(isOverdue));
    $("inv-month").textContent = "Collected in " + new Date().toLocaleDateString("en-US", { month: "long" });
    $("inv-collected").textContent = sum(invoices.filter((v) => v.status === "paid" && v.paid_on.startsWith(month)));
    $("inv-drafts").textContent = invoices.filter((v) => v.status === "draft").length;

    $("invoice-views").replaceChildren(...Object.keys(VIEWS).map((name) => {
      const b = el("button", { type: "button", className: "pill", textContent: name, onclick: () => { view = name; draw(); } });
      b.setAttribute("aria-pressed", String(name === view));
      return b;
    }));
    const shown = invoices.filter(VIEWS[view]);
    $("invoice-table").hidden = !shown.length;
    $("invoice-none").hidden = Boolean(shown.length);
    $("invoice-none").textContent = invoices.length ? "Nothing here right now."
      : "No invoices yet. Press New invoice to make your first one.";
    $("invoice-rows").replaceChildren(...shown.map(row));
  }

  function row(v) {
    const act = (text, label, onclick, main) => {
      const b = el("button", { type: "button", className: main ? "btn small" : "btn ghost small", textContent: text, onclick });
      b.setAttribute("aria-label", label + " " + v.id);
      return b;
    };
    const quiet = (text, label, onclick) => {
      const b = act(text, label, onclick);
      b.className = "link";
      return b;
    };
    const order = orders.find((o) => o.id === v.order_id);
    const failed = v.email_status === "failed";
    const notes = [];
    if (failed) notes.push("The " + v.email_kind + " email didn't go out.");
    if (v.email_status === "sending" && Date.now() - new Date(v.emailed_at) > 120000) {
      notes.push("Couldn't confirm the " + v.email_kind + " email went out.");
    }
    if (v.changed && v.status === "sent") notes.push("Changed since you sent it.");
    if (order && order.status === "cancelled" && v.status !== "cancelled") notes.push("The order was cancelled.");
    if (v.reminded_at && v.status === "sent") notes.push("Reminded " + dayLabel(iso(new Date(v.reminded_at))) + ".");

    const actions = el("div", { className: "row-actions" });
    const send = (kind) => () => openSend(v, kind);
    if (isUnpaid(v)) {
      const resend = v.status === "sent" && (v.changed || (failed && v.email_kind === "invoice"));
      if (v.status === "draft") actions.append(act("Send invoice", "Send invoice", send("invoice"), true));
      if (resend) actions.append(act("Send again", "Send again invoice", send("invoice"), true));
      actions.append(act("Mark paid", "Mark paid invoice", () => openPaid(v)));
      if (v.status === "sent" && !resend) actions.append(act("Remind", "Send a reminder for invoice", send("reminder")));
      actions.append(quiet("Edit", "Edit invoice", () => openEdit(v)));
    } else {
      if (v.status === "paid" && (v.email_kind !== "receipt" || failed)) {
        actions.append(act("Email receipt", "Email receipt for invoice", send("receipt")));
      }
      actions.append(quiet(v.status === "paid" ? "Not paid? Undo" : "Reopen", "Reopen invoice", (event) => reopen(v, event.target)));
    }

    const [state, label] = v.status === "paid" ? ["paid", "Paid " + dayLabel(v.paid_on) + (v.paid_with === "Other" ? "" : ", " + v.paid_with)]
      : v.status === "cancelled" ? ["cancelled", "Cancelled"]
      : v.status === "draft" ? ["draft", "Draft"]
      : isOverdue(v) ? ["overdue", "Overdue"] : ["sent", "Sent"];
    const status = el("span", { className: "chip", textContent: label });
    status.dataset.state = state;

    const cell = (name, ...children) => {
      const td = el("td", null, ...children);
      td.dataset.label = name;
      return td;
    };
    return el("tr", null,
      cell("Invoice", "#" + v.id),
      cell("Customer", el("strong", { textContent: v.customer_name })),
      cell("Sent", v.sent_at ? dayLabel(iso(new Date(v.sent_at))) : "—"),
      cell("Due", dayLabel(v.due_date)),
      cell("Amount", money(v.total)),
      cell("Status", status, ...notes.map((textContent) => el("small", { textContent }))),
      cell("Action", actions));
  }

  async function reopen(v, button) {
    button.disabled = true;
    const { problem } = await run("reopen_invoice", { p_id: v.id });
    await load();
    say("invoice-message", problem || "Invoice #" + v.id + " is open again.", !problem);
  }

  /* ---------- Creating and editing ---------- */

  const dozen = (i) => i.name + (i.unit === "dozen" ? " (dozen)" : "");

  function addLine(item) {
    const field = (props, label) => {
      const input = el("input", { ...props, required: true, oninput: showTotal });
      input.setAttribute("aria-label", label);
      return input;
    };
    const line = el("div", { className: "line" },
      field({ type: "text", maxLength: 120, placeholder: "Item", value: item ? item.name : "", className: "line-name" }, "Item"),
      field({ type: "number", inputMode: "numeric", min: "1", max: "500", step: "1", value: item ? item.qty : 1, className: "line-qty" }, "How many"),
      field({ type: "number", min: "-10000", max: "10000", step: "0.01", placeholder: "0.00", value: item ? Number(item.price) : "", className: "line-price" }, "Price of one in dollars"));
    const remove = el("button", {
      type: "button", className: "line-remove", textContent: "×",
      onclick: () => {
        line.remove();
        if (!$("invoice-lines").children.length) addLine();
        showTotal();
      }
    });
    remove.setAttribute("aria-label", "Remove this item");
    line.append(remove);
    $("invoice-lines").append(line);
    return line;
  }
  const readLines = () => [...$("invoice-lines").children].map((line) => ({
    name: line.querySelector(".line-name").value.trim(),
    qty: Number(line.querySelector(".line-qty").value),
    price: Number(line.querySelector(".line-price").value)
  }));
  function showTotal() {
    $("invoice-total").textContent = money(readLines().reduce((sum, i) => sum + i.qty * i.price, 0));
  }
  $("add-line").onclick = () => addLine().querySelector("input").focus();

  function fill(source) {
    $("invoice-name").value = source ? source.customer_name : "";
    $("invoice-email").value = source ? source.customer_email : "";
    $("invoice-note").value = (source && source.note) || "";
    $("invoice-lines").replaceChildren();
    (source ? source.items : [null]).forEach(addLine);
    showTotal();
  }
  function fillFromOrder(id) {
    const order = orders.find((o) => String(o.id) === String(id));
    fill(order && {
      customer_name: order.customer_name,
      customer_email: order.customer_email,
      items: order.items.map((i) => ({ name: dozen(i), qty: i.qty, price: i.price }))
    });
    const week = new Date();
    week.setDate(week.getDate() + 7);
    $("invoice-due").value = !order ? iso(week) : order.pickup_date > today() ? order.pickup_date : today();
  }

  function armRemove(on) {
    removeArmed = on;
    const sent = editing && editing.sent_at;
    $("invoice-remove").textContent = on
      ? (sent ? "Press again to cancel it" : "Press again to delete it")
      : (sent ? "Cancel this invoice" : "Delete this draft");
  }

  function openEdit(invoice, orderId) {
    editing = invoice || null;
    say("edit-message", "");
    $("edit-title").textContent = invoice ? "Edit invoice #" + invoice.id : "New invoice";
    $("invoice-order-field").hidden = Boolean(invoice);
    $("invoice-remove").hidden = !invoice;
    armRemove(false);
    if (invoice) {
      fill(invoice);
      $("invoice-due").value = invoice.due_date;
    } else {
      const free = orders.filter((o) => o.status !== "cancelled" && !invoices.some((v) => v.order_id === o.id));
      $("invoice-order").replaceChildren(
        el("option", { value: "", textContent: "No order, start blank" }),
        ...free.map((o) => el("option", {
          value: o.id,
          textContent: "#" + o.id + " " + o.customer_name + ", pickup " + dayLabel(o.pickup_date)
        })));
      $("invoice-order").value = orderId || "";
      fillFromOrder(orderId);
    }
    $("invoice-dialog").showModal();
  }
  $("new-invoice").onclick = () => openEdit();
  $("invoice-order").onchange = (event) => fillFromOrder(event.target.value);
  $("invoice-cancel").onclick = () => $("invoice-dialog").close();

  $("invoice-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const thenSend = event.submitter === $("invoice-save-send");
    const buttons = [$("invoice-save"), $("invoice-save-send"), $("invoice-cancel"), $("invoice-remove")];
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const { data: id, problem } = await run("save_invoice", {
        p_invoice: {
          id: editing ? editing.id : null,
          order_id: editing ? null : Number($("invoice-order").value) || null,
          customer_name: $("invoice-name").value,
          customer_email: $("invoice-email").value,
          due_date: $("invoice-due").value,
          note: $("invoice-note").value,
          items: readLines()
        }
      });
      if (problem) return say("edit-message", problem);
      $("invoice-dialog").close();
      say("invoice-message", "Saved invoice #" + id + ".", true);
      const loaded = await load();
      if (thenSend && loaded) await openSend(invoices.find((v) => v.id === id), "invoice");
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  });

  $("invoice-remove").onclick = async () => {
    if (!removeArmed) return armRemove(true);
    const { id, sent_at: sent } = editing;
    const { problem } = await run("cancel_invoice", { p_id: id });
    if (problem) return say("edit-message", problem);
    $("invoice-dialog").close();
    await load();
    say("invoice-message", sent ? "Invoice #" + id + " is cancelled. The customer isn't told automatically."
      : "Deleted draft #" + id + ".", true);
  };

  /* ---------- Emailing ---------- */

  const KINDS = { invoice: "Send invoice", reminder: "Send reminder", receipt: "Send receipt" };

  async function openSend(invoice, kind) {
    if (waysChanged && kind !== "receipt") {
      return say("invoice-message", "Save your changes under How customers can pay first.");
    }
    const { data, problem } = await run("preview_invoice", { p_id: invoice.id, p_kind: kind });
    if (problem) return say("invoice-message", problem);
    sending = { invoice, kind };
    say("send-message", "");
    $("send-title").textContent = KINDS[kind] + (kind === "receipt" ? " for #" : " #") + invoice.id;
    $("send-to").textContent = data.to[0];
    $("send-subject").textContent = data.subject;
    $("send-now").textContent = KINDS[kind];
    $("send-dialog").showModal();
    // Filled in once the window is open: a hidden frame can stay blank.
    $("send-text").srcdoc = data.html;
  }
  $("send-cancel").onclick = () => $("send-dialog").close();

  $("send-now").onclick = async () => {
    const { invoice, kind } = sending;
    $("send-now").disabled = $("send-cancel").disabled = true;
    const { problem } = await run("send_invoice", { p_id: invoice.id, p_kind: kind });
    $("send-now").disabled = $("send-cancel").disabled = false;
    if (problem) return say("send-message", problem);
    $("send-dialog").close();
    await confirmEmail(invoice.id, kind, "");
  };

  // Waits for the email service to accept the email, then says how it went.
  async function confirmEmail(id, kind, before) {
    say("invoice-message", before + "Sending the " + kind + "…", true);
    let now;
    for (let i = 0; i < 8; i++) {
      await new Promise((done) => setTimeout(done, 1500));
      if (!db) return;
      await run("check_invoice_emails");
      await load();
      now = invoices.find((v) => v.id === id);
      if (!now || now.email_status !== "sending") break;
    }
    if (!now) return say("invoice-message", "Open this page again to see whether the " + kind + " went out.");
    if (now.email_status === "sent") {
      return say("invoice-message", before + "The " + kind + " for #" + id + " was sent to " + now.customer_email + ".", true);
    }
    say("invoice-message", now.email_status === "failed"
      ? before + "The " + kind + " for #" + id + " didn't go out. Check the customer's email address, then send it again."
      : before + "The " + kind + " is taking a while. Open this page again in a few minutes to check it.");
  }

  /* ---------- Getting paid ---------- */

  function openPaid(invoice) {
    paying = invoice;
    $("paid-form").reset();
    $("paid-title").textContent = "Mark #" + invoice.id + " paid";
    $("paid-amount").textContent = money(invoice.total) + " from " + invoice.customer_name;
    $("paid-on").value = $("paid-on").max = today();
    $("paid-receipt-to").textContent = "Email a receipt to " + invoice.customer_email;
    say("paid-message", "");
    $("paid-dialog").showModal();
  }
  $("paid-cancel").onclick = () => $("paid-dialog").close();

  $("paid-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const { id } = paying;
    const receipt = $("paid-receipt").checked;
    $("paid-save").disabled = true;
    const { problem } = await run("pay_invoice", {
      p_id: id,
      p_with: new FormData(event.target).get("paid-with"),
      p_on: $("paid-on").value
    });
    $("paid-save").disabled = false;
    if (problem) return say("paid-message", problem);
    $("paid-dialog").close();
    const done = "Invoice #" + id + " is marked paid. ";
    say("invoice-message", done, true);
    const sent = receipt && await run("send_invoice", { p_id: id, p_kind: "receipt" });
    await load();
    if (!sent) return;
    if (sent.problem) return say("invoice-message", done + "The receipt didn't go out: " + sent.problem);
    await confirmEmail(id, "receipt", done);
  });

  /* ---------- How customers can pay ---------- */

  async function loadWays() {
    const { data, error } = await db.from("invoice_settings").select("*").single();
    if (error) return say("ways-message", "Couldn't load this. Check your connection and open this page again.");
    $("way-venmo").value = data.venmo;
    $("way-zelle").value = data.zelle;
    $("way-cash").checked = data.cash;
    $("ways-save").disabled = false;
  }
  $("ways-form").oninput = () => {
    waysChanged = true;
    say("ways-message", "");
  };
  $("ways-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("ways-save").disabled = true;
    const { data, error } = await db.from("invoice_settings").update({
      venmo: $("way-venmo").value.trim(),
      zelle: $("way-zelle").value.trim(),
      cash: $("way-cash").checked
    }).eq("id", true).select("id");
    $("ways-save").disabled = false;
    if (error || !data.length) return say("ways-message", "That wasn't saved. Please try again.");
    waysChanged = false;
    say("ways-message", "Saved. New invoices and reminders will show this.", true);
  });
  window.addEventListener("beforeunload", (event) => {
    if (waysChanged) event.preventDefault();
  });

  /* ---------- Starting, stopping and links from Orders ---------- */

  document.addEventListener("dashboard-open", (event) => {
    db = event.detail;
    waysChanged = false;
  });
  document.addEventListener("dashboard-close", () => {
    db = null;
    invoices = [];
    orders = [];
    $("invoice-rows").replaceChildren();
    $("send-text").srcdoc = "";
    ["invoice-dialog", "send-dialog", "paid-dialog"].forEach((id) => $(id).close());
  });
  let opening = null;
  document.addEventListener("page-open", (event) => {
    if (db && event.detail === "invoices") opening = openInvoices();
  });
  // "Invoice this order" on the Orders page.
  document.addEventListener("invoice-order", async (event) => {
    document.querySelector('[data-page="invoices"]').click();
    if (!await opening) return;
    const existing = invoices.find((v) => v.order_id === event.detail);
    if (!existing) return openEdit(null, event.detail);
    if (isUnpaid(existing)) return openEdit(existing);
    view = existing.status === "cancelled" ? "Cancelled" : "Paid";
    draw();
    say("invoice-message", "Order #" + existing.id + " already has an invoice. It's " + existing.status + ".", true);
  });
})();
