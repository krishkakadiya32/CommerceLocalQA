import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthFlow } from '../auth-flow';
import { PublicPageLayout } from '../public-shell';

export const metadata: Metadata = {
  title: 'Create Account | AccessPulse',
  description:
    'Create your AccessPulse account. Start monitoring website accessibility with reproducible evidence and human review.',
};

export default function SignUpPage() {
  return (
    <PublicPageLayout>
      <div className="auth-standalone-container">
        <AuthFlow initialMode="signup" />
        <p className="auth-sub-link">
          Already have an AccessPulse account? <Link href="/signin">Sign in to your workspace</Link>
        </p>
      </div>
    </PublicPageLayout>
  );
}
