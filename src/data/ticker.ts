export type TickerStatus =
  | 'LIVE'
  | 'IN PROGRESS'
  | 'COMING SOON'
  | 'RESOURCES'
  | 'SITE UPDATE';

export interface TickerItem {
  status: TickerStatus;
  text: string;
  href: string;
}

export const tickerItems: TickerItem[] = [
  {
    status: 'LIVE',
    text: 'Late Watch Prep: Sec+ & CySA+ (CompTIA Security+ & CompTIA CySA+) is live on iOS · Google Play closed testing',
    href: '/apps/',
  },
  {
    status: 'LIVE',
    text: 'Late Watch Prep: A+ & Network+ (CompTIA A+ & CompTIA Network+) is live on iOS',
    href: '/apps/',
  },
  {
    status: 'COMING SOON',
    text: 'Scam and Log Check — scam & log triage utility in development',
    href: '/apps/',
  },
  {
    status: 'LIVE',
    text: 'Late Watch Intel™ is live on iOS',
    href: '/apps/',
  },
  {
    status: 'RESOURCES',
    text: 'CompTIA Security+ and CompTIA CySA+ cram sheets available now',
    href: '/cram-sheets/',
  },
  {
    status: 'SITE UPDATE',
    text: 'Dedicated Apps, What We Cover, and About pages now live on Late Watch Defense™',
    href: '/about/',
  },
];
