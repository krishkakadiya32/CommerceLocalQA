import { SetMetadata } from '@nestjs/common';

export const ALLOW_UNVERIFIED = 'accesspulse:allow-unverified';
export const AllowUnverified = () => SetMetadata(ALLOW_UNVERIFIED, true);
