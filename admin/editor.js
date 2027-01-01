// The "Menu & prices" and "My website" pages. Starts once Nic is signed in.
(function () {
  const $ = (id) => document.getElementById(id);
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const UNITS = { dozen: "per dozen", each: "each", tray: "per tray", box: "per box" };
  let pickupChanged = false;
  let textChanged = false;
  let gallery = [];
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
  function touch() {
    pickupChanged = true;
    say("pickup-message", "");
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
    document.dispatchEvent(new CustomEvent("page-open", { detail: page }));
    // Unsaved typing is kept when Nic comes back to a page.
    if (db && page === "menu") {
      say("menu-message", "");
      loadMenu();
    }
    if (db && page === "site") {
      if (!pickupChanged) loadPickup();
      if (!textChanged) loadText();
      say("gallery-message", "");
      loadGallery();
    }
  }
  links.forEach((b) => { b.onclick = () => openPage(b.dataset.page); });
  window.addEventListener("beforeunload", (event) => {
    if (pickupChanged || textChanged) event.preventDefault();
  });
  document.addEventListener("dashboard-open", (event) => {
    db = event.detail;
    pickupChanged = textChanged = false;
    openPage("orders");
  });

  /* ---------- Menu and prices ---------- */

  const PHOTOS = "menu-photos";
  const photoSrc = (photo) => photo.startsWith("uploads/")
    ? db.storage.from(PHOTOS).getPublicUrl(photo.slice(8)).data.publicUrl
    : "../" + photo;
  const problem = (error) => error && error.code === "23505"
    ? "You already have a treat with that name."
    : "That wasn't saved. Check your connection and try again.";

  async function loadMenu() {
    const { data, error } = await db.from("menu_items").select("*").order("sort");
    if (error) return say("menu-message", "Couldn't load the menu. Check your connection and open this page again.");
    menu = data;
    $("add-treat").disabled = false;
    drawMenu();
  }

  // Saves one treat. Returns true when it worked.
  async function saveTreat(item, next, message) {
    const { data, error } = await db.from("menu_items").update(next).eq("id", item.id).select("id");
    if (error || !data.length) {
      say("menu-message", problem(error));
      return false;
    }
    Object.assign(item, next);
    say("menu-message", message, true);
    return true;
  }

  function drawMenu() {
    $("menu-rows").replaceChildren(...(menu.length ? menu.map(treatRow)
      : [el("p", { className: "nothing", textContent: "No treats yet. Add your first one above." })]));
  }

  function treatRow(item) {
    const thumb = el("button", { type: "button", className: "thumb" + (item.photo ? "" : " empty"), onclick: () => choosePhoto(item) },
      item.photo ? el("img", { src: photoSrc(item.photo), alt: "" }) : "Add photo");
    thumb.setAttribute("aria-label", (item.photo ? "Change photo of " : "Add photo of ") + item.name);

    const edit = el("button", { type: "button", className: "link", textContent: "Edit", onclick: () => openTreat(item) });
    edit.setAttribute("aria-label", "Edit " + item.name);

    const price = el("input", {
      type: "number", inputMode: "decimal", min: "0.01", max: "1000", step: "0.01", required: true, value: Number(item.price),
      onchange: async () => {
        if (!price.reportValidity()) return;
        price.disabled = true;
        const saved = await saveTreat(item, { price: Number(price.value) }, "Saved. " + item.name + " is now $" + Number(price.value).toFixed(2) + ".");
        price.disabled = false;
        if (!saved) price.value = Number(item.price);
      }
    });
    price.setAttribute("aria-label", "Price of " + item.name + " in dollars");

    const label = el("span", { textContent: item.available ? "On the menu" : "Sold out" });
    const toggle = el("button", {
      type: "button", className: "switch",
      onclick: async () => {
        toggle.disabled = true;
        const on = !item.available;
        await saveTreat(item, { available: on }, item.name + (on ? " is back on the menu." : " is marked sold out."));
        label.textContent = item.available ? "On the menu" : "Sold out";
        toggle.setAttribute("aria-checked", String(item.available));
        toggle.disabled = false;
      }
    }, el("i"), label);
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", String(item.available));
    toggle.setAttribute("aria-label", item.name + " on the menu");

    return el("div", { className: "treat-row" },
      thumb,
      el("div", { className: "treat-info" },
        el("strong", { textContent: item.name }),
        el("span", { textContent: item.description }),
        edit),
      el("label", { className: "price-box" }, "$", price, el("span", { className: "unit", textContent: UNITS[item.unit] || item.unit })),
      toggle);
  }

  // Shrinks a photo, which also drops its location data, and uploads it.
  async function uploadPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = el("img", { src: url });
      await image.decode();
      const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = el("canvas", { width: Math.round(image.naturalWidth * scale), height: Math.round(image.naturalHeight * scale) });
      const draw = canvas.getContext("2d");
      draw.fillStyle = "#fff";
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
      const name = crypto.randomUUID() + ".jpg";
      const { error } = await db.storage.from(PHOTOS).upload(name, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
      return error ? { problem: "The photo didn't upload. Check your connection and try again." } : { photo: "uploads/" + name };
    } catch (err) {
      return { problem: "That photo can't be opened here. Try a JPG or PNG." };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const deletePhoto = (photo) => photo.startsWith("uploads/") && db.storage.from(PHOTOS).remove([photo.slice(8)]);

  let photoFor = null;
  function choosePhoto(item) {
    photoFor = item;
    $("row-photo").value = "";
    $("row-photo").click();
  }
  $("row-photo").onchange = async () => {
    const item = photoFor;
    const file = $("row-photo").files[0];
    if (!file) return;
    say("menu-message", "Uploading the photo…", true);
    const result = await uploadPhoto(file);
    if (result.problem) return say("menu-message", result.problem);
    const old = item.photo;
    const saved = await saveTreat(item, { photo: result.photo }, "Saved the new photo of " + item.name + ".");
    deletePhoto(saved ? old : result.photo);
    drawMenu();
  };

  /* ---------- Adding and editing a treat ---------- */

  let editing = null;
  let removeArmed = false;
  function armRemove(on) {
    removeArmed = on;
    $("treat-remove").textContent = on ? "Press again to remove for good" : "Remove this treat";
  }
  function openTreat(item) {
    editing = item || null;
    $("treat-form").reset();
    $("treat-title").textContent = item ? "Edit " + item.name : "Add a treat";
    $("treat-remove").hidden = !item;
    armRemove(false);
    if (item) {
      $("treat-name").value = item.name;
      $("treat-description").value = item.description;
      $("treat-price").value = Number(item.price);
      $("treat-unit").value = item.unit;
    }
    say("treat-message", "");
    $("treat-dialog").showModal();
  }
  $("add-treat").onclick = () => openTreat();
  $("treat-cancel").onclick = () => $("treat-dialog").close();

  $("treat-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const next = {
      name: $("treat-name").value.trim(),
      description: $("treat-description").value.trim(),
      price: Number($("treat-price").value),
      unit: $("treat-unit").value
    };
    if (!next.name) return say("treat-message", "Give the treat a name.");
    $("treat-save").disabled = true;
    try {
      const file = $("treat-photo").files[0];
      if (file) {
        const result = await uploadPhoto(file);
        if (result.problem) return say("treat-message", result.problem);
        next.photo = result.photo;
      }
      const table = db.from("menu_items");
      const { data, error } = editing
        ? await table.update(next).eq("id", editing.id).select("id")
        : await table.insert({ ...next, sort: Math.max(0, ...menu.map((i) => i.sort)) + 1 }).select("id");
      if (error || !data.length) {
        if (next.photo) deletePhoto(next.photo);
        return say("treat-message", problem(error));
      }
      if (editing && next.photo) deletePhoto(editing.photo);
      $("treat-dialog").close();
      say("menu-message", "Saved " + next.name + ". Your website is up to date.", true);
      await loadMenu();
    } finally {
      $("treat-save").disabled = false;
    }
  });

  $("treat-remove").onclick = async () => {
    if (!removeArmed) return armRemove(true);
    const item = editing;
    const { data, error } = await db.from("menu_items").delete().eq("id", item.id).select("id");
    if (error || !data.length) return say("treat-message", "That wasn't removed. Check your connection and try again.");
    deletePhoto(item.photo);
    $("treat-dialog").close();
    say("menu-message", "Removed " + item.name + ".", true);
    await loadMenu();
  };

  /* ---------- Banner and headline ---------- */

  $("announcement").oninput = $("site-headline").oninput = () => {
    textChanged = true;
    say("text-message", "");
  };
  async function loadText() {
    const { data, error } = await db.from("site_text").select("*").single();
    if (error) return say("text-message", "Couldn't load this. Check your connection and open this page again.");
    $("announcement").value = data.announcement;
    $("site-headline").value = data.headline;
    $("text-save").disabled = false;
  }
  $("text-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const headline = $("site-headline").value.trim();
    if (!headline) return say("text-message", "Your home page needs a headline.");
    $("text-save").disabled = true;
    const { data, error } = await db.from("site_text").update({
      announcement: $("announcement").value.trim().replace(/\s+/g, " "),
      headline
    }).eq("id", true).select("id");
    $("text-save").disabled = false;
    if (error || !data.length) return say("text-message", "Your changes weren't saved. Please try again.");
    textChanged = false;
    say("text-message", "Published. Your website is up to date.", true);
  });

  /* ---------- Gallery ---------- */

  async function loadGallery() {
    const { data, error } = await db.from("gallery_photos").select("*").order("sort");
    if (error) return say("gallery-message", "Couldn't load your photos. Check your connection and open this page again.");
    gallery = data;
    $("add-photo").disabled = false;
    $("photo-tags").replaceChildren(...[...new Set(gallery.map((p) => p.tag))].map((tag) => el("option", { value: tag })));
    $("gallery-rows").replaceChildren(...(gallery.length ? gallery.map(photoTile)
      : [el("p", { className: "hint", textContent: "No photos yet." })]));
  }

  function photoTile(photo, index) {
    const name = photo.alt || photo.tag + " photo";
    const open = el("button", { type: "button", className: "photo", onclick: () => openPhoto(photo) },
      el("img", { src: photoSrc(photo.photo), alt: "", loading: "lazy" }),
      el("span", { textContent: photo.tag }));
    open.setAttribute("aria-label", "Edit " + name);
    const arrow = (text, label, other) => {
      const button = el("button", { type: "button", textContent: text, disabled: !other, onclick: () => swap(photo, other) });
      button.setAttribute("aria-label", label + " " + name);
      return button;
    };
    return el("div", { className: "photo-tile" }, open,
      el("div", { className: "arrows" },
        arrow("←", "Move earlier:", gallery[index - 1]),
        arrow("→", "Move later:", gallery[index + 1])));
  }

  async function swap(a, b) {
    $("gallery-rows").querySelectorAll(".arrows button").forEach((button) => { button.disabled = true; });
    const move = (photo, sort) => db.from("gallery_photos").update({ sort }).eq("id", photo.id).select("id");
    const results = await Promise.all([move(a, b.sort), move(b, a.sort)]);
    const failed = results.some((r) => r.error || !r.data.length);
    say("gallery-message", failed ? "That move wasn't saved. Please try again." : "Saved the new order.", !failed);
    await loadGallery();
  }

  let editingPhoto = null;
  let photoRemoveArmed = false;
  function armPhotoRemove(on) {
    photoRemoveArmed = on;
    $("photo-remove").textContent = on ? "Press again to remove for good" : "Remove this photo";
  }
  function openPhoto(photo) {
    editingPhoto = photo || null;
    $("photo-form").reset();
    $("photo-title").textContent = photo ? "Edit photo" : "Add photos";
    $("photo-files-field").hidden = Boolean(photo);
    $("photo-files").required = !photo;
    $("photo-remove").hidden = !photo;
    armPhotoRemove(false);
    if (photo) {
      $("photo-tag").value = photo.tag;
      $("photo-alt").value = photo.alt;
    }
    say("photo-message", "");
    $("photo-dialog").showModal();
  }
  $("add-photo").onclick = () => openPhoto();
  $("photo-cancel").onclick = () => $("photo-dialog").close();

  $("photo-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const typed = $("photo-tag").value.trim();
    if (!typed || typed.toLowerCase() === "all") return say("photo-message", "Type a holiday or theme, such as Christmas.");
    // "christmas" joins the existing "Christmas" button instead of making a second one.
    const match = gallery.find((p) => p.tag.toLowerCase() === typed.toLowerCase() && p !== editingPhoto);
    const details = { tag: match ? match.tag : typed, alt: $("photo-alt").value.trim() };
    const files = [...$("photo-files").files];
    $("photo-save").disabled = $("photo-cancel").disabled = true;
    try {
      if (editingPhoto) {
        const { data, error } = await db.from("gallery_photos").update(details).eq("id", editingPhoto.id).select("id");
        if (error || !data.length) return say("photo-message", problem());
        say("gallery-message", "Saved.", true);
      } else {
        let sort = Math.max(0, ...gallery.map((p) => p.sort));
        const failed = [];
        for (const [i, file] of files.entries()) {
          say("photo-message", "Uploading " + (i + 1) + " of " + files.length + "…", true);
          const result = await uploadPhoto(file);
          if (result.problem) { failed.push(file.name); continue; }
          sort += 1;
          const { data, error } = await db.from("gallery_photos").insert({ ...details, photo: result.photo, sort }).select("id");
          if (error || !data.length) { deletePhoto(result.photo); failed.push(file.name); }
        }
        const added = files.length - failed.length;
        if (!added) return say("photo-message", "Nothing was added. Use JPG or PNG photos and check your connection.");
        say("gallery-message", "Added " + added + (added === 1 ? " photo." : " photos.")
          + (failed.length ? " These didn't work: " + failed.join(", ") + "." : ""), !failed.length);
      }
      $("photo-dialog").close();
      await loadGallery();
    } finally {
      $("photo-save").disabled = $("photo-cancel").disabled = false;
    }
  });

  $("photo-remove").onclick = async () => {
    if (!photoRemoveArmed) return armPhotoRemove(true);
    const photo = editingPhoto;
    const { data, error } = await db.from("gallery_photos").delete().eq("id", photo.id).select("id");
    if (error || !data.length) return say("photo-message", "That wasn't removed. Check your connection and try again.");
    deletePhoto(photo.photo);
    $("photo-dialog").close();
    say("gallery-message", "Removed the photo.", true);
    await loadGallery();
  };

  /* ---------- Pickup schedule ---------- */

  const dayBoxes = DAYS.map((day) => {
    const box = el("input", { type: "checkbox", value: day, onchange: () => touch() });
    $("pickup-days").append(el("label", { className: "pill" }, box, day));
    return box;
  });
  $("notice").oninput = $("weeks").oninput = () => touch();

  function drawBlocked() {
    blocked.sort((a, b) => a.date.localeCompare(b.date));
    $("blocked").replaceChildren(...(blocked.length ? blocked.map((b) => {
      const [y, m, d] = b.date.split("-").map(Number);
      const label = new Date(y, m - 1, d).toLocaleDateString("en-US",
        { weekday: "short", month: "short", day: "numeric", year: "numeric" });
      const remove = el("button", {
        type: "button", className: "link", textContent: "Remove",
        onclick: () => { blocked = blocked.filter((x) => x !== b); touch(); drawBlocked(); }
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
    touch();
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
    pickupChanged = false;
    say("pickup-message", "Saved. Your website is up to date.", true);
  });
})();
