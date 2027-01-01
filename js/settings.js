/*
  NIC'S SWEET SPOT: SITE SETTINGS
  Edit this file for the banner, photos, descriptions and contact details.
  Prices, sold-out items and pickup days are changed in the dashboard (/admin/).
  Keep the quotes and commas as they are. Save, and the site updates.
*/
window.SITE = {
  // Banner across the top of the home page. Use "" to hide it.
  announcement: "Now booking Valentine's Day cookie orders — reserve your pickup date early!",

  contact: {
    email: "nicssweetspot@gmail.com",
    phone: "630-432-5195",
    instagram: "nics.sweet.spot",
    // Full address of the Facebook page. The Facebook card stays hidden while this is "".
    facebook: ""
  },

  /*
    Where orders go.
    "" = the order page opens a ready-to-send email to the address above.
    To have orders sent straight from the page, paste a form service address here,
    for example "https://formspree.io/f/abcdwxyz".
  */
  orderFormUrl: "",

  /*
    Nic's login and saved orders (Supabase). Both values are safe to be public.
    NEVER put a secret key (sb_secret_... or service_role) here.
    While these are "", orders go by email as described above.
  */
  backend: {
    url: "https://xyclienxirezpwrxhyaz.supabase.co",
    key: "sb_publishable_T0nkiQHyrS2sRWie6iHI6A_Mme1i6RP"
  },

  /*
    The menu. Prices and sold-out items come from the dashboard. The price and
    available values here are only a backup for when the dashboard can't be reached.
      unit      dozen, each, tray or box
      step      how many the + button adds
      available false marks it sold out and removes it from the order page
  */
  menu: [
    {
      id: "sugar",
      name: "Decorated Sugar Cookies",
      price: 36,
      unit: "dozen",
      step: 1,
      available: true,
      description: "Hand-iced in any theme — holidays, birthdays, showers and game days.",
      photo: "images/christmas-plate.jpg",
      alt: "Plate of Christmas sugar cookies"
    },
    {
      id: "chip",
      name: "Chocolate Chip Cookies",
      price: 18,
      unit: "dozen",
      step: 1,
      available: true,
      description: "Soft-baked classics, loaded with chocolate chips.",
      photo: "images/chocolate-chip.jpg",
      alt: "Box of chocolate chip cookies"
    },
    {
      id: "cupcakes",
      name: "Cupcakes",
      price: 30,
      unit: "dozen",
      step: 1,
      available: true,
      description: "Frosted and decorated to match your party colors.",
      photo: "",
      alt: ""
    },
    {
      id: "favors",
      name: "Party Favor Cookies",
      price: 4,
      unit: "each",
      step: 6,
      available: true,
      description: "Individually bagged and tied with ribbon — perfect for classrooms.",
      photo: "images/party-favors.jpg",
      alt: "Individually bagged Christmas cookies"
    },
    {
      id: "tray",
      name: "Cookie Tray",
      price: 45,
      unit: "tray",
      step: 1,
      available: true,
      description: "A mix of decorated and drop cookies for parties and showers.",
      photo: "images/cookie-tray.jpg",
      alt: "Large tray of assorted cookies"
    },
    {
      id: "box",
      name: "Seasonal Box",
      price: 28,
      unit: "box",
      step: 1,
      available: true,
      description: "A box of decorated cookies themed to the season's holiday.",
      photo: "images/halloween-box.jpg",
      alt: "Halloween cookie box"
    }
  ],

  // Theme choices on the order page.
  themes: ["Valentine's Day", "Easter", "Birthday", "Baby / Bridal Shower", "Sports", "Custom"],

  // Everything here except times is set in the dashboard. These are backup values.
  pickup: {
    // Days customers can choose: Sun, Mon, Tue, Wed, Thu, Fri, Sat
    days: ["Wed", "Fri", "Sat", "Sun"],
    // Days of notice needed before a pickup
    noticeDays: 5,
    // How many weeks ahead customers can book
    weeksAhead: 10,
    // Dates to show as full, for example ["2027-02-13", "2027-02-14"]
    fullDates: [],
    // Dates to leave off completely, such as vacation days
    closedDates: [],
    times: ["Morning (9am – 12pm)", "Afternoon (12 – 4pm)", "Evening (4 – 7pm)"]
  },

  // Gallery photos. "All" shows the first 8; each tag becomes a filter button.
  gallery: [
    { photo: "images/fall-sunflowers.jpg", tag: "Fall", alt: "Sunflower and leaf cookies" },
    { photo: "images/halloween-platter.jpg", tag: "Halloween", alt: "Halloween platter with pumpkins, ghosts and bats" },
    { photo: "images/christmas-plate.jpg", tag: "Christmas", alt: "Christmas tree, Santa and candy cane cookies" },
    { photo: "images/valentine-hearts.jpg", tag: "Valentine's", alt: "Valentine heart cookies" },
    { photo: "images/patriotic-stars.jpg", tag: "Patriotic", alt: "Red, white and blue star cookies" },
    { photo: "images/easter-bunnies.jpg", tag: "Easter", alt: "Easter bunny cookies with sprinkles" },
    { photo: "images/fall-turkeys.jpg", tag: "Fall", alt: "Turkey cookies" },
    { photo: "images/christmas-trio.jpg", tag: "Christmas", alt: "Wreath, candy cane and gingerbread cookies" },
    { photo: "images/valentine-amore.jpg", tag: "Valentine's", alt: "Conversation heart and lips cookies" },
    { photo: "images/patriotic-flags.jpg", tag: "Patriotic", alt: "Flag and heart cookies on a Constitution platter" },
    { photo: "images/halloween-box.jpg", tag: "Halloween", alt: "Halloween cookie box" },
    { photo: "images/easter-crosses.jpg", tag: "Easter", alt: "Cross and heart cookies" }
  ]
};
