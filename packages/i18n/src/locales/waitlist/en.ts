/**
 * Waitlist site (apps/waitlist). Copy is fixed by the waitlist brief: change it only with the
 * product owner. Values in {{braces}} come from the site config or the database.
 */
export const waitlistEn = {
  meta: {
    siteName: 'eBalangay',
    customerTitle: 'eBalangay | Your Local Marketplace in Butuan',
    customerDescription:
      'Discover local shops in Butuan City, browse products, order what you need and have it delivered to your doorstep. Join the eBalangay waitlist.',
    businessTitle: 'eBalangay for business: run your store, sell online and restock from one app',
    businessDescription:
      'Sales, inventory, utang and online orders in one place, made for businesses in Butuan and Caraga.',
    joinTitle: 'Reserve your eBalangay account',
    questionsTitle: 'One more minute',
    meTitle: 'Your eBalangay account',
    loginTitle: 'Log in to eBalangay',
    privacyTitle: 'Privacy Notice',
    termsTitle: 'Terms',
  },

  // Installed app (home screen shortcut) names.
  pwa: {
    account: 'My account',
    business: 'Business waitlist',
  },

  header: {
    logo: 'eBalangay home',
    language: 'Language',
    english: 'English',
    bisaya: 'Bisaya',
    reserve: 'Reserve my account',
  },

  role: {
    label: 'I am',
    customer: "I'm a customer",
    business: 'I own a business',
  },

  hero: {
    label: 'Opening soon in Butuan City',
    customer: {
      headline: 'Buy from Butuan stores without leaving home.',
      supporting:
        'See what nearby stores have, order in a few taps, and a local rider brings it to you.',
      button: 'Reserve my account',
      under: "Free. We'll text a 6-digit code. This number becomes your eBalangay login.",
      preview: 'Store list on a phone',
    },
    business: {
      headline: 'Run your store, sell online and restock from one app.',
      supporting:
        'Sales, inventory, utang and online orders in one place, made for businesses in Butuan and Caraga.',
      button: 'Reserve my business account',
      under: 'Free. No documents needed yet. This number becomes your eBalangay login.',
      preview: "Today's sales on a phone",
    },
    legalBefore: "By continuing, you confirm you're 18 or older, agree to the ",
    legalTerms: 'Terms',
    legalMiddle: ' and have read the ',
    legalPrivacy: 'Privacy Notice',
    legalAfter: '.',
    stickyButton: 'Reserve my account',
  },

  phone: {
    label: 'Mobile number',
    prefix: '+63',
    placeholder: '917 123 4567',
  },

  boat: {
    label: 'Your boat: {{placed}} of {{total}} planks in place',
  },

  preview: {
    label: 'Design preview',
    customer: { title: 'Stores near you', open: 'Open' },
    business: { title: "Today's sales", low: 'Running low' },
  },

  problem: {
    customer: {
      title: "Buying local shouldn't be this hard.",
      items: {
        available: {
          title: '"Available pa?"',
          body: 'You message three stores and wait for a reply.',
        },
        real: { title: 'Is this seller real?', body: 'You pay first and hope the order comes.' },
        fee: {
          title: 'Delivery costs too much.',
          body: "The fee can be more than what you're buying.",
        },
      },
    },
    business: {
      title: "You run the store. The store shouldn't run you.",
      items: {
        notebook: {
          title: "The notebook doesn't add up.",
          body: 'Sales, stock and utang live in different places.',
        },
        chat: { title: 'Orders get buried in chat.', body: 'A late reply is a lost sale.' },
        restock: {
          title: 'Restocking eats your day.',
          body: "You find out you're out of stock when a customer asks.",
        },
      },
    },
  },

  how: {
    title: 'How it works',
    step: 'Step {{n}}',
    customer: {
      s1: { title: 'Find it nearby.', body: "Browse stores and see what's available." },
      s2: { title: 'Order in a few taps.', body: 'The store confirms before anything moves.' },
      s3: { title: 'Get it delivered.', body: 'Follow the rider and pay cash on delivery.' },
    },
    business: {
      s1: { title: 'Set up your store.', body: 'Add your products and prices.' },
      s2: { title: 'Sell in store and online.', body: 'Every sale updates the same inventory.' },
      s3: { title: 'Restock before you run out.', body: 'Order from suppliers in the same app.' },
      s3Later: {
        title: 'Know before you run out.',
        body: "See what's low, and later order from suppliers in the same app.",
      },
    },
  },

  building: {
    title: "What we're building",
    atOpening: 'At opening',
    comingLater: 'Coming later',
    customer: {
      opening: {
        stores: 'Local stores in one app',
        tracking: 'Live order tracking',
        cod: 'Cash on delivery',
      },
      later: { payments: 'GCash, Maya and QR Ph payments' },
    },
    business: {
      opening: {
        pos: 'Point of sale (POS) and inventory',
        utang: 'Utang list',
        store: 'Online store with local delivery',
      },
      later: { payments: 'GCash, Maya and QR Ph payments', offline: 'Offline mode' },
      suppliers: 'Ordering from suppliers',
    },
    closing: 'Your answers help us decide what comes next.',
  },

  benefits: {
    customer: {
      title: 'Be first in your barangay.',
      ready: 'Your account is ready on opening day. No need to register again.',
      early: 'You get in before the public opening.',
      badge: 'You keep a permanent Early Bird badge on your profile.',
      count: 'Your answers count toward where we open first.',
    },
    business: {
      title: 'Founding merchants get more.',
      offer: '3 months of the Negosyo plan free, then ₱149 a month instead of ₱199.',
      setup: 'Free help setting up your store and products.',
      listed: 'Your store is listed before customers come in.',
      limit:
        'For the first {{limit}} verified businesses in Butuan. The free plan stays free for everyone.',
      fallback: 'Your account is ready on opening day, and the free plan stays free.',
    },
    permit: 'DTI Fair Trade Permit No. {{permit}}',
  },

  story: {
    title: 'Named after a boat built in Butuan.',
    body: 'Long ago, the people of Butuan built the balangay, a boat made to carry a whole community. eBalangay carries that idea forward: local stores, riders and customers moving together, starting right here.',
  },

  faq: {
    title: 'Questions people ask',
    now: {
      q: 'Can I use eBalangay now?',
      a: "Not yet. We're still building it. Reserve your account and we'll text you when it opens in your area.",
    },
    when: {
      q: 'When does it open?',
      a: '{{date}}, starting in Butuan City.',
      fallback: "We'll text you when we open, starting in Butuan City.",
    },
    free: {
      q: 'Is it free?',
      a: "Yes. Reserving is free, and customers don't pay to have an account. Businesses can use the free plan or choose a paid one.",
    },
    number: {
      q: 'Why do you need my number?',
      a: "It's your login. We text a code to confirm it's yours. We will never ask you to send us that code or your PIN.",
    },
    questions: {
      q: 'Do I have to answer the questions?',
      a: 'No. Your account is saved before the questions start. They take about a minute and shape what we build.',
    },
    both: {
      q: "I'm a customer and I own a business.",
      a: 'Use one number for both. Tick "I also own a business" when you sign up.',
    },
    documents: {
      q: 'What documents will my business need?',
      a: "None today. Before you start selling, we'll ask for documents such as your DTI or SEC registration, permit and a valid ID.",
    },
    grab: {
      q: 'Can I still sell on Grab or foodpanda?',
      a: 'Yes. Keep selling where you sell now.',
    },
    delete: {
      q: 'Can I delete my details?',
      a: 'Yes, anytime from your account page.',
    },
  },

  final: {
    customer: { title: 'Save your spot in your barangay.', button: 'Reserve my account' },
    business: { title: 'Open your store on day one.', button: 'Reserve my business account' },
  },

  // The marketplace landing page (2026-12-27 redesign brief from the product owner).
  landing: {
    tagline: 'Need Something? eBalangay mo!',
    nav: {
      label: 'Main',
      home: 'Home',
      features: 'Features',
      business: 'For Businesses',
      customers: 'For Customers',
      about: 'About',
      open: 'Open menu',
      close: 'Close menu',
    },
    hero: {
      badge: 'Opening soon in Butuan City',
      headlineBefore: 'Your favorite local stores, just a ',
      headlineHighlight: 'tap away',
      headlineAfter: '.',
      supporting:
        'Discover local shops, browse products, order what you need, and have it delivered right to your doorstep.',
      supportingShort:
        'Discover local shops, browse products, and have it delivered to your doorstep.',
      benefits: { shop: 'Shop Local', order: 'Order Easily', delivered: 'Get It Delivered' },
    },
    // Business page hero: the approved business headline, with "online" highlighted.
    heroBusiness: {
      headlineBefore: 'Run your store, sell ',
      headlineHighlight: 'online',
      headlineAfter: ' and restock from one app.',
      supporting:
        'Sales, inventory, utang and online orders in one place, made for businesses in Butuan and Caraga.',
      supportingShort: 'Sales, inventory, utang and online orders in one place.',
      benefits: { sell: 'Sell Online', stock: 'Track Inventory', utang: 'Manage Utang' },
    },
    cross: {
      toBusiness: 'Own a business in Butuan?',
      toBusinessLink: 'Join the business waitlist',
      toCustomer: 'Shopping for yourself?',
      toCustomerLink: 'Join the customer waitlist',
    },
    appBusiness: {
      title: 'eBalangay seller app home screen',
      store: 'Your store',
      seller: 'Seller',
      sales: "Today's sales",
      salesAmount: '₱4,250',
      orders: 'New orders',
      seeAll: 'See all',
      orderA: 'Delivery · 3 items',
      orderB: 'Pickup · 1 item',
      amountA: '₱385',
      amountB: '₱120',
      accept: 'Accept',
      low: 'Running low',
      lowA: 'Cooking oil',
      lowB: 'Rice 5 kg',
      left: '{{n}} left',
      nav: { home: 'Home', orders: 'Orders', products: 'Products', account: 'Account' },
    },
    card: {
      customer: {
        title: 'Shop your favorite local stores.',
        body: 'Discover products from businesses around Butuan and have your orders delivered.',
        b1: 'Browse nearby stores.',
        b2: 'Order products conveniently.',
        b3: 'Get local delivery.',
      },
      business: {
        title: 'Bring your business online.',
        body: 'Reach more customers in Butuan and showcase your products through eBalangay.',
        b1: 'Showcase your products.',
        b2: 'Receive online orders.',
        b3: 'Connect with local customers.',
      },
      button: 'Join the Waitlist',
      sending: 'Sending your code…',
      free: "Free registration. We'll notify you when eBalangay launches.",
      code: "We'll text a 6-digit code to confirm your number.",
    },
    first: { title: 'Be among the first!', body: 'Get notified and be ready for launch.' },
    app: {
      title: 'eBalangay app home screen',
      city: 'Butuan City',
      search: 'What are you looking for?',
      categories: {
        groceries: 'Groceries',
        food: 'Food & Drinks',
        pharmacy: 'Pharmacy',
        more: 'More',
      },
      featured: 'Featured stores',
      popular: 'Popular products',
      seeAll: 'See all',
      open: 'Open',
      stores: { a: 'Sari-sari store', b: 'Carinderia' },
      products: { veggies: 'Fresh vegetables', water: 'Bottled water', chips: 'Snacks' },
      prices: { veggies: '₱45', water: '₱20', chips: '₱28' },
      nav: { home: 'Home', orders: 'Orders', favorites: 'Favorites', account: 'Account' },
    },
    how: {
      title: 'How eBalangay Works',
      s1: {
        title: 'Discover Local Stores',
        body: 'From sari-sari stores to restaurants, pharmacies, and more.',
      },
      s2: {
        title: 'Shop What You Need',
        body: 'Browse, add to your Blue Bag, and place your order.',
      },
      s3: {
        title: 'Delivered to Your Doorstep',
        body: 'Fast and convenient local delivery across Butuan City.',
      },
    },
    partner: {
      title: 'Bring your business online.',
      body: 'Reach more customers in Butuan and make your products available through eBalangay.',
      b1: 'Showcase your products.',
      b2: 'Receive online orders.',
      b3: 'Connect with local customers.',
      button: 'Partner with Us',
      slogan1: 'Shop Local.',
      slogan2: 'Support Butuan!',
    },
    footer: {
      about: 'Connecting local businesses and communities through a smarter way to shop.',
      quick: 'Quick links',
      customers: 'For Customers',
      owners: 'For Business Owners',
      reserve: 'Reserve my account',
      faq: 'Questions',
      partner: 'Partner with us',
      businessPage: 'eBalangay for business',
      contact: 'Contact',
      contactSoon: 'Contact details coming soon.',
      terms: 'Terms and Conditions',
      privacy: 'Privacy Notice',
      rights: '© {{year}} {{name}}. All rights reserved.',
    },
  },

  footer: {
    riderSupplier: 'Rider or supplier?',
    interested: "Tell us you're interested",
    privacy: 'Privacy',
    terms: 'Terms',
    facebook: 'Facebook',
  },

  legal: {
    draft: 'Draft. A lawyer in the Philippines is still reviewing this page.',
    back: 'Back to eBalangay',
  },

  join: {
    code: {
      heading: 'Enter the code we sent to {{phone}}',
      label: '6-digit code',
      changeNumber: 'Change number',
      resend: 'Send a new one',
      resendIn: 'Send a new one in {{seconds}} s',
      sent: 'We sent a new code.',
      checking: 'Checking the code…',
    },
    details: {
      customerHeading: 'Your account is reserved. Who do we say hi to?',
      businessHeading: 'Your business account is reserved. Tell us about it.',
      firstName: 'First name',
      businessName: 'Business name',
      businessType: 'Business type',
      chooseType: 'Choose a type',
      barangay: 'Barangay',
      barangaySearch: 'Search barangays',
      barangayNone: 'No barangay matches that.',
      outsideButuan: 'Outside Butuan',
      city: 'City or town',
      alsoBusiness: 'I also own a business',
      email: 'Email (optional)',
      emailNote: 'so we can send updates with links',
      news: 'Send me eBalangay news and offers. I can stop anytime.',
      continue: 'Continue',
      required: 'Required',
      emailInvalid: 'Enter an email like name@example.com.',
      emailTaken: 'That email is already used by another account.',
    },
    businessTypes: {
      sari_sari: 'Sari-sari store',
      restaurant: 'Restaurant or carinderia',
      grocery: 'Grocery or mini-mart',
      pharmacy: 'Pharmacy',
      retail: 'Clothing or retail',
      hardware: 'Hardware',
      home_food: 'Food seller from home',
      services: 'Services',
      other: 'Other',
    },
    messages: {
      numberShort: 'That number looks short. It should have 10 digits after +63.',
      wrongCode: "That code doesn't match. Check the text and try again.",
      codeExpired: 'That code has expired. Send a new one.',
      tooManyCodes: "You've asked for 3 codes. Try again in {{minutes}} minutes.",
      alreadyRegistered: "You're already on the list. Welcome back.",
      offline: "You're offline. We kept your answers and will send them when you're back.",
      serverError: 'Something went wrong on our side. Your details are still here. Try again.',
    },
  },

  survey: {
    intro: {
      heading: 'Your account is saved. One more minute?',
      customer:
        'Tell us how you buy today. There are no right answers, and "none of these" helps us too.',
      business:
        'Tell us how you run your business today. There are no right answers, and "none of these" helps us too.',
      about: 'About a minute. Help us build it right.',
      start: 'Start',
      skip: 'Skip for now',
    },
    progress: 'Question {{n}} of {{total}}',
    chooseOne: 'Choose one.',
    chooseAll: 'Choose all that apply.',
    chooseUpTo: 'Choose up to {{max}}.',
    next: 'Next',
    back: 'Back',
    skip: 'Skip',
    customer: {
      orders30: {
        q: 'In the last 30 days, how many times did you order from a local store without going there?',
        o: { none: 'None', one_two: '1-2', three_five: '3-5', six_plus: '6 or more' },
      },
      lastOrder: {
        q: 'The last time you ordered, how did you do it?',
        o: {
          facebook: 'Facebook or Messenger',
          call_text: 'Call or text',
          grab: 'Grab',
          foodpanda: 'foodpanda',
          maxim: 'Maxim',
          marketplace: 'Shopee, Lazada or TikTok',
          havent: "I haven't ordered this way",
          other: 'Other',
        },
      },
      problems: {
        q: 'Which of these happened to you in the last 30 days?',
        o: {
          availability: "Couldn't tell if the item was available",
          late_reply: 'Store replied late or not at all',
          delivery_fee: 'Delivery fee was too high for what I bought',
          late_wrong: 'Order was late, wrong or never came',
          scam: 'Worried the seller was a scam',
          payment: "Couldn't pay the way I wanted",
          not_found: "Couldn't find a local store that had it",
          none: 'None of these',
        },
      },
      worst: { q: 'Which one bothered you most?' },
      action: {
        q: 'What did you do about it?',
        o: {
          waited: 'Waited',
          went_store: 'Went to the store myself',
          mall_national: 'Bought from a mall or a national app',
          asked_someone: 'Asked someone to buy it',
          didnt_buy: "Didn't buy it",
          other: 'Other',
        },
      },
      buys: {
        q: 'What do you buy most often from local stores?',
        o: {
          cooked_food: 'Cooked food',
          groceries: 'Groceries',
          medicine: 'Medicine',
          water_rice_lpg: 'Water, rice or LPG',
          clothes: 'Clothes',
          hardware: 'Hardware',
          other: 'Other',
        },
      },
    },
    business: {
      recordSales: {
        q: 'How do you record your sales today?',
        o: {
          notebook: 'Notebook',
          calculator_memory: 'Calculator or memory',
          spreadsheet: 'Excel or Google Sheets',
          cash_register: 'Cash register',
          pos_app: 'POS app',
          dont_record: "I don't record them",
        },
      },
      problems: {
        q: 'Which of these happened in the last 30 days?',
        o: {
          stockout: 'Ran out of an item without noticing',
          cash_mismatch: "Cash didn't match sales",
          utang: 'Hard to track or collect utang',
          missed_online: 'Missed or replied late to an online order',
          supplier_hours: 'Lost hours going to a supplier',
          profit_unknown: "Didn't know if we made a profit",
          commissions: 'App commissions cut into sales',
          none: 'None of these',
        },
      },
      worst: { q: 'Which one costs you the most?' },
      cost: {
        q: 'About how much did it cost you last month?',
        o: {
          under_500: 'Under ₱500',
          from_500: '₱500-2,000',
          from_2001: '₱2,001-5,000',
          over_5000: 'Over ₱5,000',
          time: 'Mostly time, not money',
          not_sure: 'Not sure',
        },
      },
      channels: {
        q: 'Where do you sell or manage your business now?',
        o: {
          store_only: 'Store only',
          facebook: 'Facebook or Messenger',
          grab: 'Grab',
          foodpanda: 'foodpanda',
          marketplace: 'Shopee, Lazada or TikTok',
          peddlr: 'Peddlr',
          loyverse: 'Loyverse',
          other_app: 'Other app',
        },
      },
      appSpend: {
        q: 'How much do you pay for business apps each month?',
        note: 'Not counting commissions.',
        o: {
          zero: '₱0',
          up_to_199: '₱1-199',
          from_200: '₱200-599',
          from_600: '₱600 or more',
          not_sure: 'Not sure',
        },
      },
      restock: {
        q: 'How do you usually restock?',
        o: {
          supplier_delivers: 'Supplier delivers',
          agent: 'Agent visits',
          market: 'I go to the market or wholesaler',
          online: 'I order online',
          other: 'Other',
        },
      },
    },
    last: {
      fixFirst: 'Anything else we should fix first?',
      optional: 'Optional',
      contact: 'You can contact me for a 15-minute chat about my answers.',
      finish: 'Finish',
    },
    customerSetLink: 'Answer the customer questions too',
  },

  me: {
    customer: {
      heading: "You're in, {{name}}.",
      next: "We'll text you when eBalangay opens in {{barangay}}. Log in with this same number.",
      count:
        '{{count}} people in {{barangay}} have joined. We open first where the most people sign up.',
      share: 'Invite your neighbors',
    },
    business: {
      heading: '{{business}} is on the list.',
      next: "We'll text you before opening to help set up your store. Log in with this same number.",
      count: '{{count}} customers in {{barangay}} are waiting.',
      share: 'Invite your suki',
    },
    nextCitywide: "We'll text you when eBalangay opens. Log in with this same number.",
    earlyBird: 'Early bird no. {{n}}',
    foundingMerchant: 'Founding merchant no. {{n}}',
    shareText:
      "I just reserved my eBalangay account. It's a new app for ordering from local stores in Butuan. Join so our barangay opens first: {{link}}",
    shareTextCitywide:
      "I just reserved my eBalangay account. It's a new app for ordering from local stores in Butuan. Reserve yours: {{link}}",
    shareFacebook: 'Share on Facebook',
    copyLink: 'Copy link',
    copied: 'Link copied.',
    number: 'Your number',
    edit: 'Edit my details',
    save: 'Save',
    cancel: 'Cancel',
    saved: 'Saved.',
    questions: 'Answer the questions',
    finishQuestions: 'Finish the questions',
    news: 'eBalangay news and offers',
    newsOn: 'On',
    newsOff: 'Off',
    newsStop: 'Stop news',
    newsStart: 'Send me news',
    delete: 'Delete my account',
    deleteConfirmTitle: 'Delete your account?',
    deleteConfirmBody:
      'This removes your details, your answers and your sign-in. Your early bird number will not come back.',
    deleteConfirm: 'Delete my account',
    deleted: 'Your account is deleted.',
    logout: 'Log out',
  },

  login: {
    heading: 'Log in with your number',
    button: 'Send my code',
    notRegistered: "This number isn't on the list yet.",
  },

  sms: {
    /** No links or web addresses: networks in the Philippines block texts that have them. */
    code: 'eBalangay: Your code is {{code}}. It expires in 5 minutes. Never share this code with anyone.',
    /** Template only; nothing sends it yet. */
    opening:
      "eBalangay: Hi {{name}}, we're now open in {{barangay}}! Get the eBalangay app and log in with this number.",
  },
};

export type WaitlistResources = typeof waitlistEn;
