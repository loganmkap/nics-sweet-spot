/*
  Loads the prices, sold-out items and pickup days that Nic set in the dashboard,
  and puts them over the starting values in settings.js.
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
    const [items, [rules]] = await Promise.all([
      read("menu_items?select=id,price,available"),
      read("pickup_settings?select=*")
    ]);
    menu.forEach((item) => {
      const saved = items.find((i) => i.id === item.id);
      if (saved) Object.assign(item, { price: Number(saved.price), available: saved.available });
    });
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
    console.warn("Using the menu saved in settings.js.", err);
  }
})();
