'use client';

import { apiRequest } from '../api-client';
import { SupportForm } from '../support-form';

export function ContactFormClient() {
  return <SupportForm request={apiRequest} compact={false} />;
}
