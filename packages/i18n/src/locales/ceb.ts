import { merchantCeb } from './merchant/ceb.js';
import type { Resources } from '../types.js';

// TODO(native-review): whole file is a non-native Cebuano/Bisaya draft. Strings marked TODO are
// uncertain or still in English and need a Butuan/Caraga Bisaya speaker before launch.
export const ceb: Resources = {
  common: {
    appName: 'eBalangay',
    tagline: 'Need mo? eBalangay mo.',
    // TODO(native-review)
    /** Printed on the PDF that goes with a wholesale order. */
    deliveryReceipt: {
      title: 'Resibo sa delivery',
      order: 'Order: {{code}}',
      date: 'Petsa sa order: {{date}}',
      deliverOn: 'I-deliver sa: {{date}}',
      deliverTo: 'Ihatod kang',
      quantity: 'Gidaghanon',
      item: 'Item',
      unitPrice: 'Presyo matag usa',
      amount: 'Kantidad',
      subtotal: 'Mga item',
      discount: 'Discount',
      delivery: 'Delivery fee',
      other: 'Uban pang bayronon ug credit',
      total: 'Kinatibuk-an',
      collect: 'Singlon sa delivery',
      currency: 'Tanang kantidad kay piso sa Pilipinas (PHP).',
      received: 'Nadawat ang mga item sa ibabaw nga kompleto ug maayo ang kahimtang.',
      receivedBy: 'Gidawat ni (ngalan ug pirma)',
      dateReceived: 'Petsa sa pagdawat',
      notInvoice: 'Dili kini opisyal nga resibo o sales invoice.',
      page: 'Panid {{page}} sa {{pages}}',
    },
    statement: {
      title: 'Settlement statement',
      period: 'Panahon: {{from}} hangtod {{to}}',
      number: 'Statement no. {{id}}',
      currency: 'Tanang kantidad kay piso sa Pilipinas (PHP).',
      orders: 'Mga order',
      gross: 'Halin sa items',
      commission: 'Komisyon',
      fees: 'Mga bayronon',
      adjustments: 'Mga discount ug uban pang adjustment',
      refunds: 'Mga refund',
      protection: 'Mga credit gikan sa Cancellation Protection',
      net: 'Netong bayran',
      order: 'Order',
      date: 'Petsa',
      salesColumn: 'Halin',
      adjustmentsColumn: 'Adjustment',
      netColumn: 'Neto',
      other: 'Uban pa',
      page: 'Panid {{page}} sa {{pages}}',
    },
    invoice: {
      title: 'Invoice',
      issuer: 'eBalangay, Butuan City, Philippines',
      billTo: 'Gisingil kang',
      number: 'Invoice no. {{number}}',
      issued: 'Gi-isyu: {{date}}',
      due: 'Bayran sa: {{date}}',
      paid: 'Nabayran: {{date}}',
      void: 'Gikansela',
      currency: 'Ang tanan nga kantidad naa sa Philippine pesos (PHP).',
      plan: 'Plan: {{plan}}',
      period: '({{from}} hangtod {{to}})',
      total: 'Total',
      chargedFromBalance: 'Gikuha sa balanse sa imong tindahan sa eBalangay.',
      notOfficialReceipt: 'Dili kini opisyal nga resibo.',
      page: 'Panid {{page}} sa {{pages}}',
    }, // TODO(native-review)
    analyticsReport: {
      title: 'Sales analytics',
      period: 'Panahon: {{from}} hangtod {{to}}',
      compared: 'Gitandi sa: {{from}} hangtod {{to}}',
      currency: 'Ang tanang kantidad naa sa Philippine pesos (PHP).',
      metric: 'Sukod',
      current: 'Karong panahon',
      previous: 'Miaging panahon',
      revenue: 'Halin sa item',
      orders: 'Mga order',
      delivered: 'Na-deliver',
      cancelled: 'Gikansela o napakyas',
      averageOrder: 'Kasagarang order',
      cancellationRate: 'Rate sa pagkansela',
      wholesaleRevenue: 'Halin sa wholesale',
      newCustomers: 'Bag-ong customer',
      returningCustomers: 'Mibalik nga customer',
      averagePrep: 'Kasagarang pag-andam (minuto)',
      bucket: 'Sugod sa panahon',
      topByRevenue: 'Labing mabaligyang produkto',
      quantity: 'Gidaghanon',
      promo: 'Promo',
      kind: 'Klase',
      discountGiven: 'Gihatag nga diskwento',
      kinds: { discount: 'Diskwento', voucher: 'Voucher', flash_sale: 'Flash sale' },
      page: 'Panid {{page}} sa {{pages}}',
    },
    actions: {
      ok: 'OK',
      cancel: 'Kanselahon',
      save: 'I-save',
      retry: 'Sulayi pag-usab',
      back: 'Balik',
      next: 'Sunod',
      done: 'Human na',
      edit: 'I-edit',
      delete: 'Papasa',
      close: 'Sirad-i',
      confirm: 'Kumpirmaha',
      search: 'Pangita',
      seeAll: 'Tan-awa tanan',
      update: 'I-update karon',
    },
    state: {
      loading: 'Nag-load…',
      empty: 'Wala pay sulod diri.',
      offline: 'Offline ka. Basin daan na ang ubang impormasyon.',
      reconnecting: 'Nag-konektar pag-usab…', // TODO(native-review)
      error: 'Naay problema.',
    },
    money: {
      subtotal: 'Subtotal',
      deliveryFee: 'Bayad sa delivery',
      serviceFee: 'Service fee',
      discount: 'Diskwento',
      tip: 'Tip sa rider',
      total: 'Kinatibuk-an',
      free: 'Libre',
    },
    time: {
      minutes_one: '{{count}} minuto',
      minutes_other: '{{count}} minuto',
      openNow: 'Abli karon',
      closed: 'Sirado',
      opensAt: 'Moabli sa {{time}}',
    },
    quantity: 'Gidaghanon',
    ratingCount_one: '{{count}} rating',
    ratingCount_other: '{{count}} ka rating',
    forceUpdate: {
      title: 'Kinahanglan mag-update',
      body: 'Naay bag-ong bersyon sa eBalangay. Palihug i-update aron makapadayon.',
    },
  },
  auth: {
    phoneTitle: 'Ibutang ang imong mobile number',
    phoneHint: 'Mo-text mi og 6-digit nga code.',
    phoneLabel: 'Mobile number',
    sendCode: 'Ipadala ang code',
    otpTitle: 'Ibutang ang code',
    otpHint: 'Nagpadala mi og code sa {{phone}}.',
    otpLabel: '6-digit nga code',
    resendIn: 'Ipadala pag-usab sulod sa {{seconds}}s',
    resend: 'Ipadala pag-usab ang code',
    verify: 'I-verify',
    signOut: 'Mag-sign out',
    sessionExpired: 'Na-expire ang imong session. Palihug pag-sign in pag-usab.',
  },
  orders: {
    status: {
      pending_payment: 'Naghulat sa bayad',
      placed: 'Na-order na',
      confirmed: 'Gikumpirma sa tindahan',
      preparing: 'Giandam',
      ready: 'Andam na kuhaon',
      rider_assigned: 'Naa nay rider',
      rider_at_merchant: 'Naa na sa tindahan ang rider',
      picked_up: 'Nakuha na',
      on_the_way: 'Padulong na',
      rider_nearby: 'Duol na ang rider',
      delivered: 'Nahatod na',
      cancelled: 'Gikansela',
      failed: 'Wala madayon',
    },
    paymentMethod: {
      gcash: 'GCash',
      maya: 'Maya',
      card: 'Card',
      bancnet: 'BancNet',
      cod: 'Bayad inig abot',
      wallet: 'eBalangay wallet',
      points: 'Points',
    },
    prep: {
      being_packed: 'Giputos',
      almost_ready: 'Hapit na mahuman',
      rider_called: 'Gitawag na ang rider',
    },
    actions: {
      accept: 'Dawata',
      reject: 'Isalikway', // TODO(native-review)
      markPreparing: 'Sugdi pag-andam',
      markReady: 'Markahi nga andam',
      cancel: 'Kanselahon ang order',
      track: 'I-track ang order',
      reorder: 'Order pag-usab',
      contactRider: 'I-message ang rider',
      contactStore: 'I-message ang tindahan',
    },
    orderCode: 'Order {{code}}',
    eta: 'Moabot sulod sa mga {{minutes}} minuto',
    itemCount_one: '{{count}} item',
    itemCount_other: '{{count}} ka item',
    cancelReason: 'Rason sa pagkansela',
    history: 'Kasaysayan sa order',
    empty: 'Wala pa kay order.',
  },
  catalog: {
    addToCart: 'Idugang sa cart',
    outOfStock: 'Hurot na',
    unavailable: 'Dili available',
    required: 'Kinahanglan',
    optional: 'Opsyonal',
    chooseUpTo_one: 'Pili hangtod {{count}}',
    chooseUpTo_other: 'Pili hangtod {{count}}',
    specialInstructions: 'Espesyal nga bilin', // TODO(native-review)
    searchPlaceholder: 'Pangita og tindahan ug item',
    categories: 'Mga kategorya',
    noResults: 'Walay resulta para sa "{{query}}".',
  },
  errors: {
    VALIDATION_FAILED: 'Naay kulang o sayop nga detalye.',
    UNAUTHENTICATED: 'Palihug pag-sign in aron makapadayon.',
    TOKEN_EXPIRED: 'Na-expire ang imong session. Palihug pag-sign in pag-usab.',
    FORBIDDEN: 'Wala kay access ani.',
    NOT_FOUND: 'Wala namo makit-i ang imong gipangita.',
    CONFLICT: 'Naay laing nag-usab ani. Palihug i-refresh ug sulayi pag-usab.',
    INVALID_TRANSITION: 'Dili na ma-update ang order sa ingon ani nga paagi.', // TODO(native-review)
    IDEMPOTENCY_CONFLICT: 'Gi-proseso na kini nga request.',
    OFFER_UNAVAILABLE: 'Dili na available kining job.', // TODO(native-review)
    RIDER_ON_DELIVERY: 'Humana una ang imong delivery karon.', // TODO(native-review)
    OTP_INVALID: 'Sayop ang code.',
    OTP_EXPIRED: 'Na-expire na ang code. Pangayo og bag-o.',
    STORE_CLOSED: 'Sirado ang tindahan karon.',
    OUT_OF_STOCK: 'Hurot na ang pipila ka item.',
    OUT_OF_DELIVERY_ZONE: 'Wala pa mi nag-deliver niini nga address.',
    VOUCHER_INVALID: 'Dili magamit kini nga voucher.',
    INSUFFICIENT_BALANCE: 'Kulang ang balance sa wallet.',
    PAYMENT_FAILED: 'Wala molampos ang bayad. Sulayi pag-usab.',
    COD_UNAVAILABLE: 'Dili pwede ang cash on delivery para niining order.', // TODO(native-review)
    RATE_LIMITED: 'Daghan kaayo nga pagsulay. Paghulat kadiyot ug sulayi pag-usab.',
    UPGRADE_REQUIRED: 'Palihug i-update ang app aron makapadayon.',
    SERVICE_UNAVAILABLE: 'Temporaryong dili available. Sulayi pag-usab unya.',
    INTERNAL: 'Naay problema sa among sistema. Palihug sulayi pag-usab.',
    NETWORK: 'Walay internet. Susiha ang koneksyon ug sulayi pag-usab.',
  },
  notifications: {
    orderConfirmed: {
      title: 'Kumpirmado ang order',
      body: 'Giandam na sa {{store}} ang imong order.',
    },
    orderPickedUp: { title: 'Padulong na', body: 'Nakuha na sa rider ang imong order.' },
    riderNearby: {
      title: 'Duol na ang rider',
      body: 'Hapit na moabot ang imong order.',
      sms: 'eBalangay: Duol na ang imong rider dala ang order {{code}}.', // TODO(native-review)
    },
    orderDelivered: {
      title: 'Nahatod na',
      body: 'Enjoy! I-tap aron i-rate ang imong order.',
      sms: 'eBalangay: Nahatod na ang order {{code}}. Salamat!', // TODO(native-review)
    },
    codReminder: {
      title: 'Andama ang bayad',
      body: 'Padulong na ang rider dala ang order {{code}}. Palihug andama ang {{amount}} nga cash.', // TODO(native-review)
      sms: 'eBalangay: Padulong na ang rider dala ang order {{code}}. Palihug andama ang {{amount}} nga cash.', // TODO(native-review)
    },
    orderCancelled: { title: 'Gikansela ang order', body: 'Gikansela ang order {{code}}.' },
    newOrder: { title: 'Bag-ong order', body: 'Order {{code}}: {{count}} ka item.' },
    scheduledRelease: {
      title: 'Sugdi na ang pag-andam',
      body: 'Ang scheduled order {{code}} para sa {{time}}.',
    }, // TODO(native-review)
    scheduledUnconfirmed: {
      title: 'Naghulat ang scheduled order',
      body: 'Dawata ang scheduled order {{code}} (para sa {{time}}) kay kon dili, kanselahon kini.', // TODO(native-review)
    },
    subscriptionPlaced: {
      title: 'Na-order na ang balik-balik nga order',
      body: 'Naka-schedule ang imong balik-balik nga order gikan sa {{store}} sa {{time}}.', // TODO(native-review)
    },
    subscriptionSkipped: {
      title: 'Gilaktawan ang balik-balik nga order',
      body: 'Wala namo ma-order ang imong balik-balik nga order gikan sa {{store}} karon. Sunod: {{time}}.', // TODO(native-review)
    },
    verifiedBadgeGranted: {
      title: 'Verified na ka',
      body: 'Nakuha sa {{store}} ang Verified badge tungod sa maayong serbisyo. Padayon!', // TODO(native-review)
    },
    verifiedBadgeRevoked: {
      title: 'Gikuha ang Verified badge',
      body: 'Dili na maabot sa {{store}} ang mga kinahanglan sa Verified badge. Susihon pag-usab matag Lunes.', // TODO(native-review)
    },
    helmetSelfieReminder: {
      title: 'Kinahanglan ang helmet check',
      body: 'Pagkuha og helmet selfie sa app aron makadawat gihapon og jobs. Ma-offline ka sulod sa {{minutes}} ka minuto.', // TODO(native-review)
    },
    safetyAutoOffline: {
      title: 'Offline na ka',
      body: 'Walay helmet selfie busa gi-offline ka. Pagkuha og selfie aron maka-online pag-usab.', // TODO(native-review)
    },
    replacementProposed: {
      title: 'Puli nga item',
      body: 'Gisugyot sa {{store}} ang {{item}} isip puli. I-tap aron dawaton o isalikway.',
    },
    chatMessage: { title: 'Bag-ong mensahe', body: '{{from}}: {{text}}' },
    jobOffer: { title: 'Bag-ong delivery', body: 'Pickup sa {{store}}. Kita: {{fee}}.' }, // TODO(native-review)
    // TODO(native-review): 2D dispatch strings below
    jobOfferBatch: {
      title: 'Bag-ong batch nga delivery',
      body: '{{count}} ka order. Unang pickup sa {{store}}. Kita: {{fee}}.',
    },
    jobCancelled: {
      title: 'Gibawi ang job',
      body: 'Dili na available ang delivery job gikan sa {{store}}.',
    },
    deliveryCode: {
      title: 'Imong delivery code',
      body: 'Ihatag ang code nga {{otp}} sa rider kung nadawat na nimo ang order {{code}}.',
      sms: 'eBalangay: Ang imong delivery code para sa order {{code}} kay {{otp}}. Ihatag lang kini sa rider kung nadawat na nimo ang order.',
    },
    deliveryDelayed: {
      title: 'Nalangan ang delivery',
      body: 'Nag-report ang rider og kalangan sa order {{code}}. Moabot mga {{time}}.',
    },
    areYouOk: {
      title: 'Okay ra ka?',
      body: 'Wala ka naglihok sulod sa {{minutes}} ka minuto. I-tap aron isulti nga okay ra ka.',
    },
    refundSent: {
      title: 'Napadala na ang refund',
      body: 'Among gibalik ang {{amount}} para sa order {{code}}. Reference: {{reference}}.', // TODO(native-review)
    },
    refundToWallet: {
      title: 'Naa na sa imong wallet ang refund',
      body: 'Ang {{amount}} para sa order {{code}} naa na sa imong eBalangay wallet.', // TODO(native-review)
    },
    payoutPaid: {
      title: 'Napadala na ang cashout',
      body: 'Napadala ang {{amount}} sa {{destination}}. Reference: {{reference}}.', // TODO(native-review)
    },
    payoutFailed: {
      title: 'Wala mapadala ang cashout',
      body: 'Wala mapadala ang imong cashout nga {{amount}}: {{reason}}. Nabalik na ang kwarta sa imong wallet.', // TODO(native-review)
    },
    payoutAccountAdded: {
      title: 'Bag-ong payout account',
      body: 'Nadugang ang {{destination}} sa imong account. Kung dili ikaw kini, kontaka dayon ang support.', // TODO(native-review)
    },
    settlementPaid: {
      title: 'Napadala na ang settlement',
      body: 'Napadala ang {{amount}} para sa {{store}} sa {{destination}}. Reference: {{reference}}.', // TODO(native-review)
    },
    settlementFailed: {
      title: 'Wala mapadala ang settlement',
      body: 'Wala mapadala ang settlement nga {{amount}} para sa {{store}}: {{reason}}. Tan-awa ang imong payout account.', // TODO(native-review)
    },
    planPastDue: {
      title: 'Wala nabayri ang plan fee',
      body: 'Wala nabayri gikan sa imong balanse ang invoice {{number}} nga {{amount}} para sa {{store}}. Sulayan namo pag-usab samtang adunay halin.', // TODO(native-review)
    },
    storePayoutAccountAdded: {
      title: 'Bag-ong payout account',
      body: 'Nadugang ang {{destination}} sa {{store}}. Kung dili ikaw kini, kontaka dayon ang support.', // TODO(native-review)
    },
    codRemittanceConfirmed: {
      title: 'Nakumpirma ang remittance',
      body: 'Nakumpirma ang imong COD remittance nga {{amount}}.',
    },
    failedDeliveryPaid: {
      title: 'Bayad sa wala madayon nga delivery',
      body: 'Nakakita ka og {{amount}} para sa order {{code}} bisan wala kini mahatod.', // TODO(native-review)
    },
    failedDeliveryDeclined: {
      title: 'Walay bayad sa wala madayon nga delivery',
      body: 'Na-review ang order {{code}} ug dili kini bayran: {{reason}}.', // TODO(native-review)
    },
    storeFailedDeliveryPaid: {
      title: 'Bayad sa order nga wala mahatod',
      body: 'Nadugang ang {{amount}} sa imong balanse para sa order {{code}} nga wala mahatod.', // TODO(native-review)
    },
    // TODO(native-review): 2F-A review, ticket and COD strings
    newReview: {
      title: 'Bag-ong review',
      body: 'Nakakuha og {{rating}} ka star ang order {{code}}. I-tap aron mabasa ug matubag.',
    },
    reviewReply: {
      title: 'Mitubag ang {{store}} sa imong review',
      body: '{{text}}',
    },
    ticketReply: {
      title: 'Tubag gikan sa support',
      body: 'Ticket {{code}}: {{text}}',
    },
    ticketResolved: {
      title: 'Nasulbad na ang ticket',
      body: 'Gimarkahan nga nasulbad ang ticket {{code}}. Tubaga kini kung kinahanglan pa nimo og tabang.',
    },
    codBlocked: {
      title: 'Gi-pause ang cash on delivery',
      body: 'Pipila sa imong mga order ang wala mahatod, busa gi-pause ang cash on delivery. Kontaka ang support aron mabalik kini.',
    },
    codUnblocked: {
      title: 'Pwede na usab ang cash on delivery',
      body: 'Pwede na usab ka magbayad og cash on delivery. Pangandam inig-abot sa rider.',
    },
    followerMessage: {
      title: '{{store}}: {{title}}',
      body: '{{body}}',
    },
    storyPosted: {
      title: '{{store}}',
      body: 'Naay bag-ong story! Tan-awa sa dili pa mawala sulod sa 24 oras.',
    },
    referralPoints: {
      title: 'Salamat sa pag-imbitar',
      body: 'Nakadawat ka og {{points}} points gikan sa referral. Gamita kini sa sunod nimong order.',
    },
    referralCash: {
      title: 'Referral bonus',
      body: 'Nadugang ang {{amount}} sa imong balance para sa referral. Salamat!',
    },
    codRemittanceRejected: {
      title: 'Wala nakumpirma ang remittance',
      body: 'Wala nakumpirma ang imong COD remittance nga {{amount}}: {{reason}}.',
    },
    staffInvite: {
      sms: 'Gidugang ka sa {{store}} sa eBalangay. Pag-sign in sa eBalangay Merchant app gamit kining numero.', // TODO(native-review)
    },
  },
  merchant: merchantCeb,
};
