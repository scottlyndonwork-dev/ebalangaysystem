import { merchantFil } from './merchant/fil.js';
import type { Resources } from '../types.js';

// TODO(native-review): whole file is a non-native draft. Strings marked TODO are uncertain or
// still in English and need a Filipino speaker before launch.
export const fil: Resources = {
  common: {
    appName: 'eBalangay',
    tagline: 'Need mo? eBalangay mo.',
    // TODO(native-review)
    /** Printed on the PDF that goes with a wholesale order. */
    deliveryReceipt: {
      title: 'Resibo ng delivery',
      order: 'Order: {{code}}',
      date: 'Petsa ng order: {{date}}',
      deliverOn: 'I-deliver sa: {{date}}',
      deliverTo: 'Ihahatid kay',
      quantity: 'Dami',
      item: 'Item',
      unitPrice: 'Presyo bawat isa',
      amount: 'Halaga',
      subtotal: 'Mga item',
      discount: 'Discount',
      delivery: 'Delivery fee',
      other: 'Iba pang bayarin at credit',
      total: 'Kabuuan',
      collect: 'Sisingilin sa delivery',
      currency: 'Lahat ng halaga ay nasa piso ng Pilipinas (PHP).',
      received: 'Natanggap ang mga item sa itaas nang kumpleto at maayos.',
      receivedBy: 'Tinanggap ni (pangalan at pirma)',
      dateReceived: 'Petsa ng pagtanggap',
      notInvoice: 'Hindi ito opisyal na resibo o sales invoice.',
      page: 'Pahina {{page}} ng {{pages}}',
    },
    statement: {
      title: 'Settlement statement',
      period: 'Panahon: {{from}} hanggang {{to}}',
      number: 'Statement no. {{id}}',
      currency: 'Lahat ng halaga ay nasa piso ng Pilipinas (PHP).',
      orders: 'Mga order',
      gross: 'Benta ng items',
      commission: 'Komisyon',
      fees: 'Mga bayarin',
      adjustments: 'Mga discount at iba pang adjustment',
      refunds: 'Mga refund',
      protection: 'Mga credit mula sa Cancellation Protection',
      net: 'Netong babayaran',
      order: 'Order',
      date: 'Petsa',
      salesColumn: 'Benta',
      adjustmentsColumn: 'Adjustment',
      netColumn: 'Neto',
      other: 'Iba pa',
      page: 'Pahina {{page}} ng {{pages}}',
    },
    invoice: {
      title: 'Invoice',
      issuer: 'eBalangay, Butuan City, Philippines',
      billTo: 'Sinisingil kay',
      number: 'Invoice no. {{number}}',
      issued: 'Inilabas: {{date}}',
      due: 'Takdang bayad: {{date}}',
      paid: 'Nabayaran: {{date}}',
      void: 'Kinansela',
      currency: 'Lahat ng halaga ay nasa Philippine pesos (PHP).',
      plan: 'Plan: {{plan}}',
      period: '({{from}} hanggang {{to}})',
      total: 'Kabuuan',
      chargedFromBalance: 'Kinuha sa balanse ng iyong tindahan sa eBalangay.',
      notOfficialReceipt: 'Hindi ito opisyal na resibo.',
      page: 'Pahina {{page}} ng {{pages}}',
    }, // TODO(native-review)
    analyticsReport: {
      title: 'Sales analytics',
      period: 'Panahon: {{from}} hanggang {{to}}',
      compared: 'Ikinumpara sa: {{from}} hanggang {{to}}',
      currency: 'Lahat ng halaga ay nasa Philippine pesos (PHP).',
      metric: 'Sukatan',
      current: 'Ngayong panahon',
      previous: 'Nakaraang panahon',
      revenue: 'Benta ng item',
      orders: 'Mga order',
      delivered: 'Naihatid',
      cancelled: 'Kinansela o pumalya',
      averageOrder: 'Karaniwang order',
      cancellationRate: 'Rate ng pagkansela',
      wholesaleRevenue: 'Benta ng wholesale',
      newCustomers: 'Mga bagong customer',
      returningCustomers: 'Mga bumabalik na customer',
      averagePrep: 'Karaniwang paghahanda (minuto)',
      bucket: 'Simula ng panahon',
      topByRevenue: 'Pinakamabentang produkto',
      quantity: 'Dami',
      promo: 'Promo',
      kind: 'Uri',
      discountGiven: 'Ibinigay na diskwento',
      kinds: { discount: 'Diskwento', voucher: 'Voucher', flash_sale: 'Flash sale' },
      page: 'Pahina {{page}} ng {{pages}}',
    },
    actions: {
      ok: 'OK',
      cancel: 'Kanselahin',
      save: 'I-save',
      retry: 'Subukan ulit',
      back: 'Bumalik',
      next: 'Susunod',
      done: 'Tapos na',
      edit: 'I-edit',
      delete: 'Burahin',
      close: 'Isara',
      confirm: 'Kumpirmahin',
      search: 'Maghanap',
      seeAll: 'Tingnan lahat',
      update: 'I-update ngayon',
    },
    state: {
      loading: 'Naglo-load…',
      empty: 'Wala pang laman dito.',
      offline: 'Offline ka. Maaaring luma na ang ilang impormasyon.',
      reconnecting: 'Kumokonekta ulit…',
      error: 'Nagkaproblema.',
    },
    money: {
      subtotal: 'Subtotal',
      deliveryFee: 'Bayad sa delivery',
      serviceFee: 'Service fee',
      discount: 'Diskwento',
      tip: 'Tip sa rider',
      total: 'Kabuuan',
      free: 'Libre',
    },
    time: {
      minutes_one: '{{count}} minuto',
      minutes_other: '{{count}} minuto',
      openNow: 'Bukas ngayon',
      closed: 'Sarado',
      opensAt: 'Magbubukas ng {{time}}',
    },
    quantity: 'Dami',
    ratingCount_one: '{{count}} rating',
    ratingCount_other: '{{count}} rating',
    forceUpdate: {
      title: 'Kailangang mag-update',
      body: 'May bagong bersyon ng eBalangay. Paki-update para magpatuloy.',
    },
  },
  auth: {
    phoneTitle: 'Ilagay ang iyong mobile number',
    phoneHint: 'Magte-text kami ng 6-digit na code.',
    phoneLabel: 'Mobile number',
    sendCode: 'Ipadala ang code',
    otpTitle: 'Ilagay ang code',
    otpHint: 'Nagpadala kami ng code sa {{phone}}.',
    otpLabel: '6-digit na code',
    resendIn: 'Ipadala ulit sa loob ng {{seconds}}s',
    resend: 'Ipadala ulit ang code',
    verify: 'I-verify',
    signOut: 'Mag-sign out',
    sessionExpired: 'Nag-expire ang session mo. Mag-sign in ulit.',
  },
  orders: {
    status: {
      pending_payment: 'Hinihintay ang bayad',
      placed: 'Naipadala ang order',
      confirmed: 'Kinumpirma ng tindahan',
      preparing: 'Inihahanda',
      ready: 'Handa nang kunin',
      rider_assigned: 'May rider na',
      rider_at_merchant: 'Nasa tindahan na ang rider',
      picked_up: 'Nakuha na',
      on_the_way: 'Papunta na',
      rider_nearby: 'Malapit na ang rider',
      delivered: 'Naihatid na',
      cancelled: 'Kinansela',
      failed: 'Hindi natuloy',
    },
    paymentMethod: {
      gcash: 'GCash',
      maya: 'Maya',
      card: 'Card',
      bancnet: 'BancNet',
      cod: 'Bayad sa pagdating',
      wallet: 'eBalangay wallet',
      points: 'Points',
    },
    prep: {
      being_packed: 'Iniimpake',
      almost_ready: 'Malapit nang matapos',
      rider_called: 'Tinawag na ang rider',
    },
    actions: {
      accept: 'Tanggapin',
      reject: 'Tanggihan',
      markPreparing: 'Simulan ihanda',
      markReady: 'Markahang handa',
      cancel: 'Kanselahin ang order',
      track: 'I-track ang order',
      reorder: 'Umorder ulit',
      contactRider: 'I-message ang rider',
      contactStore: 'I-message ang tindahan',
    },
    orderCode: 'Order {{code}}',
    eta: 'Darating sa loob ng mga {{minutes}} minuto',
    itemCount_one: '{{count}} item',
    itemCount_other: '{{count}} item',
    cancelReason: 'Dahilan ng pagkansela',
    history: 'Kasaysayan ng order',
    empty: 'Wala ka pang order.',
  },
  catalog: {
    addToCart: 'Idagdag sa cart',
    outOfStock: 'Ubos na',
    unavailable: 'Hindi available',
    required: 'Kailangan',
    optional: 'Opsyonal',
    chooseUpTo_one: 'Pumili ng hanggang {{count}}',
    chooseUpTo_other: 'Pumili ng hanggang {{count}}',
    specialInstructions: 'Espesyal na bilin',
    searchPlaceholder: 'Maghanap ng tindahan at item',
    categories: 'Mga kategorya',
    noResults: 'Walang resulta para sa "{{query}}".',
  },
  errors: {
    VALIDATION_FAILED: 'May kulang o maling detalye.',
    UNAUTHENTICATED: 'Mag-sign in muna para magpatuloy.',
    TOKEN_EXPIRED: 'Nag-expire ang session mo. Mag-sign in ulit.',
    FORBIDDEN: 'Wala kang access dito.',
    NOT_FOUND: 'Hindi namin mahanap ang hinahanap mo.',
    CONFLICT: 'May ibang nagbago nito. Paki-refresh at subukan ulit.',
    INVALID_TRANSITION: 'Hindi na puwedeng i-update ang order sa ganitong paraan.', // TODO(native-review)
    IDEMPOTENCY_CONFLICT: 'Pinoproseso na ang request na ito.',
    OFFER_UNAVAILABLE: 'Hindi na available ang job na ito.', // TODO(native-review)
    RIDER_ON_DELIVERY: 'Tapusin muna ang kasalukuyang delivery.', // TODO(native-review)
    OTP_INVALID: 'Mali ang code.',
    OTP_EXPIRED: 'Nag-expire na ang code. Humingi ng bago.',
    STORE_CLOSED: 'Sarado ang tindahan ngayon.',
    OUT_OF_STOCK: 'Ubos na ang ilang item.',
    OUT_OF_DELIVERY_ZONE: 'Hindi pa kami nagde-deliver sa address na ito.',
    VOUCHER_INVALID: 'Hindi magagamit ang voucher na ito.',
    INSUFFICIENT_BALANCE: 'Kulang ang balance sa wallet.',
    PAYMENT_FAILED: 'Hindi natuloy ang bayad. Subukan ulit.',
    COD_UNAVAILABLE: 'Hindi puwede ang cash on delivery para sa order na ito.', // TODO(native-review)
    RATE_LIMITED: 'Masyadong maraming subok. Maghintay sandali at subukan ulit.',
    UPGRADE_REQUIRED: 'Paki-update ang app para magpatuloy.',
    SERVICE_UNAVAILABLE: 'Pansamantalang hindi available. Subukan ulit mamaya.',
    INTERNAL: 'Nagkaproblema sa aming system. Pakisubukan ulit.',
    NETWORK: 'Walang internet. Tingnan ang koneksyon at subukan ulit.',
  },
  notifications: {
    orderConfirmed: {
      title: 'Kumpirmado ang order',
      body: 'Inihahanda na ng {{store}} ang order mo.',
    },
    orderPickedUp: { title: 'Papunta na', body: 'Nakuha na ng rider ang order mo.' },
    riderNearby: {
      title: 'Malapit na ang rider',
      body: 'Malapit na ang order mo.',
      sms: 'eBalangay: Malapit na ang rider mo dala ang order {{code}}.', // TODO(native-review)
    },
    orderDelivered: {
      title: 'Naihatid na',
      body: 'Enjoy! I-tap para i-rate ang order mo.',
      sms: 'eBalangay: Naihatid na ang order {{code}}. Salamat!', // TODO(native-review)
    },
    codReminder: {
      title: 'Ihanda ang bayad',
      body: 'Papunta na ang rider dala ang order {{code}}. Pakihanda ang {{amount}} na cash.', // TODO(native-review)
      sms: 'eBalangay: Papunta na ang rider dala ang order {{code}}. Pakihanda ang {{amount}} na cash.', // TODO(native-review)
    },
    orderCancelled: { title: 'Kinansela ang order', body: 'Kinansela ang order {{code}}.' },
    newOrder: { title: 'Bagong order', body: 'Order {{code}}: {{count}} item.' },
    scheduledRelease: {
      title: 'Simulan ang paghahanda',
      body: 'Ang scheduled order {{code}} ay para sa {{time}}.',
    }, // TODO(native-review)
    scheduledUnconfirmed: {
      title: 'Naghihintay ang scheduled order',
      body: 'Tanggapin ang scheduled order {{code}} (para sa {{time}}) o makakansela ito.', // TODO(native-review)
    },
    subscriptionPlaced: {
      title: 'Na-order na ang paulit-ulit na order',
      body: 'Naka-schedule ang paulit-ulit mong order mula sa {{store}} sa {{time}}.', // TODO(native-review)
    },
    subscriptionSkipped: {
      title: 'Nilaktawan ang paulit-ulit na order',
      body: 'Hindi namin na-order ang paulit-ulit mong order mula sa {{store}} ngayon. Susunod: {{time}}.', // TODO(native-review)
    },
    verifiedBadgeGranted: {
      title: 'Verified ka na',
      body: 'Nakuha ng {{store}} ang Verified badge dahil sa mahusay na serbisyo. Ituloy lang!', // TODO(native-review)
    },
    verifiedBadgeRevoked: {
      title: 'Inalis ang Verified badge',
      body: 'Hindi na naaabot ng {{store}} ang mga kailangan para sa Verified badge. Susuriin ulit tuwing Lunes.', // TODO(native-review)
    },
    helmetSelfieReminder: {
      title: 'Kailangan ang helmet check',
      body: 'Kumuha ng helmet selfie sa app para patuloy kang makatanggap ng jobs. Ikaw ay ise-set na offline sa loob ng {{minutes}} minuto.', // TODO(native-review)
    },
    safetyAutoOffline: {
      title: 'Offline ka na',
      body: 'Walang helmet selfie kaya ikaw ay na-set na offline. Kumuha ng selfie para makapag-online ulit.', // TODO(native-review)
    },
    replacementProposed: {
      title: 'Kapalit na item',
      body: 'Iminumungkahi ng {{store}} ang {{item}} bilang kapalit. I-tap para tanggapin o tanggihan.',
    },
    chatMessage: { title: 'Bagong mensahe', body: '{{from}}: {{text}}' },
    jobOffer: { title: 'Bagong delivery', body: 'Pickup sa {{store}}. Kita: {{fee}}.' }, // TODO(native-review)
    // TODO(native-review): 2D dispatch strings below
    jobOfferBatch: {
      title: 'Bagong batch na delivery',
      body: '{{count}} order. Unang pickup sa {{store}}. Kita: {{fee}}.',
    },
    jobCancelled: {
      title: 'Binawi ang job',
      body: 'Hindi na available ang delivery job mula sa {{store}}.',
    },
    deliveryCode: {
      title: 'Iyong delivery code',
      body: 'Ibigay ang code na {{otp}} sa rider kapag natanggap mo na ang order {{code}}.',
      sms: 'eBalangay: Ang delivery code mo para sa order {{code}} ay {{otp}}. Ibigay lang ito sa rider kapag natanggap mo na ang order.',
    },
    deliveryDelayed: {
      title: 'Naantala ang delivery',
      body: 'May naiulat na antala ang rider sa order {{code}}. Darating bandang {{time}}.',
    },
    areYouOk: {
      title: 'Okay ka lang ba?',
      body: 'Hindi ka gumagalaw nang {{minutes}} minuto. I-tap para sabihing okay ka.',
    },
    refundSent: {
      title: 'Naipadala na ang refund',
      body: 'Ibinalik namin ang {{amount}} para sa order {{code}}. Reference: {{reference}}.', // TODO(native-review)
    },
    refundToWallet: {
      title: 'Nasa wallet mo na ang refund',
      body: 'Ang {{amount}} para sa order {{code}} ay nasa eBalangay wallet mo na.', // TODO(native-review)
    },
    payoutPaid: {
      title: 'Naipadala na ang cashout',
      body: 'Naipadala ang {{amount}} sa {{destination}}. Reference: {{reference}}.', // TODO(native-review)
    },
    payoutFailed: {
      title: 'Hindi naipadala ang cashout',
      body: 'Hindi naipadala ang cashout mo na {{amount}}: {{reason}}. Naibalik na ang pera sa wallet mo.', // TODO(native-review)
    },
    payoutAccountAdded: {
      title: 'Bagong payout account',
      body: 'Naidagdag ang {{destination}} sa account mo. Kung hindi ikaw ito, kontakin agad ang support.', // TODO(native-review)
    },
    settlementPaid: {
      title: 'Naipadala na ang settlement',
      body: 'Naipadala ang {{amount}} para sa {{store}} sa {{destination}}. Reference: {{reference}}.', // TODO(native-review)
    },
    settlementFailed: {
      title: 'Hindi naipadala ang settlement',
      body: 'Hindi naipadala ang settlement na {{amount}} para sa {{store}}: {{reason}}. Tingnan ang payout account mo.', // TODO(native-review)
    },
    planPastDue: {
      title: 'Hindi nabayaran ang plan fee',
      body: 'Hindi nabayaran mula sa iyong balanse ang invoice {{number}} na {{amount}} para sa {{store}}. Susubukan namin ulit habang may benta.', // TODO(native-review)
    },
    storePayoutAccountAdded: {
      title: 'Bagong payout account',
      body: 'Naidagdag ang {{destination}} sa {{store}}. Kung hindi ikaw ito, kontakin agad ang support.', // TODO(native-review)
    },
    codRemittanceConfirmed: {
      title: 'Kumpirmado ang remittance',
      body: 'Nakumpirma ang COD remittance mo na {{amount}}.',
    },
    failedDeliveryPaid: {
      title: 'Bayad sa hindi natuloy na delivery',
      body: 'Kumita ka ng {{amount}} para sa order {{code}} kahit hindi ito naihatid.', // TODO(native-review)
    },
    failedDeliveryDeclined: {
      title: 'Walang bayad sa hindi natuloy na delivery',
      body: 'Na-review ang order {{code}} at hindi ito babayaran: {{reason}}.', // TODO(native-review)
    },
    storeFailedDeliveryPaid: {
      title: 'Bayad sa order na hindi naihatid',
      body: 'Naidagdag ang {{amount}} sa balanse mo para sa order {{code}} na hindi naihatid.', // TODO(native-review)
    },
    // TODO(native-review): 2F-A review, ticket and COD strings
    newReview: {
      title: 'Bagong review',
      body: 'Nakakuha ng {{rating}} star ang order {{code}}. I-tap para basahin at sagutin.',
    },
    reviewReply: {
      title: 'Sumagot ang {{store}} sa review mo',
      body: '{{text}}',
    },
    ticketReply: {
      title: 'Sagot mula sa support',
      body: 'Ticket {{code}}: {{text}}',
    },
    ticketResolved: {
      title: 'Naresolba ang ticket',
      body: 'Minarkahang naresolba ang ticket {{code}}. Sumagot dito kung kailangan mo pa ng tulong.',
    },
    codBlocked: {
      title: 'Naka-pause ang cash on delivery',
      body: 'Ilang order mo ang hindi naihatid, kaya naka-pause ang cash on delivery. Kontakin ang support para maibalik ito.',
    },
    codUnblocked: {
      title: 'Puwede na ulit ang cash on delivery',
      body: 'Puwede ka na ulit magbayad ng cash on delivery. Maghanda kapag dumating ang rider.',
    },
    followerMessage: {
      title: '{{store}}: {{title}}',
      body: '{{body}}',
    },
    storyPosted: {
      title: '{{store}}',
      body: 'May bagong story! Panoorin bago mawala sa loob ng 24 oras.',
    },
    referralPoints: {
      title: 'Salamat sa pag-imbita',
      body: 'Nakakuha ka ng {{points}} points mula sa referral. Gamitin ito sa susunod mong order.',
    },
    referralCash: {
      title: 'Referral bonus',
      body: 'Nadagdag ang {{amount}} sa balance mo para sa referral. Salamat!',
    },
    codRemittanceRejected: {
      title: 'Hindi nakumpirma ang remittance',
      body: 'Hindi nakumpirma ang COD remittance mo na {{amount}}: {{reason}}.',
    },
    staffInvite: {
      sms: 'Idinagdag ka sa {{store}} sa eBalangay. Mag-sign in sa eBalangay Merchant app gamit ang numerong ito.', // TODO(native-review)
    },
  },
  merchant: merchantFil,
};
