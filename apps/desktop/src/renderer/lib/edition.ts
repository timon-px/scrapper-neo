/** ED-1: build-time edition; the Capture route and channels exist only in the Full edition. */
export const EDITION: 'full' | 'uniqueizer' =
  import.meta.env.APP_EDITION === 'uniqueizer' ? 'uniqueizer' : 'full';

export const IS_FULL = EDITION === 'full';

export const PRODUCT_NAME = IS_FULL ? 'Scrapper' : 'Uniqueizer';

/** Default route: Capture in the Full edition, Uniqueize in the Uniqueizer edition. */
export const HOME_ROUTE = IS_FULL ? '/capture' : '/uniqueize';
