import type { Metadata } from 'next';

import { AccessPulseApp } from './access-pulse-app';

export const metadata: Metadata = {
  other: {
    'accesspulse-site-verification': '9FCnvaP_gWSKNdVWD2hGzMpSLPl5Cd7QVNE3PYs1GPs',
  },
};

export default function HomePage() {
  return <AccessPulseApp />;
}
