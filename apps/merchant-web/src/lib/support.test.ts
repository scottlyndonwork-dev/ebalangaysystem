import { resources } from '@ebalangay/i18n';
import { describe, expect, it } from 'vitest';
import {
  articleMatches,
  articleOfSlug,
  canAttachOrder,
  canReply,
  HELP_ARTICLES,
  helpSlug,
  paragraphs,
  photoProblem,
  supportPath,
} from './support';

describe('support', () => {
  it('builds support paths', () => {
    expect(supportPath('s1')).toBe('/s/s1/support');
    expect(supportPath('s1', 'new')).toBe('/s/s1/support/new');
  });

  it('turns article names into URL slugs and back', () => {
    expect(helpSlug('payoutAccounts')).toBe('payout-accounts');
    expect(articleOfSlug('two-step')).toBe('twoStep');
    expect(articleOfSlug('orders')).toBe('orders');
    expect(articleOfSlug('nope')).toBeNull();
    for (const a of HELP_ARTICLES) expect(articleOfSlug(helpSlug(a))).toBe(a);
  });

  it('has text for every article, in paragraphs', () => {
    const articles = resources.en.merchant.support.help.articles;
    expect(Object.keys(articles).sort()).toEqual([...HELP_ARTICLES].sort());
    for (const a of HELP_ARTICLES) expect(paragraphs(articles[a].body).length).toBeGreaterThan(1);
    expect(paragraphs('One.\n\n  Two.\n \nThree.')).toEqual(['One.', 'Two.', 'Three.']);
  });

  it('finds articles by every word, ignoring case and accents', () => {
    const text = { title: 'Commission and fees', summary: 'Per sale', body: 'Refunds return it.' };
    expect(articleMatches('', text)).toBe(true);
    expect(articleMatches('REFUND commission', text)).toBe(true);
    expect(articleMatches('commissión', text)).toBe(true);
    expect(articleMatches('commission payout', text)).toBe(false);
  });

  it('checks photos before uploading', () => {
    expect(photoProblem({ type: 'image/png', size: 1000 })).toBeNull();
    expect(photoProblem({ type: 'image/gif', size: 1000 })).toBe('type');
    expect(photoProblem({ type: 'image/jpeg', size: 6 * 1024 * 1024 })).toBe('size');
  });

  it('attaches orders only for people who handle them', () => {
    expect(canAttachOrder({ isOwner: true, permissions: [] })).toBe(true);
    expect(canAttachOrder({ isOwner: false, permissions: ['orders.manage'] })).toBe(true);
    expect(canAttachOrder({ isOwner: false, permissions: ['catalog.edit'] })).toBe(false);
  });

  it('takes replies on every ticket but a closed one', () => {
    expect(canReply('resolved')).toBe(true);
    expect(canReply('closed')).toBe(false);
  });
});
