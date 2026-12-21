import type { FilterList, FilterSnapshot } from '@scrapper/contracts';

/** R3.1 element selectors (values quoted for spec-compliant selector engines). */
export const DEFAULT_ELEMENT_SELECTORS: readonly string[] = [
  'meta[name="robots"]',
  'meta[name="author"]',
  'meta[name="generator"]',
  'meta[name="application-name"]',
  'meta[name="keywords"]',
  'meta[name="description"]',
  'meta[name="url"]',
  'meta[http-equiv="refresh"]',
  'meta[property="article:publisher"]',
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'meta[property^="fb:"]',
  'meta[name^="msapplication-"]',
  'link[rel="canonical"]',
  'link[rel="shortlink"]',
  'link[rel="publisher"]',
  'link[rel="author"]',
  'link[rel="alternate"]',
  'link[rel="manifest"]',
  'link[rel="help"]',
  'link[rel="license"]',
  'link[rel="prefetch"]',
  'link[rel="dns-prefetch"]',
  'link[rel="preconnect"]',
  'link[rel="amphtml"]',
  'script[type="application/ld+json"]',
];

/** R3.2 script/iframe source keywords. */
export const DEFAULT_SRC_KEYWORDS: readonly string[] = [
  'www.google-analytics.com',
  'connect.facebook.net',
  'mc.yandex.ru',
  'bat.bing.com',
  'googletagmanager.com',
  'cdn.mxpnl.com',
  'snap.licdn.com',
  'www.mixpanel.com',
  'js.hs-scripts.com',
  'www.hotjar.com',
  'analytics.twitter.com',
  'platform.twitter.com',
  'www.pinterest.com',
  'www.optimizely.com',
  'www.adroll.com',
  's.analytics.yahoo.com',
  'cdn.segment.com',
  'js.zarget.com',
  'securepubads.g.doubleclick.net',
  'connectid.analytics.yahoo.com',
  'ad.doubleclick.net',
  'www.addthis.com',
  'pagead2.googlesyndication.com',
  'cdn.dynatrace.com',
  'www.impactradius.com',
  'px.ads.linkedin.com',
  'secure-ds.serving-sys.com',
  'www.facebook.com',
  'static.chartbeat.com',
  'static.klaviyo.com',
  'js.intercomcdn.com',
  'static.hotjar.com',
  'ajax.googleapis.com',
];

/** R3.3 inline script keywords. */
export const DEFAULT_INLINE_KEYWORDS: readonly string[] = [
  "gtag('config'",
  "gtag('event'",
  "gtag('set'",
  "gtag('js'",
  'www.google-analytics.com',
  "fbq('track'",
  "fbq('init'",
  'window.FB',
  'mixpanel.init(',
  'mixpanel.track(',
  'mixpanel.push(',
  '_hj.pushState',
  "_hj('trigger')",
  "_hj('identify')",
  '_paq.push(',
  'plausible(',
  'gtm.push(',
  'fbPixel.push(',
  '_gaq.push(',
  'window.adroll',
  'window.addthis',
  '_satellite.push(',
  'var _cio',
  'window._prum',
  'analytics.linkedin.com',
  '_linkedin_data_partner_id',
  'trackEvent(',
  'trackPageView(',
  'trackAnalytics(',
];

export const DEFAULT_RULE_NOTES: Readonly<Record<string, string>> = {
  'src_keyword:ajax.googleapis.com':
    'Hosts common JS libraries (e.g. jQuery); disable if pages break',
};

export function defaultFilterRules(): Array<{ list: FilterList; value: string; note?: string }> {
  const rules: Array<{ list: FilterList; value: string; note?: string }> = [];
  const add = (list: FilterList, values: readonly string[]) => {
    for (const value of values) {
      const note = DEFAULT_RULE_NOTES[`${list}:${value}`];
      rules.push(note ? { list, value, note } : { list, value });
    }
  };
  add('element_selector', DEFAULT_ELEMENT_SELECTORS);
  add('src_keyword', DEFAULT_SRC_KEYWORDS);
  add('inline_keyword', DEFAULT_INLINE_KEYWORDS);
  return rules;
}

export function defaultFilterSnapshot(): FilterSnapshot {
  return {
    elementSelectors: [...DEFAULT_ELEMENT_SELECTORS],
    srcKeywords: [...DEFAULT_SRC_KEYWORDS],
    inlineKeywords: [...DEFAULT_INLINE_KEYWORDS],
  };
}
