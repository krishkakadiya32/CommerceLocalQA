import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './styles.css';

export const metadata: Metadata = {
  title: 'AccessPulse',
  description: 'Continuous accessibility monitoring with reproducible evidence.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <meta
          name="accesspulse-site-verification"
          content="x71BvGpEpr2Wu80zriWKr4wH08k2Lvu9EFO1wK5TpRs"
        />
      </head>

      <body>{children}</body>
    </html>
  );
}