/*
  Loads what Nic set in the dashboard (menu, pickup days, banner, headline and
  gallery), in place of the backup values in settings.js.
  If they can't be loaded within a few seconds, the page uses settings.js.
*/
window.money = (n) => "$" + (Number.isInteger(Number(n)) ? Number(n) : Number(n).toFixed(2));

window.SITE_READY = (async function () {
  const { backend, menu, pickup } = window.SITE;
  if (!backend.url) return;
  const read = async (path) => {
    const response = await fetch(backend.url + "/rest/v1/" + path, {
      headers: { apikey: backend.key },
      cache: "no-store",
      signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) throw new Error("Could not load " + path);
    return response.json();
  };
  try {
    const photoUrl = (photo) =>
      photo.replace("uploads/", backend.url + "/storage/v1/object/public/menu-photos/");
    const [items, [rules], [text], gallery] = await Promise.all([
      read("menu_items?select=*&order=sort"),
      read("pickup_settings?select=*"),
      read("site_text?select=*"),
      read("gallery_photos?select=photo,tag,alt&order=sort")
    ]);
    window.SITE.menu = items.map((item) => {
      const backup = menu.find((m) => m.id === item.id);
      return {
        ...item,
        price: Number(item.price),
        photo: photoUrl(item.photo),
        alt: backup && backup.photo === item.photo ? backup.alt : item.name
      };
    });
    window.SITE.gallery = gallery.map((p) => ({ ...p, photo: photoUrl(p.photo), alt: p.alt || p.tag + " cookies" }));
    if (text) Object.assign(window.SITE, { announcement: text.announcement, headline: text.headline });
    if (rules) {
      Object.assign(pickup, {
        days: rules.days,
        noticeDays: rules.notice_days,
        weeksAhead: rules.weeks_ahead,
        fullDates: rules.full_dates,
        closedDates: rules.closed_dates
      });
    }
  } catch (err) {
    console.warn("Using the details saved in settings.js.", err);
  }
})();
