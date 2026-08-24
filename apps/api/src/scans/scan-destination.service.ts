import { validatePublicDestination } from '@accesspulse/shared/network-security';
import { Injectable } from '@nestjs/common';

@Injectable()
export class ScanDestinationService {
  async validate(origin: string): Promise<void> {
    await validatePublicDestination(origin);
  }
}
