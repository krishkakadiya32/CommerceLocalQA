import type { Metadata } from 'next';
import { AppIcon } from '../app-icon';
import { PublicPageLayout } from '../public-shell';
import { ContactFormClient } from './contact-form-client';

export const metadata: Metadata = {
  title: 'Contact & Support | AccessPulse',
  description:
    'Contact AccessPulse for help with website verification, accessibility monitoring, account access, or product questions.',
};

export default function ContactPage() {
  return (
    <PublicPageLayout>
      <section className="public-hero" aria-labelledby="contact-hero-title">
        <p className="eyebrow">
          <span aria-hidden="true" /> Real Help from the AccessPulse Team
        </p>
        <h1 id="contact-hero-title">
          Contact our team <em>directly.</em>
        </h1>
        <p className="public-hero-lede">
          Have a question about website accessibility monitoring, need help with verification, or
          want to give feedback? Send the details below. AccessPulse will confirm only when the
          configured support service accepts your message.
        </p>
      </section>

      <section className="marketing-section marketing-support" aria-labelledby="contact-form-title">
        <div className="marketing-support-copy">
          <p className="eyebrow">Support desk</p>
          <h2 id="contact-form-title">Questions, feedback, or something not working?</h2>
          <p>
            Send the team enough context to help. The form only confirms success after the
            configured support delivery service accepts your message.
          </p>
          <div className="support-promise">
            <AppIcon name="shield" />
            <span>
              <strong>Honest delivery status</strong>
              <small>
                If support delivery is unavailable, AccessPulse tells you clearly and does not claim
                the message was sent.
              </small>
            </span>
          </div>
          <div className="support-promise" style={{ marginTop: '1rem' }}>
            <AppIcon name="review" />
            <span>
              <strong>Reply by email</strong>
              <small>
                Include an address where the support team can follow up about your request.
              </small>
            </span>
          </div>
        </div>

        <div className="contact-form-wrapper">
          <ContactFormClient />
        </div>
      </section>
    </PublicPageLayout>
  );
}
