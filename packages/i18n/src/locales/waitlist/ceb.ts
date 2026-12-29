import type { WaitlistResources } from './en.js';

type Stringify<T> = { [K in keyof T]: T[K] extends string ? string : Stringify<T[K]> };

/**
 * needsReview: EVERY string in this file is a non-native Bisaya draft and needs a Butuan/Caraga
 * Bisaya speaker before `bisayaEnabled` is turned on. Only these lines came from the brief:
 * role.customer, role.business, hero.*.headline, header.reserve / hero.customer.button,
 * survey.intro.about, survey.intro.skip and the "Your account is reserved." part of the details
 * headings. Brand and product names (GCash, Maya, QR Ph, Grab, foodpanda, POS) stay as they are.
 */
export const waitlistCeb: Stringify<WaitlistResources> = {
  meta: {
    siteName: 'eBalangay',
    customerTitle: 'eBalangay | Imong lokal nga marketplace sa Butuan',
    customerDescription:
      'Pangitaa ang lokal nga tindahan sa Butuan City, tan-awa ang mga produkto, i-order ang imong kinahanglan ug ihatod sa imong pultahan. Apil sa eBalangay waitlist.',
    businessTitle:
      'eBalangay para sa negosyo: usa ra ka app para sa tindahan, online nga baligya ug restock',
    businessDescription:
      'Benta, inventory, utang ug online nga order sa usa ka lugar, para sa mga negosyo sa Butuan ug Caraga.',
    joinTitle: 'I-reserve imong eBalangay account',
    questionsTitle: 'Usa pa ka minuto',
    meTitle: 'Imong eBalangay account',
    loginTitle: 'Log in sa eBalangay',
    privacyTitle: 'Privacy Notice',
    termsTitle: 'Mga Termino',
  },

  pwa: {
    account: 'Akong account',
    business: 'Waitlist sa negosyo',
  },

  header: {
    logo: 'eBalangay home',
    language: 'Pinulongan',
    english: 'English',
    bisaya: 'Bisaya',
    reserve: 'I-reserve akong account',
  },

  role: {
    label: 'Ako',
    customer: 'Customer ko',
    business: 'Naa koy negosyo',
  },

  hero: {
    label: 'Moabli na sa Butuan City',
    customer: {
      headline: 'Palit sa mga tindahan sa Butuan bisan naa ra ka sa balay.',
      supporting:
        'Tan-awa kung unsay naa sa duol nga tindahan, mag-order sa pipila ka tap, ug ihatod sa lokal nga rider.',
      button: 'I-reserve akong account',
      under: 'Libre. Mag-text mi og 6-digit nga code. Kini nga numero ang imong eBalangay login.',
      preview: 'Lista sa tindahan sa phone',
    },
    business: {
      headline: 'Usa ra ka app para sa tindahan, online nga baligya ug restock.',
      supporting:
        'Benta, inventory, utang ug online nga order sa usa ka lugar, para sa mga negosyo sa Butuan ug Caraga.',
      button: 'I-reserve akong business account',
      under:
        'Libre. Wala pay dokumento nga kinahanglan. Kini nga numero ang imong eBalangay login.',
      preview: 'Benta karong adlawa sa phone',
    },
    legalBefore: 'Sa pagpadayon, imong gikumpirma nga 18 anyos ka pataas, mouyon sa ',
    legalTerms: 'Mga Termino',
    legalMiddle: ' ug nabasa na nimo ang ',
    legalPrivacy: 'Privacy Notice',
    legalAfter: '.',
    stickyButton: 'I-reserve akong account',
  },

  phone: {
    label: 'Mobile number',
    prefix: '+63',
    placeholder: '917 123 4567',
  },

  boat: {
    label: 'Imong sakayan: {{placed}} sa {{total}} ka tabla ang nahimutang na',
  },

  preview: {
    label: 'Design preview',
    customer: { title: 'Mga tindahan duol nimo', open: 'Abli' },
    business: { title: 'Benta karong adlawa', low: 'Hapit na mahurot' },
  },

  problem: {
    customer: {
      title: 'Dili unta lisod ang pagpalit og lokal.',
      items: {
        available: {
          title: '"Available pa?"',
          body: 'Nag-message ka sa tulo ka tindahan ug naghulat sa tubag.',
        },
        real: {
          title: 'Tinuod ba kini nga seller?',
          body: 'Mobayad ka una ug maglaum nga moabot ang order.',
        },
        fee: {
          title: 'Mahal kaayo ang delivery.',
          body: 'Usahay mas mahal pa ang fee kaysa imong gipalit.',
        },
      },
    },
    business: {
      title: 'Ikaw ang nagdumala sa tindahan. Dili ang tindahan ang modumala nimo.',
      items: {
        notebook: {
          title: 'Dili mo-tugma ang notebook.',
          body: 'Lain-lain ang lugar sa benta, stock ug utang.',
        },
        chat: {
          title: 'Malubong ang mga order sa chat.',
          body: 'Ang ulahi nga tubag, nawala nga benta.',
        },
        restock: {
          title: 'Ang restock mokaon sa imong adlaw.',
          body: 'Mahibal-an nimo nga wala na kay stock kung mangutana na ang customer.',
        },
      },
    },
  },

  how: {
    title: 'Unsaon kini paggamit',
    step: 'Lakang {{n}}',
    customer: {
      s1: { title: 'Pangitaa sa duol.', body: 'Tan-awa ang mga tindahan ug kung unsay available.' },
      s2: {
        title: 'Mag-order sa pipila ka tap.',
        body: 'Mokumpirma una ang tindahan sa dili pa molihok ang tanan.',
      },
      s3: {
        title: 'Ihatod sa imo.',
        body: 'Sunda ang rider ug bayad og cash inig abot.',
      },
    },
    business: {
      s1: { title: 'I-set up imong tindahan.', body: 'Idugang imong mga produkto ug presyo.' },
      s2: {
        title: 'Baligya sa tindahan ug online.',
        body: 'Matag benta mo-update sa parehas nga inventory.',
      },
      s3: {
        title: 'Restock sa dili pa mahutdan.',
        body: 'Mag-order sa supplier sa parehas nga app.',
      },
      s3Later: {
        title: 'Mahibal-an sa dili pa mahutdan.',
        body: 'Tan-awa kung unsay hapit na mahurot, ug sa ulahi mag-order sa supplier sa parehas nga app.',
      },
    },
  },

  building: {
    title: 'Unsay among gihimo',
    atOpening: 'Inig abli',
    comingLater: 'Sa ulahi',
    customer: {
      opening: {
        stores: 'Mga lokal nga tindahan sa usa ka app',
        tracking: 'Live nga pagsubay sa order',
        cod: 'Cash on delivery',
      },
      later: { payments: 'Bayad pinaagi sa GCash, Maya ug QR Ph' },
    },
    business: {
      opening: {
        pos: 'Point of sale (POS) ug inventory',
        utang: 'Lista sa utang',
        store: 'Online nga tindahan nga adunay lokal nga delivery',
      },
      later: { payments: 'Bayad pinaagi sa GCash, Maya ug QR Ph', offline: 'Offline mode' },
      suppliers: 'Pag-order sa mga supplier',
    },
    closing: 'Ang imong mga tubag motabang namo sa pagdesisyon kung unsay sunod.',
  },

  benefits: {
    customer: {
      title: 'Una sa imong barangay.',
      ready:
        'Andam na imong account sa adlaw sa pag-abli. Dili na kinahanglan magparehistro pag-usab.',
      early: 'Makasulod ka sa dili pa ang public nga pag-abli.',
      badge: 'Naa kay permanente nga Early Bird badge sa imong profile.',
      count: 'Ang imong mga tubag maihap kung asa mi una moabli.',
    },
    business: {
      title: 'Mas daghan ang makuha sa mga founding merchant.',
      offer: '3 ka bulan nga libre ang Negosyo plan, dayon ₱149 matag bulan imbes ₱199.',
      setup: 'Libre nga tabang sa pag-set up sa imong tindahan ug mga produkto.',
      listed: 'Nakalista na imong tindahan sa dili pa mosulod ang mga customer.',
      limit:
        'Para sa unang {{limit}} ka verified nga negosyo sa Butuan. Magpabilin nga libre ang free plan para sa tanan.',
      fallback:
        'Andam na imong account sa adlaw sa pag-abli, ug magpabilin nga libre ang free plan.',
    },
    permit: 'DTI Fair Trade Permit No. {{permit}}',
  },

  story: {
    title: 'Ginganlan sunod sa usa ka sakayan nga gihimo sa Butuan.',
    body: 'Kaniadto, ang mga taga-Butuan naghimo sa balangay, usa ka sakayan nga gihimo aron magdala sa tibuok komunidad. Ang eBalangay nagpadayon niana nga ideya: mga lokal nga tindahan, rider ug customer nga nagkuyog, sugod diri mismo.',
  },

  faq: {
    title: 'Mga pangutana sa mga tawo',
    now: {
      q: 'Magamit na ba nako ang eBalangay karon?',
      a: 'Dili pa. Gihimo pa namo kini. I-reserve imong account ug mag-text mi nimo inig abli sa imong lugar.',
    },
    when: {
      q: 'Kanus-a kini moabli?',
      a: '{{date}}, sugod sa Butuan City.',
      fallback: 'Mag-text mi nimo inig abli namo, sugod sa Butuan City.',
    },
    free: {
      q: 'Libre ba kini?',
      a: 'Oo. Libre ang pag-reserve, ug ang mga customer dili mobayad aron adunay account. Ang mga negosyo makagamit sa free plan o mopili og bayad nga plan.',
    },
    number: {
      q: 'Nganong kinahanglan ninyo akong numero?',
      a: 'Kini imong login. Mag-text mi og code aron makumpirma nga imo kini. Dili gyud mi mangayo nga ipadala nimo kanamo ang code o imong PIN.',
    },
    questions: {
      q: 'Kinahanglan ba nakong tubagon ang mga pangutana?',
      a: 'Dili. Na-save na imong account sa dili pa magsugod ang mga pangutana. Mga usa ka minuto lang kini ug motabang sa among paghimo.',
    },
    both: {
      q: 'Customer ko ug naa pud koy negosyo.',
      a: 'Gamita ang usa ka numero para sa duha. I-tick ang "Naa pud koy negosyo" inig sign up.',
    },
    documents: {
      q: 'Unsang mga dokumento ang kinahanglan sa akong negosyo?',
      a: 'Wala pa karon. Sa dili pa ka magsugod og baligya, mangayo mi og mga dokumento sama sa imong DTI o SEC registration, permit ug valid ID.',
    },
    grab: {
      q: 'Makabaligya pa ba ko sa Grab o foodpanda?',
      a: 'Oo. Padayon sa pagbaligya kung asa ka nagbaligya karon.',
    },
    delete: {
      q: 'Mapapas ba nako akong mga detalye?',
      a: 'Oo, bisan kanus-a gikan sa imong account page.',
    },
  },

  final: {
    customer: {
      title: 'I-save imong pwesto sa imong barangay.',
      button: 'I-reserve akong account',
    },
    business: {
      title: 'Ablihi imong tindahan sa unang adlaw.',
      button: 'I-reserve akong business account',
    },
  },

  // Draft Bisaya for the 2026-12-27 landing redesign: needs the Bisaya review before launch.
  landing: {
    tagline: 'Need Something? eBalangay mo!',
    nav: {
      label: 'Panguna',
      home: 'Sugod',
      features: 'Mga feature',
      business: 'Para sa negosyo',
      customers: 'Para sa customer',
      about: 'Mahitungod',
      open: 'Ablihi ang menu',
      close: 'Sirad-i ang menu',
    },
    hero: {
      badge: 'Moabli na sa Butuan City',
      headlineBefore: 'Imong paboritong lokal nga tindahan, ',
      headlineHighlight: 'usa ra ka tap',
      headlineAfter: ' ang layo.',
      supporting:
        'Pangitaa ang lokal nga tindahan, tan-awa ang mga produkto, i-order ang imong kinahanglan, ug ihatod hangtod sa imong pultahan.',
      supportingShort:
        'Pangitaa ang lokal nga tindahan, tan-awa ang mga produkto, ug ipahatod sa imong pultahan.',
      benefits: { shop: 'Palit sa lokal', order: 'Sayon mag-order', delivered: 'Ihatod sa imo' },
    },
    // Draft Bisaya: needs the Bisaya review before launch.
    heroBusiness: {
      headlineBefore: 'Usa ra ka app para sa tindahan, ',
      headlineHighlight: 'online nga baligya',
      headlineAfter: ' ug restock.',
      supporting:
        'Benta, inventory, utang ug online nga order sa usa ka lugar, para sa mga negosyo sa Butuan ug Caraga.',
      supportingShort: 'Benta, inventory, utang ug online nga order sa usa ka lugar.',
      benefits: { sell: 'Baligya online', stock: 'Bantayi ang stock', utang: 'Listahan sa utang' },
    },
    cross: {
      toBusiness: 'Naa kay negosyo sa Butuan?',
      toBusinessLink: 'Apil sa waitlist sa negosyo',
      toCustomer: 'Mopalit ka para sa imong kaugalingon?',
      toCustomerLink: 'Apil sa waitlist sa customer',
    },
    appBusiness: {
      title: 'Home screen sa eBalangay seller app',
      store: 'Imong tindahan',
      seller: 'Seller',
      sales: 'Benta karong adlawa',
      salesAmount: '₱4,250',
      orders: 'Bag-ong order',
      seeAll: 'Tan-awa tanan',
      orderA: 'Hatod · 3 ka butang',
      orderB: 'Pickup · 1 ka butang',
      amountA: '₱385',
      amountB: '₱120',
      accept: 'Dawata',
      low: 'Hapit na mahutdan',
      lowA: 'Mantika',
      lowB: 'Bugas 5 kg',
      left: '{{n}} na lang',
      nav: { home: 'Home', orders: 'Mga order', products: 'Produkto', account: 'Account' },
    },
    card: {
      customer: {
        title: 'Palit sa imong paboritong lokal nga tindahan.',
        body: 'Pangitaa ang mga produkto sa mga negosyo sa Butuan ug ipahatod ang imong order.',
        b1: 'Tan-awa ang duol nga tindahan.',
        b2: 'Sayon nga pag-order.',
        b3: 'Lokal nga hatod.',
      },
      business: {
        title: 'Dad-a online ang imong negosyo.',
        body: 'Abti ang mas daghang customer sa Butuan ug ipakita ang imong mga produkto pinaagi sa eBalangay.',
        b1: 'Ipakita ang imong mga produkto.',
        b2: 'Dawata ang online nga order.',
        b3: 'Makig-konekta sa lokal nga customer.',
      },
      button: 'Apil sa Waitlist',
      sending: 'Gipadala ang imong code…',
      free: 'Libre ang pag-rehistro. Pahibal-on ka namo inig lansad sa eBalangay.',
      code: 'Mag-text mi ug 6-digit nga code aron makumpirma ang imong numero.',
    },
    first: { title: 'Mahimong usa sa una!', body: 'Makadawat ug pahibalo ug andam sa paglansad.' },
    app: {
      title: 'Home screen sa eBalangay app',
      city: 'Butuan City',
      search: 'Unsay imong gipangita?',
      categories: {
        groceries: 'Grocery',
        food: 'Pagkaon ug ilimnon',
        pharmacy: 'Botika',
        more: 'Uban pa',
      },
      featured: 'Mga tindahan',
      popular: 'Sikat nga produkto',
      seeAll: 'Tan-awa tanan',
      open: 'Abli',
      stores: { a: 'Sari-sari store', b: 'Karinderya' },
      products: { veggies: 'Presko nga utanon', water: 'Tubig nga botelya', chips: 'Snacks' },
      prices: { veggies: '₱45', water: '₱20', chips: '₱28' },
      nav: { home: 'Home', orders: 'Mga order', favorites: 'Paborito', account: 'Account' },
    },
    how: {
      title: 'Unsaon paggamit ang eBalangay',
      s1: {
        title: 'Pangitaa ang lokal nga tindahan',
        body: 'Gikan sa sari-sari store hangtod sa restawran, botika, ug uban pa.',
      },
      s2: {
        title: 'Palita ang imong kinahanglan',
        body: 'Tan-awa, ibutang sa imong Blue Bag, ug i-order.',
      },
      s3: {
        title: 'Ihatod sa imong pultahan',
        body: 'Paspas ug sayon nga lokal nga hatod sa tibuok Butuan City.',
      },
    },
    partner: {
      title: 'Dad-a online ang imong negosyo.',
      body: 'Abti ang mas daghang customer sa Butuan ug ipaabot ang imong mga produkto pinaagi sa eBalangay.',
      b1: 'Ipakita ang imong mga produkto.',
      b2: 'Dawata ang online nga order.',
      b3: 'Makig-konekta sa lokal nga customer.',
      button: 'Makig-partner namo',
      slogan1: 'Palit sa lokal.',
      slogan2: 'Suportahi ang Butuan!',
    },
    footer: {
      about:
        'Nagkonekta sa lokal nga negosyo ug komunidad pinaagi sa mas maayong paagi sa pagpalit.',
      quick: 'Mga link',
      customers: 'Para sa customer',
      owners: 'Para sa tag-iya sa negosyo',
      reserve: 'I-reserve akong account',
      faq: 'Mga pangutana',
      partner: 'Makig-partner namo',
      businessPage: 'eBalangay para sa negosyo',
      contact: 'Kontak',
      contactSoon: 'Ipahibalo pa ang kontak.',
      terms: 'Mga Termino ug Kondisyon',
      privacy: 'Privacy Notice',
      rights: '© {{year}} {{name}}. Tanang katungod gireserba.',
    },
  },

  footer: {
    riderSupplier: 'Rider o supplier?',
    interested: 'Ingna mi nga interesado ka',
    privacy: 'Privacy',
    terms: 'Mga Termino',
    facebook: 'Facebook',
  },

  legal: {
    draft: 'Draft. Gi-review pa kini sa usa ka abogado sa Pilipinas.',
    back: 'Balik sa eBalangay',
  },

  join: {
    code: {
      heading: 'Isulod ang code nga among gipadala sa {{phone}}',
      label: '6-digit nga code',
      changeNumber: 'Ilisan ang numero',
      resend: 'Padala og bag-o',
      resendIn: 'Padala og bag-o sulod sa {{seconds}} s',
      sent: 'Nagpadala mi og bag-ong code.',
      checking: 'Gisusi ang code…',
    },
    details: {
      customerHeading: 'Naka-reserve na imong account. Kinsa among pangumustahon?',
      businessHeading: 'Naka-reserve na imong business account. Sultihi mi bahin niini.',
      firstName: 'Pangalan',
      businessName: 'Ngalan sa negosyo',
      businessType: 'Klase sa negosyo',
      chooseType: 'Pili og klase',
      barangay: 'Barangay',
      barangaySearch: 'Pangitaa ang barangay',
      barangayNone: 'Walay barangay nga mitugma.',
      outsideButuan: 'Gawas sa Butuan',
      city: 'Siyudad o lungsod',
      alsoBusiness: 'Naa pud koy negosyo',
      email: 'Email (opsyonal)',
      emailNote: 'aron makapadala mi og updates nga adunay links',
      news: 'Padad-i ko og balita ug offers sa eBalangay. Mahimo nakong hunongon bisan kanus-a.',
      continue: 'Padayon',
      required: 'Kinahanglan',
      emailInvalid: 'Isulod ang email sama sa name@example.com.',
      emailTaken: 'Kini nga email gigamit na sa laing account.',
    },
    businessTypes: {
      sari_sari: 'Sari-sari store',
      restaurant: 'Restaurant o carinderia',
      grocery: 'Grocery o mini-mart',
      pharmacy: 'Botika',
      retail: 'Sinina o retail',
      hardware: 'Hardware',
      home_food: 'Nagbaligya og pagkaon gikan sa balay',
      services: 'Serbisyo',
      other: 'Uban pa',
    },
    messages: {
      numberShort: 'Murag mubo ang numero. Kinahanglan 10 ka digit human sa +63.',
      wrongCode: 'Dili mitugma ang code. Susiha ang text ug sulayi pag-usab.',
      codeExpired: 'Expired na ang code. Padala og bag-o.',
      tooManyCodes:
        'Nakapangayo ka na og 3 ka code. Sulayi pag-usab sulod sa {{minutes}} ka minuto.',
      alreadyRegistered: 'Naa na ka sa lista. Welcome back.',
      offline: 'Offline ka. Gitipigan namo imong mga tubag ug ipadala inig balik nimo online.',
      serverError: 'Naay sayop sa among bahin. Naa pa imong mga detalye. Sulayi pag-usab.',
    },
  },

  survey: {
    intro: {
      heading: 'Na-save na imong account. Usa pa ka minuto?',
      customer:
        'Sultihi mi kung giunsa nimo pagpalit karon. Walay sakto o sayop nga tubag, ug ang "wala niini" makatabang pud namo.',
      business:
        'Sultihi mi kung giunsa nimo pagdumala imong negosyo karon. Walay sakto o sayop nga tubag, ug ang "wala niini" makatabang pud namo.',
      about: 'Mga usa ka minuto lang. Tabangi mi nga masakto ni.',
      start: 'Sugdan',
      skip: 'Laktawan sa karon',
    },
    progress: 'Pangutana {{n}} sa {{total}}',
    chooseOne: 'Pili og usa.',
    chooseAll: 'Pilia tanan nga angay.',
    chooseUpTo: 'Pili hangtod {{max}}.',
    next: 'Sunod',
    back: 'Balik',
    skip: 'Laktawan',
    customer: {
      orders30: {
        q: 'Sulod sa milabay nga 30 ka adlaw, pila ka beses ka nag-order sa lokal nga tindahan nga wala muadto didto?',
        o: { none: 'Wala', one_two: '1-2', three_five: '3-5', six_plus: '6 o labaw pa' },
      },
      lastOrder: {
        q: 'Sa katapusan nimo nga order, giunsa nimo kini?',
        o: {
          facebook: 'Facebook o Messenger',
          call_text: 'Tawag o text',
          grab: 'Grab',
          foodpanda: 'foodpanda',
          maxim: 'Maxim',
          marketplace: 'Shopee, Lazada o TikTok',
          havent: 'Wala pa ko nag-order niini nga paagi',
          other: 'Uban pa',
        },
      },
      problems: {
        q: 'Hain niini ang nahitabo nimo sulod sa milabay nga 30 ka adlaw?',
        o: {
          availability: 'Wala nako nahibal-an kung available ba ang item',
          late_reply: 'Ulahi o wala gyud mitubag ang tindahan',
          delivery_fee: 'Mahal kaayo ang delivery fee para sa akong gipalit',
          late_wrong: 'Ulahi, sayop o wala gyud miabot ang order',
          scam: 'Nabalaka ko nga scam ang seller',
          payment: 'Dili ko makabayad sa paagi nga gusto nako',
          not_found: 'Wala koy nakit-an nga lokal nga tindahan nga naa niini',
          none: 'Wala niini',
        },
      },
      worst: { q: 'Hain niini ang labing nakasamok nimo?' },
      action: {
        q: 'Unsay imong gibuhat?',
        o: {
          waited: 'Naghulat',
          went_store: 'Ako mismo ang miadto sa tindahan',
          mall_national: 'Mipalit sa mall o national nga app',
          asked_someone: 'Nagpapalit ko sa uban',
          didnt_buy: 'Wala ko mipalit',
          other: 'Uban pa',
        },
      },
      buys: {
        q: 'Unsay kanunay nimong paliton sa mga lokal nga tindahan?',
        o: {
          cooked_food: 'Linuto nga pagkaon',
          groceries: 'Grocery',
          medicine: 'Tambal',
          water_rice_lpg: 'Tubig, bugas o LPG',
          clothes: 'Sinina',
          hardware: 'Hardware',
          other: 'Uban pa',
        },
      },
    },
    business: {
      recordSales: {
        q: 'Giunsa nimo pag-rekord sa imong benta karon?',
        o: {
          notebook: 'Notebook',
          calculator_memory: 'Calculator o memorya',
          spreadsheet: 'Excel o Google Sheets',
          cash_register: 'Cash register',
          pos_app: 'POS app',
          dont_record: 'Wala nako gi-rekord',
        },
      },
      problems: {
        q: 'Hain niini ang nahitabo sulod sa milabay nga 30 ka adlaw?',
        o: {
          stockout: 'Nahutdan og item nga wala namatikdi',
          cash_mismatch: 'Wala mitugma ang cash sa benta',
          utang: 'Lisod subayon o kolektahon ang utang',
          missed_online: 'Nalimtan o ulahi nga natubag ang online nga order',
          supplier_hours: 'Nausik ang daghang oras sa pag-adto sa supplier',
          profit_unknown: 'Wala nahibal-an kung nakaganansya ba',
          commissions: 'Ang commission sa app mikunhod sa benta',
          none: 'Wala niini',
        },
      },
      worst: { q: 'Hain niini ang labing mahal para nimo?' },
      cost: {
        q: 'Mga pila ang nagasto nimo niini sa miaging bulan?',
        o: {
          under_500: 'Ubos sa ₱500',
          from_500: '₱500-2,000',
          from_2001: '₱2,001-5,000',
          over_5000: 'Labaw sa ₱5,000',
          time: 'Kasagaran oras, dili kwarta',
          not_sure: 'Dili sigurado',
        },
      },
      channels: {
        q: 'Asa ka karon nagbaligya o nagdumala sa imong negosyo?',
        o: {
          store_only: 'Sa tindahan ra',
          facebook: 'Facebook o Messenger',
          grab: 'Grab',
          foodpanda: 'foodpanda',
          marketplace: 'Shopee, Lazada o TikTok',
          peddlr: 'Peddlr',
          loyverse: 'Loyverse',
          other_app: 'Laing app',
        },
      },
      appSpend: {
        q: 'Pila imong bayad sa mga business app matag bulan?',
        note: 'Wala pay labot ang commission.',
        o: {
          zero: '₱0',
          up_to_199: '₱1-199',
          from_200: '₱200-599',
          from_600: '₱600 o labaw pa',
          not_sure: 'Dili sigurado',
        },
      },
      restock: {
        q: 'Giunsa nimo kasagaran pag-restock?',
        o: {
          supplier_delivers: 'Ang supplier ang mohatod',
          agent: 'Moanhi ang agent',
          market: 'Moadto ko sa merkado o wholesaler',
          online: 'Mag-order ko online',
          other: 'Uban pa',
        },
      },
    },
    last: {
      fixFirst: 'Naa pa bay lain nga angay namong ayuhon una?',
      optional: 'Opsyonal',
      contact:
        'Mahimo ko ninyong kontakon para sa 15 ka minuto nga istorya bahin sa akong mga tubag.',
      finish: 'Human na',
    },
    customerSetLink: 'Tubaga pud ang mga pangutana para sa customer',
  },

  me: {
    customer: {
      heading: 'Sulod na ka, {{name}}.',
      next: 'Mag-text mi nimo inig abli sa eBalangay sa {{barangay}}. Log in gamit kini nga numero.',
      count:
        '{{count}} ka tawo sa {{barangay}} ang ning-apil na. Una mi moabli kung asa ang pinakadaghang nag-sign up.',
      share: 'Dapita imong mga silingan',
    },
    business: {
      heading: 'Naa na sa lista ang {{business}}.',
      next: 'Mag-text mi nimo sa dili pa moabli aron matabangan ka sa pag-set up sa imong tindahan. Log in gamit kini nga numero.',
      count: '{{count}} ka customer sa {{barangay}} ang naghulat.',
      share: 'Dapita imong mga suki',
    },
    nextCitywide: 'Mag-text mi nimo inig abli sa eBalangay. Log in gamit kini nga numero.',
    earlyBird: 'Early bird no. {{n}}',
    foundingMerchant: 'Founding merchant no. {{n}}',
    shareText:
      'Nag-reserve ko sa akong eBalangay account. Bag-o kini nga app para mag-order sa mga lokal nga tindahan sa Butuan. Apil aron una moabli ang atong barangay: {{link}}',
    shareTextCitywide:
      'Nag-reserve ko sa akong eBalangay account. Bag-o kini nga app para mag-order sa mga lokal nga tindahan sa Butuan. I-reserve pud imo: {{link}}',
    shareFacebook: 'I-share sa Facebook',
    copyLink: 'Kopyaha ang link',
    copied: 'Nakopya na ang link.',
    number: 'Imong numero',
    edit: 'Usba akong mga detalye',
    save: 'I-save',
    cancel: 'Kanselahon',
    saved: 'Na-save na.',
    questions: 'Tubaga ang mga pangutana',
    finishQuestions: 'Humana ang mga pangutana',
    news: 'Balita ug offers sa eBalangay',
    newsOn: 'On',
    newsOff: 'Off',
    newsStop: 'Hunonga ang balita',
    newsStart: 'Padad-i ko og balita',
    delete: 'Papasa akong account',
    deleteConfirmTitle: 'Papason ang imong account?',
    deleteConfirmBody:
      'Matangtang niini imong mga detalye, imong mga tubag ug imong sign-in. Dili na mabalik imong early bird number.',
    deleteConfirm: 'Papasa akong account',
    deleted: 'Napapas na imong account.',
    logout: 'Log out',
  },

  login: {
    heading: 'Log in gamit imong numero',
    button: 'Ipadala akong code',
    notRegistered: 'Wala pa kini nga numero sa lista.',
  },

  sms: {
    code: 'eBalangay: Ang imong code kay {{code}}. Mo-expire kini sulod sa 5 ka minuto. Ayaw gyud ipakita kini nga code bisan kinsa.',
    opening:
      'eBalangay: Hi {{name}}, abli na mi sa {{barangay}}! Kuhaa ang eBalangay app ug log in gamit kini nga numero.',
  },
};
