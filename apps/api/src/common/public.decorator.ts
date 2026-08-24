import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_ROUTE = 'accesspulse:isPublicRoute';
export const Public = () => SetMetadata(IS_PUBLIC_ROUTE, true);
