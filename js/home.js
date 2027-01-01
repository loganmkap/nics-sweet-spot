(function () {
  const site = window.SITE;
  const $ = (id) => document.getElementById(id);

  const CAMERA = '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/></svg>';

  // Build an element with text set safely.
  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children);
    return node;
  }

  $("year").textContent = new Date().getFullYear();

  // Contact details
  const { email, phone, instagram, facebook } = site.contact;
  $("c-email").href = "mailto:" + email;
  $("c-email").querySelector("strong").textContent = email;
  $("c-phone").href = "tel:+1" + phone.replace(/\D/g, "");
  $("c-phone").querySelector("strong").textContent = phone;
  $("c-instagram").querySelector("strong").textContent = "@" + instagram;
  document.querySelectorAll("[data-instagram]").forEach((a) => {
    a.href = "https://www.instagram.com/" + instagram;
  });
  if (facebook) {
    $("c-facebook").href = facebook;
    $("c-facebook").hidden = false;
  }

  // Everything Nic can change, once the latest version is in
  window.SITE_READY.then(() => {
    $("announce").textContent = site.announcement;
    $("announce").hidden = !site.announcement;
    if (site.headline) $("headline").textContent = site.headline;
    site.menu.forEach(showItem);
    showGallery();
    // All this changes the page height, so go back to the linked section.
    const target = location.hash.length > 1 && $(location.hash.slice(1));
    if (target) target.scrollIntoView({ behavior: "instant" });
  });

  function showItem(item) {
    const card = el(item.available ? "a" : "div", {
      className: "menu-card" + (item.available ? "" : " sold-out")
    });
    if (item.available) card.href = "order.html?add=" + encodeURIComponent(item.id);

    card.append(
      item.photo
        ? el("img", { loading: "lazy", src: item.photo, alt: item.alt })
        : el("div", { className: "no-photo", innerHTML: CAMERA + "Photo coming soon" })
    );

    const price = window.money(item.price) + (item.unit === "each" ? " each" : " / " + item.unit);
    card.append(
      el("div", { className: "body" },
        el("div", { className: "row" },
          el("h3", { textContent: item.name }),
          el("span", { className: "price", textContent: item.available ? price : "Sold out" })
        ),
        el("p", { textContent: item.description })
      )
    );
    $("menu-grid").append(card);
  }

  // Gallery
  function showPhotos(tag) {
    const photos = tag === "All"
      ? site.gallery.slice(0, 8)
      : site.gallery.filter((p) => p.tag === tag);
    $("photos").replaceChildren(
      ...photos.map((p) =>
        el("figure", null,
          el("img", { loading: "lazy", src: p.photo, alt: p.alt }),
          el("figcaption", { textContent: p.tag })
        )
      )
    );
    for (const button of $("filters").children) {
      button.setAttribute("aria-pressed", String(button.textContent === tag));
    }
  }

  function showGallery() {
    ["All", ...new Set(site.gallery.map((p) => p.tag))].forEach((tag) => {
      $("filters").append(
        el("button", {
          type: "button",
          className: "pill",
          textContent: tag,
          onclick: () => showPhotos(tag)
        })
      );
    });
    showPhotos("All");
  }
})();
