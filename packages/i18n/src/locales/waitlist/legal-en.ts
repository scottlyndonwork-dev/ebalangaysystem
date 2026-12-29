/**
 * DRAFT legal pages for the waitlist site, for a Philippine lawyer to review. English only for
 * now: a translation should follow the reviewed text, not this draft. A line that keeps a
 * {{placeholder}} because its site config value is empty is left out of the page.
 */
export interface LegalSection {
  heading: string;
  body?: string[];
  list?: string[];
  after?: string[];
}

export interface LegalDoc {
  title: string;
  short?: string;
  sections: LegalSection[];
}

export const waitlistPrivacyEn: LegalDoc = {
  title: 'Privacy Notice',
  short:
    "We use your number to create your eBalangay account and tell you when we open. Your answers help us improve eBalangay and are reported only as totals. We don't sell your data. You can edit or delete it anytime.",
  sections: [
    {
      heading: 'Who we are',
      body: [
        'eBalangay is a platform for local stores, riders and customers. It is still being built and will open first in Butuan City.',
        '{{legalName}} runs eBalangay.',
      ],
    },
    {
      heading: 'What we collect',
      list: [
        'Your mobile number.',
        'Your first name and your barangay, or your city if you live outside Butuan.',
        'If you own a business: its name and type.',
        'Your email address, only if you give it.',
        'Your answers to the questions, only if you answer them. We store them apart from your name and number.',
        'Your choices about news and about being contacted for a chat, and when you made them.',
        'Basic technical data to keep the service safe: a scrambled (hashed) form of your internet address when you ask for a code, and page visits counted without your name or number.',
      ],
      after: [
        "We don't collect ID documents, your exact address, your birth date or payment details. This site has no advertising trackers.",
      ],
    },
    {
      heading: 'Why we use it',
      list: [
        'To create your eBalangay account and let you log in with your number.',
        'To text you when eBalangay opens in your area.',
        'To decide where to open first and what to build. Answers are reported only as totals.',
        'To send you news and offers, only if you said yes. You can stop anytime.',
        'To contact you for a short chat about your answers, only if you said yes.',
        'To stop fake sign-ups and misuse of our text messages.',
      ],
    },
    {
      heading: 'Who receives it',
      list: [
        'Semaphore, our text message provider, receives your number and the message we send.',
        'Cloudflare runs the check that stops automated sign-ups (Turnstile) and sees technical data from your browser. Its Turnstile Privacy Addendum explains how it handles that data: https://www.cloudflare.com/turnstile-privacy-policy/',
        'Our hosting providers, Railway and Vercel, store and run the service for us.',
      ],
      after: [
        "We don't sell your data. When we share what we learned, we share totals, never answers linked to you.",
      ],
    },
    {
      heading: 'How long we keep it',
      body: [
        'We keep your details while your account exists. When you delete your account, we remove your personal details, your answers and your sign-in.',
        "Page visit counts and totals don't identify you and may be kept.",
      ],
    },
    {
      heading: 'Your rights',
      body: ['Under the Data Privacy Act of 2012 (Republic Act No. 10173), you can:'],
      list: [
        'Be told how your data is used.',
        'See the data we hold about you.',
        'Correct it.',
        'Ask us to delete it.',
        'Withdraw your yes to news or to being contacted, anytime.',
        'Object to how we use it.',
        'Complain to the National Privacy Commission.',
      ],
      after: ['You can edit or delete your details anytime from your account page.'],
    },
    {
      heading: 'How to reach us',
      body: [
        'Log in with your number to edit or delete your details from your account page.',
        'Email us at {{contactEmail}}.',
      ],
    },
    {
      heading: 'Changes to this notice',
      body: ['If we change this notice, we will update this page.'],
    },
  ],
};

export const waitlistTermsEn: LegalDoc = {
  title: 'Terms',
  sections: [
    {
      heading: 'About eBalangay',
      body: [
        'eBalangay is still being built. Reserving an account does not mean the service is available yet, and opening dates can change.',
        '{{legalName}} runs eBalangay.',
      ],
    },
    {
      heading: 'Who can sign up',
      body: ['You must be 18 or older and use a Philippine mobile number that belongs to you.'],
    },
    {
      heading: 'Your account',
      list: [
        'Your mobile number is your login. One number holds one account, which can be a customer account, a business account or both.',
        'Keep your codes private. We will never ask you to send us a code or your PIN.',
        'Give true details, and update them if they change.',
      ],
    },
    {
      heading: 'Fair use',
      list: [
        "Don't sign up with someone else's number.",
        "Don't use automated tools to sign up or to request codes.",
        "Don't try to disrupt the site or the service.",
      ],
      after: ['We may remove accounts that break these terms.'],
    },
    {
      heading: 'Early bird numbers and offers',
      body: [
        'Early bird and founding merchant numbers show the order in which people joined. Inviting others does not change your number.',
        'An offer applies only as described on this site when you sign up.',
      ],
    },
    {
      heading: 'Ending your account',
      body: ['You can delete your account anytime from your account page.'],
    },
    {
      heading: 'Changes to these terms',
      body: ['If we change these terms, we will update this page.'],
    },
    {
      heading: 'Law',
      body: ['These terms follow the laws of the Philippines.'],
    },
    {
      heading: 'Contact',
      body: ['Email us at {{contactEmail}}.'],
    },
  ],
};
