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
    text: 'Late Watch Prep: CompTIA Security+ & CompTIA CySA+ v1.1.0 is live on iOS · Android APK coming soon',
    href: '/apps/',
  },
  {
    status: 'LIVE',
    text: 'Late Watch Prep: CompTIA A+ & CompTIA Network+ v1.1.0 is live on iOS · Android APK coming soon',
    href: '/apps/',
  },
  {
    status: 'COMING SOON',
    text: 'Scam & Log Check is coming soon on Apple App Store and Android',
    href: '/apps/',
  },
  {
    status: 'LIVE',
    text: 'Late Watch Intel™ v1.1.0 Android APK is live · iOS live on Apple App Store',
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
