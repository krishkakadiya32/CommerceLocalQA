import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthFlow } from '../auth-flow';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Sign in | AccessPulse',
  description:
    'Sign in to your AccessPulse workspace to monitor accessibility, review evidence, and track fixes.',
};

export default function SignInPage() {
  return (
    <PublicPageLayout>
      <div className="auth-standalone-container">
        <AuthFlow initialMode="signin" />
        <p className="auth-sub-link">
          Don’t have an organization workspace yet?{' '}
          <Link href="/signup">Get started on the free tier</Link>
        </p>
      </div>
    </PublicPageLayout>
  );
}
